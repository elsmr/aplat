use it8951::{Area, Engine, Gray, Mode, Push, Scans, pack, table};

use crate::{
    board::{Board, Power, Result, Screen},
    trace,
};

pub const WIDTH: u16 = 1872;
pub const HEIGHT: u16 = 1404;
pub const WHOLE: Area = Area {
    x: 0,
    y: 0,
    width: WIDTH,
    height: HEIGHT,
};

const ROOM_CELSIUS: u16 = 22;
/// The chip's own tables end before this.
const OWN_TABLE_OFFSET: u32 = 0x1_0000;
const STEP_SCANS: usize = 26;
const PUSHES_TO_WHITE: u8 = 24;
const PUSHES_PER_LEVEL: u8 = 2;
const PRIMER: Area = Area {
    x: 0,
    y: 0,
    width: 32,
    height: 32,
};

/// Screen with its origin at the top left, showing only black and white.
pub struct Display {
    screen: Screen,
    buffer: u32,
    _power: Power,
}

impl Display {
    /// Returns a white display that is ready to animate.
    pub fn start(board: Board) -> Result<Self> {
        let (mut screen, power) = board.power_on()?;
        let buffer = screen.device_info()?.image_buffer;
        screen.set_temperature(ROOM_CELSIUS)?;
        let mut display = Self {
            screen,
            buffer,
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

    /// Makes a level mean how far a pixel is from black, so that updates can stop halfway
    /// without losing track of it.
    ///
    /// Lasts until the next picture or clearing. Returns whether the chip stored the table.
    pub fn use_steps(&mut self) -> Result<bool> {
        self.settle()?;
        let stock = self.screen.table_address()?;
        let own = stock + OWN_TABLE_OFFSET;
        self.screen.write_memory(own, table(STEP_SCANS, step))?;
        let mut stored = [0; STEP_SCANS * 32];
        self.screen.read_memory(own, &mut stored)?;
        let is_stored = table(STEP_SCANS, step).eq(stored);
        if is_stored {
            self.screen.follow_table(own)?;
        }
        Ok(is_stored)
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

/// Returns the number of pushes that bring a black pixel to a level.
fn pushes(level: Gray) -> u8 {
    (level.level() * PUSHES_PER_LEVEL).min(PUSHES_TO_WHITE)
}

fn step(old: Gray, new: Gray, scan: usize) -> Push {
    let (old, new) = (pushes(old), pushes(new));
    match scan < usize::from(old.abs_diff(new)) {
        true if new > old => Push::White,
        true => Push::Black,
        false => Push::Nothing,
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
        let words = frame
            .chunks_exact(usize::from(self.area.width) / 8)
            .flat_map(|row| row.rchunks_exact(2))
            .map(|pair| u16::from_be_bytes([pair[1], pair[0]]));
        let buffer = self.back_buffer();
        self.display.screen.load_into(buffer)?;
        self.display.screen.load_bits(self.area, words)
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
        self.display.buffer + (1 + self.back) * u32::from(WIDTH / 8)
    }
}

/// The panel is mounted so that its columns run from right to left.
fn mirrored(area: Area) -> Area {
    Area {
        x: WIDTH - area.x - area.width,
        ..area
    }
}
