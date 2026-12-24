#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    display::Display,
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, main, time::Rate};
use it8951::{Area, Gray, Scans};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const PATCH: u16 = 104;
const RAMP: Area = Area {
    x: 104,
    y: 200,
    width: 16 * PATCH,
    height: 300,
};
const AT_ONCE: Area = Area {
    x: 520,
    y: 700,
    width: 400,
    height: 400,
};
const IN_STEPS: Area = Area {
    x: 920,
    y: 700,
    width: 400,
    height: 400,
};
const FULL: Scans = Scans::new(26).unwrap();
const QUARTER: Scans = Scans::new(7).unwrap();
const QUARTER_LEVELS: [u8; 4] = [9, 6, 3, 0];

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(4));
    info!("BOOT steps");
    match Display::start(board).and_then(show) {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

fn show(mut display: Display) -> Result<()> {
    let stored = display.use_steps()?;
    info!("RESULT own table stored: {stored}");
    if !stored {
        return display.stop();
    }
    ramp(&mut display)?;
    Delay::new().delay_millis(3000);
    fill(&mut display, RAMP, Gray::WHITE, FULL)?;
    Delay::new().delay_millis(3000);
    ramp(&mut display)?;
    fill(&mut display, AT_ONCE, Gray::BLACK, FULL)?;
    QUARTER_LEVELS
        .into_iter()
        .filter_map(Gray::new)
        .try_for_each(|level| fill(&mut display, IN_STEPS, level, QUARTER))?;
    display.stop()
}

fn ramp(display: &mut Display) -> Result<()> {
    display.paint_levels(RAMP, |x, _| {
        Gray::new((x / PATCH) as u8).unwrap_or(Gray::WHITE)
    })?;
    display.show(RAMP, FULL)?;
    display.settle()
}

fn fill(display: &mut Display, area: Area, level: Gray, scans: Scans) -> Result<()> {
    display.paint_levels(area, |_, _| level)?;
    display.show(area, scans)?;
    display.settle()
}
