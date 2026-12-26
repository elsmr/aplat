//! Finds out whether a plain change and a refresh can run at the same time.
//!
//! They can if an engine reads the levels for black and white only when it starts. The display chip
//! keeps a record of what it drew, so nobody has to look.
#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    display::{Display, LAYER_BYTES, WIDTH},
    panel::PANEL,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, main, time::Rate};
use it8951::{Area, Engine, Gray, REFRESHED, Register, plain_or_refresh};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const PLAIN: [Gray; 2] = [Gray::BLACK, Gray::WHITE];
const FIRST: Area = Area {
    x: 320,
    y: 200,
    width: 320,
    height: 1000,
};
const SECOND: Area = Area { x: 1280, ..FIRST };
/// From one start to the next, around the time of one scan.
const DELAYS_MS: [u32; 7] = [0, 1, 3, 6, 12, 25, 100];
const ROW_WORDS: usize = FIRST.width as usize / 2;
const STRIPE: usize = 16;
/// Has the address of the record, which has one byte per pixel with its level in both halves.
const RECORD: Register = Register(0x117C);

/// Pictures of one bit per pixel, next to each other in the memory.
#[derive(Clone, Copy)]
enum Layer {
    Stripes,
    White,
}

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT mixed");
    match Display::start(board).and_then(try_all) {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    info!("DONE");
    loop {}
}

fn try_all(mut display: Display) -> Result<()> {
    let is_stored = display.use_table(plain_or_refresh(PANEL.pushes(None, None)))?;
    info!("RESULT table stored: {is_stored}");
    display.screen.use_one_bit_images(true)?;
    [(Layer::Stripes, [0xFFFF, 0]), (Layer::White, [0xFFFF; 2])]
        .into_iter()
        .try_for_each(|(layer, pair)| {
            display.screen.load_into(address(&display, layer))?;
            let words = usize::from(FIRST.width / 16) * usize::from(FIRST.height);
            [FIRST, SECOND].into_iter().try_for_each(|area| {
                let pixels = pair.into_iter().cycle().take(words);
                display.screen.load_bits(area, pixels)
            })
        })?;
    DELAYS_MS.into_iter().try_for_each(|delay_ms| {
        start(
            &mut display,
            Engine::FIRST,
            FIRST,
            Layer::Stripes,
            REFRESHED,
        )?;
        Delay::new().delay_millis(delay_ms);
        let other = Engine::all().nth(1).unwrap_or(Engine::FIRST);
        start(&mut display, other, SECOND, Layer::Stripes, PLAIN)?;
        let busy = display.screen.busy_engines()?;
        display.settle()?;
        let first = wrong_rows(&mut display, FIRST, REFRESHED)?;
        let second = wrong_rows(&mut display, SECOND, PLAIN)?;
        info!(
            "RESULT {delay_ms} ms apart, engines {busy:#b}: {first} rows of the refresh and \
             {second} of the plain change are wrong"
        );
        start(&mut display, Engine::FIRST, FIRST, Layer::White, PLAIN)?;
        start(&mut display, other, SECOND, Layer::White, PLAIN)?;
        display.settle()
    })?;
    display.stop()
}

fn start(
    display: &mut Display,
    engine: Engine,
    area: Area,
    layer: Layer,
    levels: [Gray; 2],
) -> Result<()> {
    let address = address(display, layer);
    let scans = PANEL.scans(PANEL.pushes(None, None));
    display.screen.set_bit_levels(levels)?;
    display.screen.start_engine(engine, address, area, scans)
}

fn wrong_rows(display: &mut Display, area: Area, [black, white]: [Gray; 2]) -> Result<usize> {
    let [low, high] = [RECORD, Register(RECORD.0 + 2)].map(|half| display.screen.register(half));
    let record = u32::from(high?) << 16 | u32::from(low?);
    let mut first_row = true;
    (area.y..area.y + area.height).try_fold(0, |wrong, y| {
        let mut row = [0; ROW_WORDS];
        let from = record + u32::from(y) * u32::from(WIDTH) + u32::from(area.x);
        display.screen.read_memory(from, &mut row)?;
        let bytes = row.map(u16::to_le_bytes);
        if core::mem::take(&mut first_row) {
            info!("RESULT record {record:#x}: {:02x?}", &bytes[..STRIPE]);
        }
        let is_right = bytes.as_flattened().iter().enumerate().all(|(x, &byte)| {
            let level = if (x / STRIPE).is_multiple_of(2) {
                white
            } else {
                black
            };
            byte == level.level() * 0x11
        });
        Ok(wrong + usize::from(!is_right))
    })
}

fn address(display: &Display, layer: Layer) -> u32 {
    display.buffer + layer as u32 * LAYER_BYTES
}
