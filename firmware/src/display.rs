use it8951::{Area, Engine, Gray, Mode, Push, Scans, pack, table};

use crate::{
    board::{Board, Power, Result, Screen},
    panel::PANEL,
    trace,
};

pub const WIDTH: u16 = PANEL.width;
pub const HEIGHT: u16 = PANEL.height;
pub const WHOLE: Area = Area {
    x: 0,
    y: 0,
    width: WIDTH,
    height: HEIGHT,
};

/// Pictures of one bit per pixel lie side by side in the rows of the chip's memory, this many bytes
/// apart: room for a row, and a multiple of 4 like the addresses of the chip's own firmware.
pub const LAYER_BYTES: u32 = 256;

/// The chip's own tables end before this.
const OWN_TABLES_OFFSET: u32 = 0x1_0000;
/// More than any rule pushes.
const TABLE_SCANS: usize = 128;
const SCAN_WORDS: usize = 32;
const OWN_TABLE_BYTES: u32 = (TABLE_SCANS * SCAN_WORDS * 2) as u32;
/// As many as the chip sends in one go.
const SCANS_PER_READ: usize = 16;
const PRIMER: Area = Area {
    x: 0,
    y: 0,
    width: 32,
    height: 32,
};

/// Waveform that the engines follow.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Table {
    /// The chip's own fast black and white.
    Stock,
    /// One of ours, counted from 0.
    Own(u32),
}

/// Screen with its origin at the top left, showing only black and white.
pub struct Display {
    pub screen: Screen,
    /// Where the chip keeps the picture, one byte per pixel.
    pub buffer: u32,
    stock_table: u32,
    _power: Power,
}

impl Display {
    /// Returns a white display that is ready to animate, as in a room of 22 °C.
    ///
    /// A program that says how many scans it wants would cut the longer table for a cold room short.
    pub fn start(board: Board) -> Result<Self> {
        Self::start_at(board, PANEL.told(None))
    }

    /// * `celsius` - decides which of its own tables the chip takes
    pub(crate) fn start_at(board: Board, celsius: u16) -> Result<Self> {
        let (mut screen, power) = board.power_on()?;
        let buffer = screen.device_info()?.image_buffer;
        let stock_table = screen.table_address()?;
        screen.set_temperature(celsius)?;
        let mut display = Self {
            screen,
            buffer,
            stock_table,
            _power: power,
        };
        display.clear()?;
        Ok(display)
    }

    /// Shows a picture in 16 grays, which takes about a second.
    ///
    /// * `area` - x and width must be multiples of 4
    /// * `pixels` - rows of two pixels per byte, the left one in the high half
    pub fn picture(&mut self, area: Area, pixels: &[u8]) -> Result<()> {
        let words = pixels
            .chunks_exact(usize::from(area.width) / 2)
            .flat_map(|row| row.rchunks_exact(2))
            .map(|pair| u16::from_be_bytes([pair[1].rotate_left(4), pair[0].rotate_left(4)]));
        self.settle()?;
        self.screen.load(mirrored(area), words)?;
        self.screen
            .display_from(self.buffer, mirrored(area), Mode::Gc16)?;
        self.settle()?;
        self.prime()
    }

