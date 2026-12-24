#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result, Screen},
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, main, time::Rate};
use it8951::{Area, Gray, Mode};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const ROOM_CELSIUS: u16 = 22;
const REPEATS: usize = 3;
const PAUSE_MS: u32 = 1000;
const WHOLE_SCREEN: Area = Area {
    x: 0,
    y: 0,
    width: 1872,
    height: 1404,
};
const BAR: Area = Area {
    x: 136,
    y: 660,
    width: 1600,
    height: 64,
};

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT strips");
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
    clean(screen)?;
    (0..REPEATS).try_for_each(|_| {
        sweep(screen, buffer, "bar grows", BAR, 16, Gray::BLACK)?;
        sweep(screen, buffer, "bar empties", BAR, 16, Gray::WHITE)
    })?;
    sweep(
        screen,
        buffer,
        "page wipe to black",
        WHOLE_SCREEN,
        24,
        Gray::BLACK,
    )?;
    sweep(
        screen,
        buffer,
        "page wipe to white",
        WHOLE_SCREEN,
        24,
        Gray::WHITE,
    )?;
    clean(screen)
}

fn clean(screen: &mut Screen) -> Result<()> {
    screen.fill(WHOLE_SCREEN, Gray::WHITE)?;
    screen.display_and_wait(WHOLE_SCREEN, Mode::Init)?;
    settle(screen)
}

fn sweep(
    screen: &mut Screen,
    buffer: u32,
    name: &str,
    area: Area,
    strip_width: u16,
    gray: Gray,
) -> Result<()> {
    screen.fill(area, gray)?;
    trace::clear();
    let from = trace::now_us();
    let strips = area.strips(strip_width).try_fold(0, |count, strip| {
        screen
            .display_from(buffer, strip, Mode::Du)
            .map(|()| count + 1)
    })?;
    let started = trace::now_us().wrapping_sub(from);
    settle(screen)?;
    let finished = trace::now_us().wrapping_sub(from);
    let per_second = strips * 1_000_000 / started;
    info!(
        "RESULT {name}: {strips} strips, {per_second}/s, {} ms in all",
        finished / 1000
    );
    Delay::new().delay_millis(PAUSE_MS);
    Ok(())
}

fn settle(screen: &mut Screen) -> Result<()> {
    while screen.busy_engines()? != 0 {}
    Ok(())
}
