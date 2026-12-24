use it8951::{Area, Engine, Gray, Mode, Scans, pack};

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

    /// Flashes the whole screen to remove every trace of earlier images.
    pub fn clear(&mut self) -> Result<()> {
        self.settle()?;
        self.screen.fill(WHOLE, Gray::WHITE)?;
        self.screen.display_and_wait(WHOLE, Mode::Init)?;
        self.settle()?;
        self.screen.hold_panel_power(true)?;
        self.screen.display_from(self.buffer, PRIMER, Mode::Du)?;
        self.settle()
    }

    /// Prepares pixels without showing them.
    ///
    /// * `area` - x and width must be multiples of 4
    /// * `is_black` - told x and y within the area
    pub fn paint(&mut self, area: Area, is_black: impl Fn(u16, u16) -> bool) -> Result<()> {
        let pixel = |x, y| {
            if is_black(x, y) {
                Gray::BLACK
            } else {
                Gray::WHITE
            }
        };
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

/// The panel is mounted so that its columns run from right to left.
fn mirrored(area: Area) -> Area {
    Area {
        x: WIDTH - area.x - area.width,
        ..area
    }
}
