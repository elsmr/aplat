#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result, still_alive},
    digits::Digits,
    display::Display,
    panel::PANEL,
    stepped::{HASTY_STEP, RESTING_STEP, SteppedVideo},
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, main, time::Rate};
use it8951::{Area, Progress, Scans, step};
use log::{error, info};
use static_cell::StaticCell;

esp_bootloader_esp_idf::esp_app_desc!();

static VIDEO: &[u8] = include_bytes!("../../assets/video.bin");

const VIDEO_AREA: Area = Area {
    x: 624,
    y: 420,
    width: 640,
    height: 360,
};
const VIDEO_FPS: u32 = 25;
const FRAME_BYTES: usize = 640 * 360 / 8;
static WHITE_FRAME: [u8; FRAME_BYTES] = [0xFF; FRAME_BYTES];
const FULL: Scans = Scans::new(26).unwrap();
const FRAME_MS: u32 = 2000;
const WHITE_MS: u32 = 5000;
const LABEL: Digits = Digits {
    x: 896,
    y: 860,
    count: 1,
    block: 24,
};

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT media");
    match Display::start(board).and_then(show) {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

fn show(mut display: Display) -> Result<()> {
    static PIXELS: StaticCell<[u32; FRAME_BYTES]> = StaticCell::new();
    let pixels = PIXELS.init_with(|| [0; FRAME_BYTES]);

    [RESTING_STEP, HASTY_STEP]
        .into_iter()
        .zip(1..)
        .try_for_each(|(scans, number)| {
            display.clear()?;
            show_number(&mut display, LABEL, number)?;
            if !display.use_table(step(PANEL.steps))? {
                info!("RESULT the chip did not store the table");
                return Ok(());
            }
            play_in_steps(&mut display, pixels, scans)?;
            display.use_stock_table()
        })?;
    display.stop()
}

fn show_number(display: &mut Display, digits: Digits, number: u32) -> Result<()> {
    display.paint(digits.area(), |x, y| digits.is_black(number, x, y))?;
    display.show(digits.area(), FULL)?;
    display.settle()
}

fn play_in_steps(display: &mut Display, pixels: &mut [u32], scans: Scans) -> Result<()> {
    let mut video = SteppedVideo::<Progress<4>>::new(display, VIDEO_AREA, pixels, scans);
    video.start()?;
    play(|frame| video.step(frame).map(|_| ()))?;
    let last = &VIDEO[VIDEO.len() - FRAME_BYTES..];
    [(last, FRAME_MS), (&WHITE_FRAME, WHITE_MS)]
        .into_iter()
        .try_for_each(|(frame, pause)| {
            while video.step(frame)? {}
            video.clean()?;
            (0..pause).for_each(|_| {
                still_alive();
                Delay::new().delay_millis(1);
            });
            Ok(())
        })
}

fn play(mut draw: impl FnMut(&[u8]) -> Result<()>) -> Result<()> {
    let from = trace::now_us();
    let elapsed = || trace::now_us().wrapping_sub(from);
    let position = || (elapsed() / 1000 * VIDEO_FPS / 1000) as usize * FRAME_BYTES;
    let mut shown = 0;
    while let Some(frame) = VIDEO
        .get(position()..)
        .and_then(|rest| rest.get(..FRAME_BYTES))
    {
        draw(frame)?;
        shown += 1;
    }
    let fps_tenths = shown * 10_000 / (elapsed() / 1000);
    info!("RESULT video: {}.{} fps", fps_tenths / 10, fps_tenths % 10);
    Ok(())
}
