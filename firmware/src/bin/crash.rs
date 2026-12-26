#![no_std]
#![no_main]

use e1003::{
    board::{Board, Result},
    digits::Digits,
    display::Display,
};
use esp_backtrace as _;
use esp_hal::{
    Config,
    clock::CpuClock,
    gpio::{Input, InputConfig},
    main, ram,
    rtc_cntl::Rtc,
    time::Rate,
};
use it8951::Scans;
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const NUMBER: Digits = Digits {
    x: 800,
    y: 500,
    count: 1,
    block: 48,
};
const FULL: Scans = Scans::new(26).unwrap();
const NOT_MEMORY: *const u32 = 4 as *const u32;

/// Number of the last test and when it failed, in milliseconds.
#[ram(unstable(rtc_fast, persistent))]
static mut LAST: [u32; 2] = [0; 2];

/// Fails in a different way after each restart.
#[main]
fn main() -> ! {
    let mut peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let is_low = |pin: Input| pin.is_low();
    let config = InputConfig::default();
    let are_off = is_low(Input::new(peripherals.GPIO11.reborrow(), config))
        && is_low(Input::new(peripherals.GPIO21.reborrow(), config));
    let now_ms = now_ms(&Rtc::new(peripherals.RTC_TIMER.reborrow()));
    let board = Board::new(peripherals, Rate::from_mhz(10));
    info!("BOOT crash");
    let [last, failed_ms] = unsafe { (&raw const LAST).read() };
    let test = last + 1;
    if last > 0 {
        let took = now_ms.wrapping_sub(failed_ms);
        info!("RESULT test {last}: restarted after {took} ms, supplies off: {are_off}");
    }
    match Display::start(board).and_then(|display| fail(display, test)) {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    info!("DONE");
    loop {}
}

fn now_ms(rtc: &Rtc) -> u32 {
    rtc.time_since_power_up().as_millis() as u32
}

/// Returns only when no way to fail is left.
fn fail(mut display: Display, test: u32) -> Result<()> {
    display.paint(NUMBER.area(), |x, y| NUMBER.is_black(test, x, y))?;
    display.show(NUMBER.area(), FULL)?;
    display.settle()?;
    let rtc = Rtc::new(unsafe { esp_hal::peripherals::RTC_TIMER::steal() });
    unsafe { (&raw mut LAST).write([test, now_ms(&rtc)]) };
    match test {
        1 => {
            info!("RESULT test 1: panic");
            panic!("on purpose")
        }
        2 => {
            info!("RESULT test 2: exception");
            info!("read {}", unsafe { NOT_MEMORY.read_volatile() });
        }
        3 => {
            info!("RESULT test 3: hang");
            loop {}
        }
        4 => {
            info!("RESULT test 4: endless wait for the screen");
            loop {
                display.settle()?;
            }
        }
        _ => {}
    }
    display.stop()
}
