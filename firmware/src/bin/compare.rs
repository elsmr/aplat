#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    digits::Digits,
    display::Display,
    stepped::{DEEP_CLEANING, HASTY_STEP, SteppedVideo},
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, main, time::Rate};
use it8951::{Area, Cell, Levels, Scans, step};
use log::{error, info};
use static_cell::StaticCell;

esp_bootloader_esp_idf::esp_app_desc!();

static LEVELS: &[u8] = include_bytes!("../../assets/compare.bin");

const CLIP: Area = Area {
    x: 616,
    y: 420,
    width: 640,
    height: 360,
};
const CELLS: usize = CLIP.width as usize * CLIP.height as usize / 8;
/// Ends after about 8 minutes, so that the panel does not stay under voltage.
const ROUNDS: u32 = 20;
const PAUSE_MS: u32 = 3500;
const QUIET_MS: u32 = 1500;
/// Updates at the end of a clip that clean deeply.
const CLEANING_UPDATES: usize = 9;
const FULL: Scans = Scans::new(26).unwrap();
const NUMBER: Digits = Digits {
    x: CLIP.x + CLIP.width + 12,
    y: CLIP.y + CLIP.height - 90,
    count: 1,
    block: 8,
};
const FPS: Digits = Digits {
    y: CLIP.y + CLIP.height - 40,
    count: 2,
    ..NUMBER
};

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
    static PIXELS: StaticCell<[Levels; CELLS]> = StaticCell::new();
    let pixels = PIXELS.init_with(|| [Levels::WHITE; CELLS]);

    if !display.use_table(step)? {
        info!("RESULT the chip did not store the table");
        return display.stop();
    }
    let updates = LEVELS.as_chunks::<4>().0;
    let clips = updates.chunks_exact(updates.len() / 2);
    (1..=ROUNDS).try_for_each(|round| {
        clips.clone().zip(1..).try_for_each(|(clip, number)| {
            show_number(&mut display, NUMBER, number)?;
            let fps_tenths = play(&mut display, clip, pixels)?;
            show_number(&mut display, FPS, (fps_tenths + 5) / 10)?;
            if round == 1 {
                info!(
                    "RESULT clip {number}: {}.{} fps",
                    fps_tenths / 10,
                    fps_tenths % 10
                );
            }
            Delay::new().delay_millis(PAUSE_MS);
            Ok(())
        })?;
        if round == 1 {
            info!("DONE");
        }
        Ok(())
    })?;
    display.stop()
}

/// Returns tenths of updates per second.
fn play(display: &mut Display, clip: &[[u8; 4]], pixels: &mut [Levels]) -> Result<u32> {
    let mut video = SteppedVideo::start(display, CLIP, pixels, HASTY_STEP)?;
    let (clip, cleaning) = clip.split_at(clip.len() - CLEANING_UPDATES * CELLS);
    let updates = clip.chunks_exact(CELLS);
    let (from, count) = (trace::now_us(), updates.len() as u32);
    updates
        .into_iter()
        .try_for_each(|levels| video.play(levels))?;
    let took_ms = trace::now_us().wrapping_sub(from) / 1000;
    Delay::new().delay_millis(QUIET_MS);
    video.pace(DEEP_CLEANING);
    cleaning
        .chunks_exact(CELLS)
        .try_for_each(|levels| video.play(levels))?;
    video.stop()?;
    Ok(count * 10_000 / took_ms)
}

fn show_number(display: &mut Display, digits: Digits, number: u32) -> Result<()> {
    display.paint(digits.area(), |x, y| digits.is_black(number, x, y))?;
    display.show(digits.area(), FULL)?;
    display.settle()
}
