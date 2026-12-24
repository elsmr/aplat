#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    digits::Digits,
    display::{Display, WHOLE},
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, main, time::Rate};
use it8951::{Area, Scans};
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

static PHOTO: &[u8] = include_bytes!("../../assets/photo.bin");
static VIDEO: &[u8] = include_bytes!("../../assets/video.bin");

const VIDEO_AREA: Area = Area {
    x: 624,
    y: 420,
    width: 640,
    height: 360,
};
const VIDEO_FPS: u32 = 25;
const FRAME_BYTES: usize = 640 * 360 / 8;
const SPEEDS: [u16; 4] = [14, 10, 7, 5];
const LABEL: Digits = Digits {
    x: 832,
    y: 860,
    count: 2,
    block: 24,
};
const PHOTO_MS: u32 = 8000;

const fn scans(count: u16) -> Scans {
    Scans::new(count).expect("between 1 and 256")
}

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
    let from = trace::now_us();
    display.picture(WHOLE, PHOTO)?;
    info!(
        "RESULT photo: {} ms",
        trace::now_us().wrapping_sub(from) / 1000
    );
    Delay::new().delay_millis(PHOTO_MS);
    display.clear()?;
    SPEEDS
        .into_iter()
        .try_for_each(|speed| play(&mut display, speed))?;
    display.picture(WHOLE, PHOTO)?;
    display.stop()
}

fn play(display: &mut Display, speed: u16) -> Result<()> {
    display.paint(LABEL.area(), |x, y| LABEL.is_black(speed.into(), x, y))?;
    display.show(LABEL.area(), scans(26))?;

    let mut video = display.video(VIDEO_AREA)?;
    let from = trace::now_us();
    let elapsed = || trace::now_us().wrapping_sub(from);
    let position = || (elapsed() / 1000 * VIDEO_FPS / 1000) as usize * FRAME_BYTES;
    let mut shown = 0;
    while let Some(frame) = VIDEO
        .get(position()..)
        .and_then(|rest| rest.get(..FRAME_BYTES))
    {
        video.load(frame)?;
        video.flip(scans(speed))?;
        shown += 1;
    }
    let fps_tenths = shown * 10_000 / (elapsed() / 1000);
    info!(
        "RESULT video, {speed} scans: {}.{} fps",
        fps_tenths / 10,
        fps_tenths % 10
    );
    video.stop()
}