    /// * `area` - x and width must be multiples of 16
    pub fn video(&mut self, area: Area) -> Result<Video<'_>> {
        self.settle()?;
        self.screen.use_one_bit_images(true)?;
        Ok(Video {
            display: self,
            area: mirrored(area),
            back: 0,
        })
    }

    /// Flashes the whole screen to remove every trace of earlier images.
    pub fn clear(&mut self) -> Result<()> {
        self.settle()?;
        self.screen.fill(WHOLE, Gray::WHITE)?;
        self.screen.display_and_wait(WHOLE, Mode::Init)?;
        self.settle()?;
        self.prime()
    }

    /// Loads the fast black and white mode that directly started engines use.
    fn prime(&mut self) -> Result<()> {
        self.screen.hold_panel_power(true)?;
        self.screen.display_from(self.buffer, PRIMER, Mode::Du)?;
        self.settle()
    }

    /// Prepares pixels without showing them.
    ///
    /// * `area` - x and width must be multiples of 4
    /// * `is_black` - told x and y within the area
    pub fn paint(&mut self, area: Area, is_black: impl Fn(u16, u16) -> bool) -> Result<()> {
        self.paint_levels(area, |x, y| {
            if is_black(x, y) {
                Gray::BLACK
            } else {
                Gray::WHITE
            }
        })
    }

    /// Prepares pixels without showing them.
    ///
    /// * `area` - x and width must be multiples of 4
    /// * `pixel` - told x and y within the area
    pub fn paint_levels(&mut self, area: Area, pixel: impl Fn(u16, u16) -> Gray) -> Result<()> {
        let words = (0..area.height).flat_map(|y| {
            let pixel = &pixel;
            (0..area.width)
                .rev()
                .step_by(4)
                .map(move |x| pack([x, x - 1, x - 2, x - 3].map(|x| pixel(x, y))))
        });
        self.screen.load(mirrored(area), words)
    }

    /// Starts showing what was painted, as soon as one of the 16 engines is free.
    ///
    /// * `area` - must not touch an area that is still changing
    pub fn show(&mut self, area: Area, scans: Scans) -> Result<()> {
        let engine = loop {
            if let Some(engine) = Engine::first_free(self.screen.busy_engines()?) {
                break engine;
            }
        };
        self.screen
            .start_engine(engine, self.buffer, mirrored(area), scans)
    }

    /// Replaces the waveform until the next picture or clearing.
    ///
    /// * `rule` - told the old level, the new level and the scan, counted from 0
    ///
    /// Returns whether the chip stored the table.
    pub fn use_table(&mut self, rule: impl Fn(Gray, Gray, usize) -> Push + Copy) -> Result<bool> {
        self.settle()?;
        let own = Table::Own(0);
        let is_stored = self.store(own, TABLE_SCANS, rule)?;
        if is_stored {
            self.follow(own)?;
        }
        Ok(is_stored)
    }

    /// Writes a table that no engine follows now.
    ///
    /// Returns whether the chip has it.
    pub(crate) fn store(
        &mut self,
        own: Table,
        scans: usize,
        rule: impl Fn(Gray, Gray, usize) -> Push + Copy,
    ) -> Result<bool> {
        let address = self.address(own);
        self.screen.write_memory(address, table(scans, rule))?;
        let mut words = table(scans, rule);
        (0..scans)
            .step_by(SCANS_PER_READ)
            .try_fold(true, |is_stored, from| {
                let mut stored = [0; SCANS_PER_READ * SCAN_WORDS];
                let stored = &mut stored[..SCANS_PER_READ.min(scans - from) * SCAN_WORDS];
                let address = address + (from * SCAN_WORDS * 2) as u32;
                self.screen.read_memory(address, stored)?;
                Ok(stored.iter().all(|&word| words.next() == Some(word)) && is_stored)
            })
    }

    /// Goes back to the chip's own table.
    pub fn use_stock_table(&mut self) -> Result<()> {
        self.settle()?;
        self.follow(Table::Stock)
    }

    /// Changes the waveform; all engines have to be idle.
    pub(crate) fn follow(&mut self, table: Table) -> Result<()> {
        self.screen.follow_table(self.address(table))
    }

    const fn address(&self, table: Table) -> u32 {
        match table {
            Table::Stock => self.stock_table,
            Table::Own(number) => self.stock_table + OWN_TABLES_OFFSET + number * OWN_TABLE_BYTES,
        }
    }

    /// Waits until nothing on the screen changes any more.
    pub fn settle(&mut self) -> Result<()> {
        while self.screen.busy_engines()? != 0 {}
        Ok(())
    }

    /// Finishes all updates and takes the voltage off the panel.
    pub fn stop(mut self) -> Result<()> {
        self.settle()?;
        self.screen.hold_panel_power(false)?;
        trace::mark("display stopped", 0);
        Ok(())
    }
}

/// Part of the display that plays black and white frames from two buffers.
pub struct Video<'a> {
    display: &'a mut Display,
    area: Area,
    back: u32,
}

impl Video<'_> {
    /// Sends the next frame, also while the previous one is still being drawn.
    ///
    /// * `frame` - rows of eight pixels per byte, the left one in the high bit, 1 for white
    pub fn load(&mut self, frame: &[u8]) -> Result<()> {
        let buffer = self.back_buffer();
        self.display.screen.load_into(buffer)?;
        self.display
            .screen
            .load_bits(self.area, mirrored_bits(frame, self.area.width))
    }

    /// Waits until the previous frame is done, then starts drawing the one last loaded.
    pub fn flip(&mut self, scans: Scans) -> Result<()> {
        let buffer = self.back_buffer();
        self.display.settle()?;
        self.display
            .screen
            .start_engine(Engine::FIRST, buffer, self.area, scans)?;
        self.back ^= 1;
        Ok(())
    }

    /// Returns the display to normal drawing.
    pub fn stop(self) -> Result<()> {
        self.display.settle()?;
        self.display.screen.use_one_bit_images(false)?;
        self.display.screen.load_into(self.display.buffer)
    }

    fn back_buffer(&self) -> u32 {
        self.display.buffer + (1 + self.back) * LAYER_BYTES
    }
}

/// Returns whether an engine can show the area where it is.
///
/// Of images of one bit per pixel the engines start at a multiple of 32 pixels in the direction of
/// the panel. They round any other start down, which shifts the area to the left on the page.
pub const fn is_aligned(area: Area) -> bool {
    (WIDTH - area.x - area.width).is_multiple_of(32)
}

/// The panel is mounted so that its columns run from right to left.
pub(crate) fn mirrored(area: Area) -> Area {
    Area {
        x: WIDTH - area.x - area.width,
        ..area
    }
}

/// * `rows` - eight pixels per byte, the left one in the high bit
/// * `width` - of a row, a multiple of 16
///
/// Returns the words that `load_bits` takes for the mirrored area.
pub(crate) fn mirrored_bits(rows: &[u8], width: u16) -> impl Iterator<Item = u16> {
    rows.chunks_exact(usize::from(width) / 8)
        .flat_map(|row| row.rchunks_exact(2))
        .map(|pair| u16::from_be_bytes([pair[1], pair[0]]))
}
