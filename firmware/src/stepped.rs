use esp_hal::time::Rate;
use it8951::{Area, Cell, Engine, Gray, Levels, PUSHES_TO_CLEAN_DEEPLY, Progress, Scans};

use crate::{
    board::{Result, set_spi_clock},
    display::{Display, WIDTH, mirrored},
};

/// The chip takes pixels faster than it can answer.
const PIXEL_CLOCK: Rate = Rate::from_mhz(20);
const COMMAND_CLOCK: Rate = Rate::from_mhz(10);
const BAND_ROWS: usize = 8;
const MAX_BANDS: usize = 64;
const PIXELS_PER_CELL: usize = 8;
const REST: u16 = 1;
/// Shortest step; leaves the voltage on the pixels until the next one starts.
pub const HASTY_STEP: Scans = Scans::new(Progress::PUSHES_PER_STEP).unwrap();
pub const RESTING_STEP: Scans = Scans::new(Progress::PUSHES_PER_STEP + REST).unwrap();
pub const DEEP_CLEANING: Scans = Scans::new(PUSHES_TO_CLEAN_DEEPLY + REST).unwrap();
const CLEANING: Scans = Scans::new(Progress::PUSHES_TO_CLEAN + REST).unwrap();

/// Columns that changed in a band of rows.
#[derive(Clone, Copy)]
struct Span {
    from: usize,
    to: usize,
}

impl Span {
    const EMPTY: Self = Self {
        from: usize::MAX,
        to: 0,
    };

    fn is_empty(self) -> bool {
        self.from >= self.to
    }

    fn with(self, other: Self) -> Self {
        Self {
            from: self.from.min(other.from),
            to: self.to.max(other.to),
        }
    }
}

/// Part of the display that moves every pixel a step at a time and always finishes it.
pub struct SteppedVideo<'a, C> {
    display: &'a mut Display,
    area: Area,
    pixels: &'a mut [C],
    changed_before: [Span; MAX_BANDS],
    back: u32,
    scans: Scans,
}

impl<'a, C: Cell> SteppedVideo<'a, C> {
    /// * `area` - white, with x, width and height multiples of 8, in the upper half of the display
    /// * `pixels` - room for one entry per 8 pixels of the area
    /// * `scans` - length of a step
    pub fn start(
        display: &'a mut Display,
        area: Area,
        pixels: &'a mut [C],
        scans: Scans,
    ) -> Result<Self> {
        pixels.fill(C::WHITE);
        let mut video = Self {
            display,
            area: mirrored(area),
            pixels,
            changed_before: [Span::EMPTY; MAX_BANDS],
            back: 0,
            scans,
        };
        for back in [1, 0] {
            video.back = back;
            let buffer = video.back_buffer();
            video.display.screen.load_into(buffer)?;
            video.display.screen.fill(video.area, Gray::WHITE)?;
        }
        Ok(video)
    }

    /// * `next` - told eight pixels and where they are, counted from the left and then down
    fn step_with(&mut self, next: impl Fn(C, usize) -> C) -> Result<bool> {
        let columns = usize::from(self.area.width) / PIXELS_PER_CELL;
        let buffer = self.back_buffer();
        self.display.screen.load_into(buffer)?;
        let mut changed_now = [Span::EMPTY; MAX_BANDS];
        let bands = self
            .pixels
            .chunks_mut(columns * BAND_ROWS)
            .zip((0..).step_by(columns * BAND_ROWS))
            .zip(changed_now.iter_mut().zip(&self.changed_before))
            .zip((self.area.y..).step_by(BAND_ROWS));
        for (((pixels, first), (now, &before)), y) in bands {
            *now = advance(pixels, columns, |cell, i| next(cell, first + i));
            let part = Area {
                y,
                height: BAND_ROWS as u16,
                ..self.area
            };
            send(self.display, part, pixels, now.with(before), C::words)?;
        }
        self.changed_before = changed_now;
        self.flip(self.scans)?;
        Ok(changed_now.iter().any(|span| !span.is_empty()))
    }

