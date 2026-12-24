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
const PAUSE_MS: u32 = 400;
const FRAME_US: u32 = 1_000_000 / 60;
const WHOLE_SCREEN: Area = Area {
    x: 0,
    y: 0,
    width: 1872,
    height: 1404,
};
const PRIMER: Area = Area {
    x: 0,
    y: 0,
    width: 32,
    height: 32,
};
const BAR: Area = Area {
    x: 136,
    y: 600,
    width: 1600,
    height: 200,
};
const SCANS: [u16; 3] = [20, 14, 10];
const REPEATS: usize = 3;

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT motion");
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

    SCANS
        .into_iter()
        .filter_map(Scans::new)
        .try_for_each(|scans| {
            (0..REPEATS).try_for_each(|_| {
                sweep(screen, buffer, BAR, 16, Gray::BLACK, scans)?;
                sweep(screen, buffer, BAR, 16, Gray::WHITE, scans)
            })?;
            sweep(screen, buffer, WHOLE_SCREEN, 24, Gray::BLACK, scans)?;
            sweep(screen, buffer, WHOLE_SCREEN, 24, Gray::WHITE, scans)
        })?;
    screen.display_and_wait(WHOLE_SCREEN, Mode::Init)?;
    settle(screen)?;
    screen.hold_panel_power(false)
}

fn sweep(
    screen: &mut Screen,
    buffer: u32,
    area: Area,
    strip_width: u16,
    gray: Gray,
    scans: Scans,
) -> Result<()> {
    screen.fill(area, gray)?;
    let from = trace::now_us();
    let elapsed = || trace::now_us().wrapping_sub(from);
    let latest = area
        .strips(strip_width)
        .zip(0..)
        .try_fold(0, |latest, (strip, frame)| {
            let due = frame * FRAME_US;
            while elapsed() < due {}
            start(screen, buffer, strip, scans)?;
            Ok(elapsed().saturating_sub(due).max(latest))
        })?;
    settle(screen)?;
    info!(
        "RESULT {} px high, {scans:?}, {gray:?}: at most {latest} us late",
        area.height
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
