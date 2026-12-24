use it8951::{Area, Engine, Gray, Progress, Scans};

use crate::{
    board::Result,
    display::{Display, WIDTH, mirrored},
};

const BAND_ROWS: usize = 8;
const MAX_BANDS: usize = 64;
const PIXELS_PER_CELL: usize = 8;
const REST: u16 = 1;
const SCANS: Scans = Scans::new(Progress::PUSHES_PER_STEP + REST).unwrap();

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

    fn with(self, other: Self) -> Self {
        Self {
            from: self.from.min(other.from),
            to: self.to.max(other.to),
        }
    }
}

/// Part of the display that moves every pixel a step at a time and always finishes it.
pub struct SteppedVideo<'a> {
    display: &'a mut Display,
    area: Area,
    pixels: &'a mut [Progress],
    changed_before: [Span; MAX_BANDS],
    back: u32,
}

impl<'a> SteppedVideo<'a> {
    /// * `area` - white, with x and width multiples of 8, in the upper half of the display
    /// * `pixels` - room for one entry per 8 pixels of the area
    pub fn start(display: &'a mut Display, area: Area, pixels: &'a mut [Progress]) -> Result<Self> {
        pixels.fill(Progress::WHITE);
        let mut video = Self {
            display,
            area: mirrored(area),
            pixels,
            changed_before: [Span::EMPTY; MAX_BANDS],
            back: 0,
        };
        for back in [1, 0] {
            video.back = back;
            let buffer = video.back_buffer();
            video.display.screen.load_into(buffer)?;
            video.display.screen.fill(video.area, Gray::WHITE)?;
        }
        Ok(video)
    }

    /// Moves every pixel one step towards a frame.
    ///
    /// * `frame` - rows of eight pixels per byte, the left one in the high bit, 1 for white
    ///
    /// Returns whether anything changed.
    pub fn step(&mut self, frame: &[u8]) -> Result<bool> {
        let columns = usize::from(self.area.width) / PIXELS_PER_CELL;
        let buffer = self.back_buffer();
        self.display.screen.load_into(buffer)?;
        let mut changed_now = [Span::EMPTY; MAX_BANDS];
        let bands = self
            .pixels
            .chunks_mut(columns * BAND_ROWS)
            .zip(frame.chunks(columns * BAND_ROWS))
            .zip(changed_now.iter_mut().zip(&self.changed_before))
            .zip((self.area.y..).step_by(BAND_ROWS));
        for (((pixels, frame), (now, &before)), y) in bands {
            *now = advance(pixels, frame, columns);
            let Span { from, to } = now.with(before);
            if from >= to {
                continue;
            }
            let part = Area {
                x: self.area.x + (from * PIXELS_PER_CELL) as u16,
                y,
                width: ((to - from) * PIXELS_PER_CELL) as u16,
                height: (pixels.len() / columns) as u16,
            };
            let words = pixels
                .chunks_exact(columns)
                .flat_map(|row| row[from..to].iter().flat_map(|cell| cell.words()));
            self.display.screen.load(part, words)?;
        }
        self.changed_before = changed_now;
        self.display.settle()?;
        self.display
            .screen
            .start_engine(Engine::FIRST, buffer, self.area, SCANS)?;
        self.back ^= 1;
        Ok(changed_now.iter().any(|span| span.from < span.to))
    }

    /// Brings every pixel all the way to a frame.
    pub fn finish(mut self, frame: &[u8]) -> Result<()> {
        while self.step(frame)? {}
        self.display.settle()?;
        self.display.screen.load_into(self.display.buffer)
    }

    fn back_buffer(&self) -> u32 {
        self.display.buffer + self.back * u32::from(WIDTH) * u32::from(self.area.height)
    }
}

/// * `pixels` - from right to left, as the panel is mounted
///
/// Returns the columns that changed.
fn advance(pixels: &mut [Progress], frame: &[u8], columns: usize) -> Span {
    pixels
        .chunks_exact_mut(columns)
        .zip(frame.chunks_exact(columns))
        .flat_map(|(row, frame)| row.iter_mut().zip(frame.iter().rev()).enumerate())
        .fold(Span::EMPTY, |changed, (column, (cell, &white))| {
            let next = cell.towards(white);
            if next == *cell {
                return changed;
            }
            *cell = next;
            changed.with(Span {
                from: column,
                to: column + 1,
            })
        })
}
