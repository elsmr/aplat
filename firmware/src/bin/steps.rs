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

const PITCH: u16 = 288;
const STRIP: Area = Area {
    x: 72,
    y: 500,
    width: 6 * PITCH,
    height: 240,
};
const BOX_WIDTH: u16 = 240;
const CYCLES: u32 = 8;
const STEP: Scans = Scans::new(7).unwrap();
const TO_WHITE: Scans = Scans::new(16).unwrap();
const PULSE: Scans = Scans::new(32).unwrap();
const FULL: Scans = Scans::new(26).unwrap();

const WHITE: u8 = 15;
/// Levels that stand for white after a pulse, and the pushes of that pulse.
const PULSED: [(u8, &[(usize, Push)]); 6] = [
    (
        1,
        &[
            (1, Push::Black),
            (1, Push::White),
            (1, Push::Black),
            (1, Push::White),
        ],
    ),
    (
        2,
        &[
            (1, Push::Black),
            (1, Push::White),
            (1, Push::Black),
            (1, Push::White),
            (1, Push::Black),
            (1, Push::White),
        ],
    ),
    (4, &[(1, Push::Black), (1, Push::White)]),
    (5, &[(10, Push::Black), (10, Push::White)]),
    (
        7,
        &[(10, Push::Nothing), (10, Push::Black), (10, Push::White)],
    ),
    (8, &[]),
];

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
    let (old, new) = (old.level(), new.level());
    let pulse = PULSED
        .iter()
        .find(|&&(level, _)| (old, new) == (WHITE, level));
    if let Some((_, parts)) = pulse {
        return parts
            .iter()
            .flat_map(|&(count, push)| core::iter::repeat_n(push, count))
            .nth(scan)
            .unwrap_or(Push::Nothing);
    }
    let pushes = |level: u8| (2 * level).min(24);
    match scan < usize::from(pushes(old).abs_diff(pushes(new))) {
        true if new > old => Push::White,
        true => Push::Black,
        false => Push::Nothing,
    }
}

/// * `level` - told the number of a box, and x and y within it
fn draw(display: &mut Display, scans: Scans, level: impl Fn(u16, u16, u16) -> u8) -> Result<()> {
    display.paint_levels(STRIP, |x, y| {
        let (number, x) = (x / PITCH + 1, x % PITCH);
        let level = if x < BOX_WIDTH {
            level(number, x, y)
        } else {
            WHITE
        };
        Gray::new(level).unwrap_or(Gray::WHITE)
    })?;
    display.settle()?;
    display.show(STRIP, scans)?;
    display.settle()
}

fn noise(x: u16, y: u16, seed: u32) -> bool {
    let mixed = (u32::from(x) << 16 | u32::from(y)) ^ seed.wrapping_mul(0x9E37_79B1);
    let mixed = (mixed ^ mixed >> 15).wrapping_mul(0x85EB_CA77);
    (mixed ^ mixed >> 13).wrapping_mul(0xC2B2_AE3D) >> 31 == 1
}

fn pulsed(number: u16, x: u16, y: u16) -> u8 {
    match number {
        1..=4 => PULSED[usize::from(number) - 1].0,
        5 => PULSED[3 + usize::from((x + y) % 2)].0,
        _ => PULSED[5].0,
    }
}

fn show(mut display: Display) -> Result<()> {
    (1..=6).try_for_each(|number| {
        let digit = Digits {
            x: STRIP.x + (number - 1) * PITCH + 84,
            y: STRIP.y + STRIP.height + 60,
            count: 1,
            block: 16,
        };
        display.paint(digit.area(), |x, y| digit.is_black(number.into(), x, y))?;
        display.show(digit.area(), FULL)?;
        display.settle()
    })?;
    if !display.use_table(rule)? {
        info!("RESULT the chip did not store the table");
        return display.stop();
    }
    (1..=CYCLES).try_for_each(|cycle| {
        let mut go = |scans, level| {
            draw(&mut display, scans, |_, x, y| {
                if noise(x, y, cycle) { level } else { WHITE }
            })
        };
        go(TO_WHITE, 9)?;
        [6, 3, 0, 3, 6, 9]
            .into_iter()
            .try_for_each(|level| go(STEP, level))?;
        go(TO_WHITE, WHITE)
    })?;
    Delay::new().delay_millis(4000);
    (1..=6).try_for_each(|last| {
        draw(&mut display, PULSE, |number, x, y| {
            if number <= last {
                pulsed(number, x, y)
            } else {
                WHITE
            }
        })?;
        Delay::new().delay_millis(1500);
        Ok(())
    })?;
    display.stop()
}
