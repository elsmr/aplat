use core::marker::PhantomData;

use esp_hal::time::Rate;
use it8951::{Area, Cell, Engine, Gray, Levels, PUSHES_TO_CLEAN_DEEPLY, Progress, Scans};

use crate::{
    board::{Result, set_spi_clock},
    display::{Display, WIDTH, mirrored},
};

/// The chip takes pixels faster than it can answer. It is rated for 24 MHz.
const PIXEL_CLOCK: Rate = Rate::from_mhz(40);
const COMMAND_CLOCK: Rate = Rate::from_mhz(10);
const BAND_ROWS: usize = 8;
const MAX_BANDS: usize = 64;
const PIXELS_PER_CELL: usize = 8;
const REST: u16 = 1;
/// Shortest step; leaves the voltage on the pixels until the next one starts.
pub const HASTY_STEP: Scans = Scans::new(Progress::<4>::PUSHES_PER_STEP).unwrap();
pub const QUICK_STEP: Scans = Scans::new(Progress::<6>::PUSHES_PER_STEP).unwrap();
pub const RESTING_STEP: Scans = Scans::new(Progress::<4>::PUSHES_PER_STEP + REST).unwrap();
pub const DEEP_CLEANING: Scans = Scans::new(PUSHES_TO_CLEAN_DEEPLY + REST).unwrap();
const CLEANING: Scans = Scans::new(Progress::<4>::PUSHES_TO_CLEAN + REST).unwrap();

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
    pixels: &'a mut [u32],
    cell: PhantomData<C>,
    changed_before: [Span; MAX_BANDS],
    back: u32,
    scans: Scans,
}

impl<'a, C: Cell> SteppedVideo<'a, C> {
    /// * `area` - white, with x, width and height multiples of 8, in the upper half of the display
    /// * `pixels` - room for one entry per 8 pixels of the area
    /// * `scans` - length of a step
    pub fn new(display: &'a mut Display, area: Area, pixels: &'a mut [u32], scans: Scans) -> Self {
        Self {
            display,
            area: mirrored(area),
            pixels,
            cell: PhantomData,
            changed_before: [Span::EMPTY; MAX_BANDS],
            back: 0,
            scans,
        }
    }

    /// Fills both buffers with white; has to come before the first step.
    pub fn start(&mut self) -> Result<()> {
        self.pixels.fill(C::WHITE.into());
        [1, 0].into_iter().try_for_each(|back| {
            self.back = back;
            let buffer = self.back_buffer();
            self.display.screen.load_into(buffer)?;
            self.display.screen.fill(self.area, Gray::WHITE)
        })
    }

    /// * `next` - told eight pixels and where they are, counted from the left and then down
    fn step_with(&mut self, mut next: impl FnMut(C, usize) -> C) -> Result<bool> {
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

/// Planned updates, packed by `media clip`.
#[derive(Clone, Copy)]
pub struct Plan<'a> {
    packed: &'a [u8],
}

impl<'a> Plan<'a> {
    pub fn new(packed: &'a [u8]) -> Self {
        Self { packed }
    }

    pub fn is_empty(self) -> bool {
        self.packed.is_empty()
    }
}

impl SteppedVideo<'_, Levels> {
    /// Shows the next update of a plan.
    ///
    /// Returns the rest of the plan.
    pub fn play<'p>(&mut self, plan: Plan<'p>) -> Result<Plan<'p>> {
        let (masks, levels) = plan.packed.split_at(self.pixels.len());
        let mut masks = masks.iter();
        let mut used = 0;
        self.step_with(|Levels(cell), _| {
            let mut mask = masks.next().copied().unwrap_or(0);
            let mut cell = cell;
            while mask != 0 {
                let shift = 4 * mask.trailing_zeros();
                let level = levels[used / 2] >> (used % 2 * 4) & 0xF;
                cell = cell & !(0xF << shift) | u32::from(level) << shift;
                used += 1;
                mask &= mask - 1;
            }
            Levels(cell)
        })?;
        Ok(Plan::new(&levels[used.div_ceil(2)..]))
    }
}

impl<const STEPS: u32> SteppedVideo<'_, Progress<STEPS>> {
    /// Moves every pixel one step towards a frame.
    ///
    /// * `frame` - rows of eight pixels per byte, the left one in the high bit, 1 for white
    ///
    /// Returns whether anything changed.
    pub fn step(&mut self, frame: &[u8]) -> Result<bool> {
        self.step_towards(|i| frame[i])
    }

    /// * `white` - told the number of eight pixels, counted from the left and then down
    pub fn step_towards(&mut self, white: impl Fn(usize) -> u8) -> Result<bool> {
        self.step_with(|cell, i| cell.towards(white(i)))
    }

    /// Gives a short pulse to white pixels that moved, so that they match those that did not.
    pub fn clean(&mut self) -> Result<()> {
        let buffer = self.back_buffer();
        self.display.screen.load_into(buffer)?;
        self.send_all(Progress::<STEPS>::cleaning_words)?;
        self.flip(CLEANING)?;
        self.display.settle()?;
        self.send_all(Progress::<STEPS>::words)?;
        self.pixels
            .iter_mut()
            .for_each(|cell| *cell = Progress::<STEPS>::from(*cell).cleaned().into());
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
    pixels: &[u32],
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
    let words = pixels.chunks_exact(columns).flat_map(|row| {
        row[from..to]
            .iter()
            .flat_map(move |&cell| words(C::from(cell)))
    });
    set_spi_clock(&mut display.screen, PIXEL_CLOCK);
    let sent = display.screen.load(part, words);
    set_spi_clock(&mut display.screen, COMMAND_CLOCK);
    sent
}

/// * `pixels` - from right to left, as the panel is mounted
///
/// Returns the columns that changed.
fn advance<C: Cell>(
    pixels: &mut [u32],
    columns: usize,
    mut next: impl FnMut(C, usize) -> C,
) -> Span {
    pixels
        .iter_mut()
        .enumerate()
        .fold(Span::EMPTY, |changed, (i, cell)| {
            let column = i % columns;
            let moved = next(C::from(*cell), i - column + columns - 1 - column).into();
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
