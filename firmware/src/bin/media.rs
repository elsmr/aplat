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

static VIDEO: &[u8] = include_bytes!("../../assets/video.bin");

const VIDEO_AREA: Area = Area {
    x: 624,
    y: 420,
    width: 640,
    height: 360,
};
const VIDEO_FPS: u32 = 25;
const FRAME_BYTES: usize = 640 * 360 / 8;
const WHITE_FRAME: [u8; FRAME_BYTES] = [0xFF; FRAME_BYTES];
const CUT_SHORT: Scans = Scans::new(14).unwrap();
const FULL: Scans = Scans::new(26).unwrap();
const PAUSE_MS: u32 = 4000;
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
    static PIXELS: StaticCell<[Progress; FRAME_BYTES]> = StaticCell::new();
    let pixels = PIXELS.init_with(|| [Progress::WHITE; FRAME_BYTES]);

    label(&mut display, 1)?;
    play_cut_short(&mut display)?;
    Delay::new().delay_millis(PAUSE_MS);
    display.clear()?;

    label(&mut display, 2)?;
    if !display.use_table(step)? {
        info!("RESULT the chip did not store the table");
        return display.stop();
    }
    play_in_steps(&mut display, pixels)?;
    Delay::new().delay_millis(PAUSE_MS);
    display.use_stock_table()?;
    display.stop()
}

fn label(display: &mut Display, number: u32) -> Result<()> {
    display.paint(LABEL.area(), |x, y| LABEL.is_black(number, x, y))?;
    display.show(LABEL.area(), FULL)?;
    display.settle()
}

fn play_cut_short(display: &mut Display) -> Result<()> {
    let mut video = display.video(VIDEO_AREA)?;
    play("cut short", |frame| {
        video.load(frame)?;
        video.flip(CUT_SHORT)
    })?;
    Delay::new().delay_millis(PAUSE_MS);
    video.load(&WHITE_FRAME)?;
    video.flip(CUT_SHORT)?;
    video.stop()
}

fn play_in_steps(display: &mut Display, pixels: &mut [Progress]) -> Result<()> {
    let mut video = SteppedVideo::start(display, VIDEO_AREA, pixels)?;
    play("in steps", |frame| video.step(frame).map(|_| ()))?;
    if let Some(last) = VIDEO.rchunks_exact(FRAME_BYTES).next() {
        while video.step(last)? {}
    }
    Delay::new().delay_millis(PAUSE_MS);
    video.finish(&WHITE_FRAME)
}

fn play(name: &str, mut draw: impl FnMut(&[u8]) -> Result<()>) -> Result<()> {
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
    info!(
        "RESULT video {name}: {}.{} fps",
        fps_tenths / 10,
        fps_tenths % 10
    );
    Ok(())
}
