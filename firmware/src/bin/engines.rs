#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result, Screen},
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, main, time::Rate};
use it8951::{Area, Engine, Gray, Mode, Scans};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const ROOM_CELSIUS: u16 = 22;
const PAUSE_MS: u32 = 800;
const WHOLE_SCREEN: Area = Area {
    x: 0,
    y: 0,
    width: 1872,
    height: 1404,
};
const BAR: Area = Area {
    x: 136,
    y: 300,
    width: 1600,
    height: 64,
};
const PRIMER: Area = Area {
    x: 0,
    y: 0,
    width: 32,
    height: 32,
};
const SWEEP_SCANS: [u16; 3] = [26, 16, 10];
const PATCH_SCANS: [u16; 7] = [26, 20, 16, 12, 9, 6, 4];

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT engines");
    match board
        .power_on()
        .and_then(|(mut screen, _power)| show(&mut screen))
    {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

fn show(screen: &mut Screen) -> Result<()> {
    let buffer = screen.device_info()?.image_buffer;
    screen.set_temperature(ROOM_CELSIUS)?;
    screen.fill(WHOLE_SCREEN, Gray::WHITE)?;
    screen.display_and_wait(WHOLE_SCREEN, Mode::Init)?;
    settle(screen)?;

    screen.hold_panel_power(true)?;
    screen.display_from(buffer, PRIMER, Mode::Du)?;
    settle(screen)?;

    SWEEP_SCANS
        .into_iter()
        .filter_map(Scans::new)
        .try_for_each(|scans| {
            sweep(screen, buffer, Gray::BLACK, scans)?;
            sweep(screen, buffer, Gray::WHITE, scans)
        })?;
    PATCH_SCANS
        .into_iter()
        .filter_map(Scans::new)
        .zip(0..)
        .try_for_each(|(scans, column)| {
            let patch = Area {
                x: 176 + 224 * column,
                y: 700,
                width: 176,
                height: 300,
            };
            screen.fill(patch, Gray::BLACK)?;
            start(screen, buffer, patch, scans)
        })?;
    settle(screen)?;
    screen.hold_panel_power(false)
}

fn sweep(screen: &mut Screen, buffer: u32, gray: Gray, scans: Scans) -> Result<()> {
    screen.fill(BAR, gray)?;
    let from = trace::now_us();
    let strips = BAR.strips(16).try_fold(0, |count, strip| {
        start(screen, buffer, strip, scans).map(|()| count + 1)
    })?;
    let started = trace::now_us().wrapping_sub(from);
    settle(screen)?;
    let finished = trace::now_us().wrapping_sub(from);
    info!(
        "RESULT {gray:?} {scans:?}: {}/s, last one took {} ms",
        strips * 1_000_000 / started,
        (finished - started) / 1000
    );
    Delay::new().delay_millis(PAUSE_MS);
    Ok(())
}

fn start(screen: &mut Screen, buffer: u32, area: Area, scans: Scans) -> Result<()> {
    let engine = loop {
        if let Some(engine) = Engine::first_free(screen.busy_engines()?) {
            break engine;
        }
    };
    screen.start_engine(engine, buffer, area, scans)
}

fn settle(screen: &mut Screen) -> Result<()> {
    while screen.busy_engines()? != 0 {}
    Ok(())
}
