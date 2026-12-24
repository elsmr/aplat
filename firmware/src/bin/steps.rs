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
const CYCLES: u32 = 5;
const STEP: Scans = Scans::new(7).unwrap();
const TO_WHITE: Scans = Scans::new(16).unwrap();
const PULSE: Scans = Scans::new(26).unwrap();

const WHITE: u8 = 15;
/// Levels that stand for white after a pulse, and the pushes of that pulse.
const PULSED: [(u8, &[(usize, Push)]); 8] = [
    (1, &[(1, Push::White), (1, Push::Black)]),
    (2, &[(2, Push::White), (2, Push::Black)]),
    (4, &[(3, Push::White), (3, Push::Black)]),
    (
        5,
        &[
            (1, Push::Black),
            (1, Push::White),
            (1, Push::Black),
            (1, Push::White),
        ],
    ),
    (
        7,
        &[
            (1, Push::Black),
            (1, Push::White),
            (1, Push::Black),
            (1, Push::White),
            (1, Push::Black),
            (1, Push::White),
        ],
    ),
    (8, &[(1, Push::White), (2, Push::Black), (1, Push::White)]),
    (10, &[(10, Push::Black), (10, Push::White)]),
    (11, &[(12, Push::Black), (12, Push::White)]),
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

fn show(mut display: Display) -> Result<()> {
    if !display.use_table(rule)? {
        info!("RESULT the chip did not store the table");
        return display.stop();
    }
    (1..=CYCLES).try_for_each(|_| {
        let mut go = |scans, level| {
            draw(
                &mut display,
                scans,
                |_, inside| {
                    if inside { level } else { WHITE }
                },
            )
        };
        go(TO_WHITE, 9)?;
        [6, 3, 0, 3, 6, 9]
            .into_iter()
            .try_for_each(|level| go(STEP, level))?;
        go(TO_WHITE, WHITE)
    })?;
    draw(&mut display, PULSE, |patch, inside| match inside {
        true => PULSED[usize::from(patch) - 1].0,
        false => WHITE,
    })?;
    Delay::new().delay_millis(500);
    display.stop()
}
