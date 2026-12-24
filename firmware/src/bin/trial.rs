//! Tries out going back to an old version, also in an emulator.
#![no_std]
#![no_main]

use e1003::{board::start_log, trial::Trial};
use esp_backtrace as _;
use esp_hal::{clock::CpuClock, flash::Flash, main, timer::timg::TimerGroup};
use log::info;

esp_bootloader_esp_idf::esp_app_desc!();

/// Start of the partition `test`. Its first letter says what a new version does: `p` to panic, `h`
/// to hang, anything else to pass.
const PLAN_OFFSET: u32 = 0x81_0000;

#[main]
fn main() -> ! {
    let mut peripherals = esp_hal::init(esp_hal::Config::default().with_cpu_clock(CpuClock::max()));
    start_log(peripherals.UART0, peripherals.GPIO43);
    info!("BOOT trial");
    esp_rtos::start(TimerGroup::new(peripherals.TIMG0).timer0);
    let mut plan = [0];
    Flash::new(peripherals.FLASH.reborrow(), Default::default())
        .expect("no flash")
        .read(PLAN_OFFSET, &mut plan)
        .expect("flash not readable");
    match (Trial::start(peripherals.FLASH.reborrow()), plan[0] as u8) {
        (None, _) => info!("RESULT not new, stays"),
        (Some(_), b'p') => panic!("on purpose"),
        (Some(_), b'h') => info!("RESULT new, hangs"),
        (Some(trial), _) => {
            let passed = trial.pass(peripherals.FLASH);
            info!("RESULT new, passed: {passed:?}");
        }
    }
    loop {}
}