    fn send_all(&mut self, words: impl Fn(C) -> [u16; 2] + Copy) -> Result<()> {
        let all = Span {
            from: 0,
            to: usize::from(self.area.width) / PIXELS_PER_CELL,
        };
        send(self.display, self.area, self.pixels, all, words)
    }

    fn flip(&mut self, scans: Scans) -> Result<()> {
        let buffer = self.back_buffer();
        self.display.settle()?;
        self.display
            .screen
            .start_engine(Engine::FIRST, buffer, self.area, scans)?;
        self.back ^= 1;
        Ok(())
    }

    /// * `scans` - length of the next steps
    pub fn pace(&mut self, scans: Scans) {
        self.scans = scans;
    }

    /// Waits for the last step and returns the display to normal drawing.
    pub fn stop(self) -> Result<()> {
        self.display.settle()?;
        self.display.screen.load_into(self.display.buffer)
    }

    fn back_buffer(&self) -> u32 {
        self.display.buffer + self.back * u32::from(WIDTH) * u32::from(self.area.height)
    }
}

impl SteppedVideo<'_, Levels> {
    /// Brings every pixel to its planned level.
    ///
    /// * `levels` - for every eight pixels their levels, the left one in the lowest bits
    pub fn play(&mut self, levels: &[[u8; 4]]) -> Result<()> {
        self.step_with(|_, i| Levels(u32::from_le_bytes(levels[i])))
            .map(|_| ())
    }
}

impl SteppedVideo<'_, Progress> {
    /// Moves every pixel one step towards a frame.
    ///
    /// * `frame` - rows of eight pixels per byte, the left one in the high bit, 1 for white
    ///
    /// Returns whether anything changed.
    pub fn step(&mut self, frame: &[u8]) -> Result<bool> {
        self.step_with(|cell, i| cell.towards(frame[i]))
    }

    /// Gives a short pulse to white pixels that moved, so that they match those that did not.
    pub fn clean(&mut self) -> Result<()> {
        let buffer = self.back_buffer();
        self.display.screen.load_into(buffer)?;
        self.send_all(Progress::cleaning_words)?;
        self.flip(CLEANING)?;
        self.display.settle()?;
        self.send_all(Progress::words)?;
        self.pixels
            .iter_mut()
            .for_each(|cell| *cell = cell.cleaned());
        Ok(())
    }

    /// Brings every pixel all the way to a frame.
    pub fn finish(mut self, frame: &[u8]) -> Result<()> {
        while self.step(frame)? {}
        self.stop()
    }
}

/// Sends the columns of an area that changed.
fn send<C: Cell>(
    display: &mut Display,
    area: Area,
    pixels: &[C],
    Span { from, to }: Span,
    words: impl Fn(C) -> [u16; 2] + Copy,
) -> Result<()> {
    if (Span { from, to }).is_empty() {
        return Ok(());
    }
    let columns = usize::from(area.width) / PIXELS_PER_CELL;
    let part = Area {
        x: area.x + (from * PIXELS_PER_CELL) as u16,
        width: ((to - from) * PIXELS_PER_CELL) as u16,
        ..area
    };
    let words = pixels
        .chunks_exact(columns)
        .flat_map(|row| row[from..to].iter().flat_map(move |&cell| words(cell)));
    set_spi_clock(&mut display.screen, PIXEL_CLOCK);
    let sent = display.screen.load(part, words);
    set_spi_clock(&mut display.screen, COMMAND_CLOCK);
    sent
}

/// * `pixels` - from right to left, as the panel is mounted
///
/// Returns the columns that changed.
fn advance<C: Cell>(pixels: &mut [C], columns: usize, next: impl Fn(C, usize) -> C) -> Span {
    pixels
        .iter_mut()
        .enumerate()
        .fold(Span::EMPTY, |changed, (i, cell)| {
            let column = i % columns;
            let moved = next(*cell, i - column + columns - 1 - column);
            if moved == *cell {
                return changed;
            }
            *cell = moved;
            changed.with(Span {
                from: column,
                to: column + 1,
            })
        })
}
