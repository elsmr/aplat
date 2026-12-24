#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    digits::Digits,
    display::{Display, HEIGHT, WIDTH},
    frames::Frames,
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, main, time::Rate};
use it8951::{Area, Scans};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const TARGET_RATE: u32 = 60;
const MEASURE_US: u32 = 500_000;
const REPEATS: usize = 3;
const FULL_BLACK: Scans = scans(26);
const SPEEDS: [u16; 4] = [20, 14, 10, 7];
const COUNTER: Digits = Digits {
    x: 1700,
    y: 24,
    count: 2,
    block: 16,
};
const BAR: Area = Area {
    x: 136,
    y: 600,
    width: 1600,
    height: 200,
};
const PAGE: Area = Area {
    x: 0,
    y: 128,
    width: WIDTH,
    height: HEIGHT - 128,
};

const fn scans(count: u16) -> Scans {
    Scans::new(count).expect("between 1 and 256")
}

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT motion");
    match Display::start(board).and_then(animate) {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

fn animate(mut display: Display) -> Result<()> {
    SPEEDS.into_iter().try_for_each(|speed| {
        (0..REPEATS).try_for_each(|_| {
            sweep(&mut display, BAR, 16, true, speed)?;
            sweep(&mut display, BAR, 16, false, speed)
        })?;
        sweep(&mut display, PAGE, 24, true, speed)?;
        sweep(&mut display, PAGE, 24, false, speed)
    })?;
    display.clear()?;
    compare_blacks(&mut display)?;
    display.stop()
}

fn sweep(display: &mut Display, area: Area, step: u16, black: bool, speed: u16) -> Result<()> {
    display.settle()?;
    display.paint(area, |_, _| black)?;
    let mut frames = Frames::per_second(TARGET_RATE);
    let mut slowest = u32::MAX;
    area.strips(step).try_for_each(|strip| {
        frames.wait();
        display.show(strip, scans(speed))?;
        match frames.measure(MEASURE_US) {
            Some(rate) => {
                slowest = slowest.min(rate);
                show_number(display, COUNTER, rate)
            }
            None => Ok(()),
        }
    })?;
    info!(
        "RESULT {speed} scans, {} px high: at least {slowest} fps, {} late",
        area.height, frames.late
    );
    Ok(())
}

fn show_number(display: &mut Display, digits: Digits, number: u32) -> Result<()> {
    display.paint(digits.area(), |x, y| digits.is_black(number, x, y))?;
    display.show(digits.area(), FULL_BLACK)
}

fn compare_blacks(display: &mut Display) -> Result<()> {
    [26, 20, 14, 10, 7]
        .into_iter()
        .zip(0..)
        .try_for_each(|(speed, column)| {
            let x = 136 + 328 * column;
            let patch = Area {
                x,
                y: 500,
                width: 288,
                height: 400,
            };
            display.paint(patch, |_, _| true)?;
            display.show(patch, scans(speed))?;
            show_number(
                display,
                Digits {
                    x: x + 80,
                    y: 940,
                    count: 2,
                    block: 16,
                },
                speed.into(),
            )
        })
}
