#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result, Screen},
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, main, time::Rate};
use it8951::{Area, Gray, Mode, NO_DEBUG_TEXT};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const SCAN_COUNTS: u32 = 0x2B228;
const ROOM_CELSIUS: u16 = 22;
const WHOLE_SCREEN: Area = Area {
    x: 0,
    y: 0,
    width: 1872,
    height: 1404,
};
const SQUARES: [Area; 4] = [
    square(200, 300),
    square(700, 300),
    square(1200, 300),
    square(700, 900),
];

const fn square(x: u16, y: u16) -> Area {
    Area {
        x,
        y,
        width: 256,
        height: 256,
    }
}

/// Timing of a group of updates, in microseconds from the first command.
#[derive(Debug)]
#[expect(dead_code)]
struct Timing {
    commands_us: u32,
    finished_us: u32,
    most_engines: u32,
}

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT overlap");
    match board
        .power_on()
        .and_then(|(mut screen, _power)| compare(&mut screen))
    {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

fn compare(screen: &mut Screen) -> Result<()> {
    let device = screen.device_info()?;
    info!("INFO firmware {}", device.firmware.escape_ascii());
    info!("INFO waveform {}", device.waveform.escape_ascii());
    screen.set_temperature(ROOM_CELSIUS)?;

    screen.fill(WHOLE_SCREEN, Gray::WHITE)?;
    let clear = timed(screen, |screen| {
        screen.display_and_wait(WHOLE_SCREEN, Mode::Init)
    })?;
    info!("RESULT clear screen: {clear:?}");

    let buffer = device.image_buffer;
    let waiting = |screen: &mut Screen, area| screen.display_and_wait(area, Mode::Du);
    let overlapping = |screen: &mut Screen, area| screen.display_from(buffer, area, Mode::Du);
    report(screen, "waiting", waiting)?;
    report(screen, "overlapping", overlapping)?;

    info!(
        "INFO scans per mode, minus 1: {:x?}",
        screen.read_code::<4>(SCAN_COUNTS)?
    );
    match NO_DEBUG_TEXT.apply(screen) {
        Ok(()) => {
            report(screen, "patched", overlapping)?;
            screen.nap()?;
            screen.set_temperature(ROOM_CELSIUS)?;
            report(screen, "patched, after a nap", overlapping)
        }
        Err(failure) => {
            error!("PATCH {failure:?}");
            Ok(())
        }
    }
}

fn report(
    screen: &mut Screen,
    name: &str,
    display: impl Fn(&mut Screen, Area) -> Result<()>,
) -> Result<()> {
    trace::clear();
    [Gray::BLACK, Gray::WHITE].into_iter().try_for_each(|gray| {
        info!(
            "RESULT {name}, {gray:?}: {:?}",
            squares(screen, gray, &display)?
        );
        Ok(())
    })
}

fn squares(
    screen: &mut Screen,
    gray: Gray,
    display: impl Fn(&mut Screen, Area) -> Result<()>,
) -> Result<Timing> {
    SQUARES
        .into_iter()
        .try_for_each(|area| screen.fill(area, gray))?;
    timed(screen, |screen| {
        SQUARES
            .into_iter()
            .try_for_each(|area| display(screen, area))
    })
}

fn timed(screen: &mut Screen, start: impl FnOnce(&mut Screen) -> Result<()>) -> Result<Timing> {
    let from = trace::now_us();
    let elapsed = || trace::now_us().wrapping_sub(from);
    start(screen)?;
    let commands_us = elapsed();
    let mut most_engines = 0;
    loop {
        match screen.busy_engines()?.count_ones() {
            0 => {
                return Ok(Timing {
                    commands_us,
                    finished_us: elapsed(),
                    most_engines,
                });
            }
            running => most_engines = most_engines.max(running),
        }
    }
}
