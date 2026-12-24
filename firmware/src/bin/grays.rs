#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    digits::Digits,
    display::Display,
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, main, time::Rate};
use it8951::{Area, Gray, Push, Scans};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const PITCH: u16 = 160;
const PATCH: u16 = 100;
const MARGIN: u16 = 30;
const PATCHES: u16 = 8;
const FIELD_HEIGHT: u16 = 160;
const FIELD_PITCH: u16 = 200;
const FIELDS: u16 = 6;
const CHART: Area = Area {
    x: 320,
    y: 140,
    width: PATCHES * PITCH,
    height: FIELDS * FIELD_PITCH,
};
const FULL: Scans = Scans::new(26).unwrap();
const SHORT: Scans = Scans::new(10).unwrap();

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT grays");
    match Display::start(board).and_then(show) {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

/// Levels 1 to 8 are that many pushes away from black or white, whichever the pixel had.
fn rule(old: Gray, new: Gray, scan: usize) -> Push {
    match (old, new.level()) {
        (Gray::WHITE, 0) if scan < 24 => Push::Black,
        (Gray::WHITE, pushes @ 1..=8) if scan < pushes.into() => Push::Black,
        (Gray::BLACK, pushes @ 1..=8) if scan < pushes.into() => Push::White,
        _ => Push::Nothing,
    }
}

/// Shows fields of dots that are 75, 50 and 25 percent white, first for pushes from white and
/// then for pushes from black, with a patch for each number of pushes.
fn show(mut display: Display) -> Result<()> {
    (0..PATCHES).try_for_each(|i| {
        let x = CHART.x + i * PITCH + 60;
        show_number(&mut display, x, 60, u32::from(i) + 1)
    })?;
    (0..FIELDS).try_for_each(|i| {
        let y = CHART.y + i * FIELD_PITCH + 50;
        show_number(&mut display, CHART.x - 100, y, u32::from(i) + 1)
    })?;
    if !display.use_table(rule)? {
        info!("RESULT the chip did not store the table");
        return display.stop();
    }
    [false, true].into_iter().try_for_each(|is_pushed| {
        display.paint_levels(CHART, |x, y| {
            Gray::new(level(x, y, is_pushed)).unwrap_or(Gray::WHITE)
        })?;
        display.show(CHART, if is_pushed { SHORT } else { FULL })?;
        display.settle()
    })?;
    display.stop()
}

fn level(x: u16, y: u16, is_pushed: bool) -> u8 {
    let (field, down) = (y / FIELD_PITCH, y % FIELD_PITCH);
    let (patch, across) = (x / PITCH, x % PITCH);
    let is_patch = [across, down]
        .iter()
        .all(|at| (MARGIN..MARGIN + PATCH).contains(at));
    let is_white_dot = match field % 3 {
        0 => (x + 2 * y) % 4 != 0,
        1 => (x + y) % 2 == 0,
        _ => (x + 2 * y) % 4 == 0,
    };
    match is_pushed {
        _ if down >= FIELD_HEIGHT => 15,
        true if is_patch => patch as u8 + 1,
        false if is_patch && field < 3 => 15,
        false if is_patch => 0,
        _ if is_white_dot => 15,
        _ => 0,
    }
}

fn show_number(display: &mut Display, x: u16, y: u16, number: u32) -> Result<()> {
    let digits = Digits {
        x,
        y,
        count: 1,
        block: 12,
    };
    display.paint(digits.area(), |x, y| digits.is_black(number, x, y))?;
    display.show(digits.area(), FULL)?;
    display.settle()
}
