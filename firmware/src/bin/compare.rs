#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    digits::Digits,
    display::Display,
    stepped::SteppedVideo,
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, main, time::Rate};
use it8951::{Area, Progress, Scans, step};
use log::{error, info};
use static_cell::StaticCell;

esp_bootloader_esp_idf::esp_app_desc!();

static MOVES: &[u8] = include_bytes!("../../assets/compare.bin");

const PAIR: Area = Area {
    x: 448,
    y: 420,
    width: 976,
    height: 272,
};
const CELLS: usize = PAIR.width as usize * PAIR.height as usize / 8;
/// Ends after about 8 minutes, so that the panel does not stay under voltage.
const PLAYS: u32 = 50;
const PAUSE_MS: u32 = 2500;
const FULL: Scans = Scans::new(26).unwrap();
const STEP: Scans = Scans::new(7).unwrap();
const LABELS_X: [u16; 2] = [664, 1160];
const LABELS_Y: u16 = 730;

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT compare");
    match Display::start(board).and_then(show) {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

fn show(mut display: Display) -> Result<()> {
    static PIXELS: StaticCell<[Progress; CELLS]> = StaticCell::new();
    let pixels = PIXELS.init_with(|| [Progress::WHITE; CELLS]);

    LABELS_X
        .into_iter()
        .zip(1..)
        .try_for_each(|(x, number)| show_number(&mut display, x, LABELS_Y, number))?;
    if !display.use_table(step)? {
        info!("RESULT the chip did not store the table");
        return display.stop();
    }
    let mut video = SteppedVideo::start(&mut display, PAIR, pixels, STEP)?;
    (1..=PLAYS).try_for_each(|play| {
        let updates = MOVES.as_chunks::<2>().0.chunks_exact(CELLS);
        let (from, count) = (trace::now_us(), updates.len() as u32);
        updates
            .into_iter()
            .try_for_each(|moves| video.step_by(moves))?;
        let took = trace::now_us().wrapping_sub(from) / 1000;
        video.clean()?;
        if play == 1 {
            info!("RESULT {count} updates in {took} ms, repeating");
            info!("DONE");
        }
        Delay::new().delay_millis(PAUSE_MS);
        Ok(())
    })?;
    video.finish(&[0xFF; CELLS])?;
    display.stop()
}

fn show_number(display: &mut Display, x: u16, y: u16, number: u32) -> Result<()> {
    let digits = Digits {
        x,
        y,
        count: 1,
        block: 12,
    };
    display.paint(digits.area(), |x, y| digits.is_black(number, x, y))?;
    display.show(digits.area(), FULL)?;
    display.settle()
}
