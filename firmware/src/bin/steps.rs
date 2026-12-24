#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    digits::Digits,
    display::Display,
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, main, time::Rate};
use it8951::{Area, Gray, Push, Scans};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const PITCH: u16 = 208;
const STRIP: Area = Area {
    x: 104,
    y: 500,
    width: 8 * PITCH,
    height: 200,
};
const CYCLES: u32 = 15;
const STEP: Scans = Scans::new(7).unwrap();
const TO_WHITE: Scans = Scans::new(16).unwrap();
const PULSE: Scans = Scans::new(46).unwrap();

const WHITE: u8 = 15;
const WHITE_AFTER_28: u8 = 13;
const WHITE_AFTER_32: u8 = 14;
const PULSED_6: u8 = 10;
const PULSED_12: u8 = 11;
const PULSED_22: u8 = 8;

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT steps");
    match Display::start(board).and_then(show) {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

fn rule(old: Gray, new: Gray, scan: usize) -> Push {
    let pushes = |level: u8| match level {
        WHITE_AFTER_28 => 28,
        WHITE_AFTER_32 => 32,
        12.. => 24,
        _ => 2 * level,
    };
    let pulse = |length| match scan {
        scan if scan < length => Push::Black,
        scan if scan < 2 * length => Push::White,
        _ => Push::Nothing,
    };
    match (old.level(), new.level()) {
        (WHITE, PULSED_6) => pulse(6),
        (WHITE, PULSED_12) => pulse(12),
        (WHITE, PULSED_22) => pulse(22),
        (old, new) => match scan < usize::from(pushes(old).abs_diff(pushes(new))) {
            true if new > old => Push::White,
            true => Push::Black,
            false => Push::Nothing,
        },
    }
}

/// * `level` - told the number of a patch and whether the pixel is part of the number
fn draw(display: &mut Display, scans: Scans, level: impl Fn(u16, bool) -> u8) -> Result<()> {
    let digit = Digits {
        x: 0,
        y: 0,
        count: 1,
        block: 40,
    };
    display.paint_levels(STRIP, |x, y| {
        let (patch, x) = (x / PITCH + 1, x % PITCH);
        let inside = x < digit.area().width && digit.is_black(patch.into(), x, y);
        Gray::new(level(patch, inside)).unwrap_or(Gray::WHITE)
    })?;
    display.settle()?;
    display.show(STRIP, scans)?;
    display.settle()
}

fn white(patch: u16) -> u8 {
    match patch {
        3 => WHITE_AFTER_28,
        4 => WHITE_AFTER_32,
        _ => WHITE,
    }
}

fn show(mut display: Display) -> Result<()> {
    if !display.use_table(rule)? {
        info!("RESULT the chip did not store the table");
        return display.stop();
    }
    (1..=CYCLES).try_for_each(|cycle| {
        let mut go = |scans, level| {
            draw(&mut display, scans, |patch, inside| match inside {
                true if patch != 2 || cycle == CYCLES => level,
                true => WHITE,
                false => WHITE,
            })
        };
        go(TO_WHITE, 9)?;
        [6, 3, 0, 3, 6, 9]
            .into_iter()
            .try_for_each(|level| go(STEP, level))?;
        draw(&mut display, TO_WHITE, |patch, inside| {
            if inside { white(patch) } else { WHITE }
        })
    })?;
    draw(&mut display, PULSE, |patch, inside| match (patch, inside) {
        (5, _) | (7, true) => PULSED_6,
        (6, _) => PULSED_12,
        (8, _) => PULSED_22,
        (patch, true) => white(patch),
        _ => WHITE,
    })?;
    Delay::new().delay_millis(500);
    display.stop()
}
