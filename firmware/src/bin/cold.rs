//! Compares the pushes for the temperature of the room with those for 22 °C.
#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    display::{Display, HEIGHT, WIDTH},
    panel::PANEL,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, main, time::Rate};
use it8951::{Area, Pushes, plain};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const LEFT: Area = Area {
    x: 0,
    y: 0,
    width: WIDTH / 2,
    height: HEIGHT,
};
const RIGHT: Area = Area {
    x: WIDTH / 2,
    ..LEFT
};
const BLOCK: u16 = 48;
/// Told x and y within a half. Each page leaves its traces on the next one.
const PAGES: [fn(u16, u16) -> bool; 3] = [
    |x, y| (x / BLOCK + y / BLOCK).is_multiple_of(2),
    |_, y| (y / BLOCK).is_multiple_of(2),
    |_, y| y >= HEIGHT / 2,
];

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT cold");
    let celsius = board.celsius;
    let [usual, now] = [None, celsius].map(|celsius| PANEL.pushes(celsius, None));
    info!(
        "RESULT {celsius:?} C: {} pushes on the left, {} on the right",
        usual.full, now.full
    );
    if usual == now {
        info!("RESULT nothing to compare at this temperature");
    } else {
        match Display::start(board).and_then(|display| compare(display, usual, now)) {
            Ok(()) => info!("OK"),
            Err(failure) => error!("FAILED {failure:?}"),
        }
    }
    info!("DONE");
    loop {}
}

fn compare(mut display: Display, usual: Pushes, now: Pushes) -> Result<()> {
    PAGES.into_iter().try_for_each(|is_black| {
        [(LEFT, usual), (RIGHT, now)]
            .into_iter()
            .try_for_each(|(half, pushes)| {
                display.paint(half, is_black)?;
                if !display.use_table(plain(pushes))? {
                    info!("RESULT the chip did not store the table");
                }
                display.show(half, PANEL.scans(pushes.full))?;
                display.settle()
            })
    })?;
    display.stop()
}
