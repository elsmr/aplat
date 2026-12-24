#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result, Screen, set_spi_clock},
    display::WIDTH,
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, main, time::Rate};
use it8951::Area;
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const CLOCKS_MHZ: [u32; 1] = [40];
/// Each pass takes about one and a half minutes per clock.
const PASSES: usize = 150;
const SAFE_MHZ: u32 = 4;
const ROUNDS: u32 = 40;
const AREA: Area = Area {
    x: 0,
    y: 0,
    width: 640,
    height: 360,
};
const ROW_WORDS: usize = 320;
const WORDS: usize = 640 * 360 / 4;

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(SAFE_MHZ));
    info!("BOOT clock");
    let outcome = board.power_on().and_then(|(mut screen, _power)| {
        let buffer = screen.device_info()?.image_buffer;
        core::iter::repeat_n(CLOCKS_MHZ, PASSES)
            .flatten()
            .try_for_each(|clock| test(&mut screen, buffer, clock))
    });
    match outcome {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    info!("DONE");
    loop {}
}

fn test(screen: &mut Screen, buffer: u32, clock: u32) -> Result<()> {
    let (wrong, load_us) = (0..ROUNDS).try_fold((0, 0), |(wrong, load_us), round| {
        let seed = round * 0x9E37 + clock;
        set_spi_clock(screen, Rate::from_mhz(clock));
        let from = trace::now_us();
        screen.load(AREA, noise(seed))?;
        let took = trace::now_us().wrapping_sub(from);
        set_spi_clock(screen, Rate::from_mhz(SAFE_MHZ));
        let mut expected = noise(seed);
        let differing = (0..AREA.height).try_fold(0, |differing, y| {
            let mut row = [0; ROW_WORDS];
            screen.read_memory(buffer + u32::from(y) * u32::from(WIDTH), &mut row)?;
            let differing_here = row
                .as_chunks::<2>()
                .0
                .iter()
                .zip(&mut expected)
                .filter(|&(&stored, sent)| levels(stored) != sent)
                .count();
            Ok(differing + differing_here)
        })?;
        trace::clear();
        Ok((wrong + differing, load_us + took))
    })?;
    let kilobytes = ROUNDS * WORDS as u32 * 2 / 1000;
    info!(
        "RESULT {clock} MHz: {wrong} wrong words in {kilobytes} kB, {} us per load",
        load_us / ROUNDS
    );
    Ok(())
}

/// Returns the upper half of four pixels, the first one in the highest bits.
fn levels(stored: [u16; 2]) -> u16 {
    stored
        .into_iter()
        .flat_map(u16::to_le_bytes)
        .fold(0, |word, pixel| word << 4 | u16::from(pixel >> 4))
}

fn noise(seed: u32) -> impl ExactSizeIterator<Item = u16> {
    (0..WORDS).map(move |i| {
        let mixed = (i as u32 ^ seed.rotate_left(13)).wrapping_mul(0x9E37_79B1);
        ((mixed ^ mixed >> 15).wrapping_mul(0x85EB_CA77) >> 16) as u16
    })
}
