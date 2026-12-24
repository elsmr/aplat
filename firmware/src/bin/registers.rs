#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result, Screen},
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, main, time::Rate};
use it8951::{Area, Gray, Mode, Register};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const ROOM_CELSIUS: u16 = 22;
const WHOLE_SCREEN: Area = Area {
    x: 0,
    y: 0,
    width: 1872,
    height: 1404,
};
const FIRST: Area = Area {
    x: 0x140,
    y: 0x180,
    width: 0x1C0,
    height: 0x60,
};
const SECOND: Area = Area {
    x: 0x440,
    y: 0x280,
    width: 0x100,
    height: 0x50,
};
const RANGES: [(u16, u16); 9] = [
    (0x1000, 0x1008),
    (0x1040, 0x1048),
    (0x1080, 0x1088),
    (0x10C0, 0x10C8),
    (0x1100, 0x1148),
    (0x1178, 0x1188),
    (0x11C0, 0x1210),
    (0x1220, 0x1228),
    (0x1250, 0x1280),
];

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT registers");
    match board
        .power_on()
        .and_then(|(mut screen, _power)| watch(&mut screen))
    {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

fn watch(screen: &mut Screen) -> Result<()> {
    let buffer = screen.device_info()?.image_buffer;
    screen.set_temperature(ROOM_CELSIUS)?;
    screen.fill(WHOLE_SCREEN, Gray::WHITE)?;
    screen.display_and_wait(WHOLE_SCREEN, Mode::Init)?;
    settle(screen)?;
    show(screen, "idle after init")?;

    [Gray::BLACK, Gray::WHITE]
        .into_iter()
        .try_for_each(|gray| {
            screen.fill(FIRST, gray)?;
            screen.fill(SECOND, gray)?;
            screen.display_from(buffer, FIRST, Mode::Du)?;
            screen.display_from(buffer, SECOND, Mode::Du)?;
            show(screen, "two running")?;
            settle(screen)
        })?;
    show(screen, "idle after two")
}

fn show(screen: &mut Screen, moment: &str) -> Result<()> {
    let mut values = [[0; 40]; RANGES.len()];
    for (&(from, to), row) in RANGES.iter().zip(&mut values) {
        for (address, value) in (from..to).step_by(2).zip(row) {
            *value = screen.register(Register(address))?;
        }
    }
    info!("REG -- {moment}");
    for ((from, to), row) in RANGES.into_iter().zip(values) {
        info!(
            "REG {from:04x}: {:04x?}",
            &row[..usize::from(to - from) / 2]
        );
    }
    Ok(())
}

fn settle(screen: &mut Screen) -> Result<()> {
    while screen.busy_engines()? != 0 {}
    Ok(())
}
