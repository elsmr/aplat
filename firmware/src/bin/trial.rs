//! Tries out new versions and going back, also in an emulator.
//!
//! Without a trial it takes the signed file in the partition `test`, as `screen` does over Wi-Fi.
//! On trial it does what `APLAT_PLAN` said when it was built: `crash`, `pass`, or else hang.
#![no_std]
#![no_main]

use e1003::{
    board::start_log,
    trial::Trial,
    update::{self, Updates},
};
use esp_backtrace as _;
use esp_hal::{
    clock::CpuClock, flash::Flash, main, peripherals::FLASH, system::software_reset,
    timer::timg::TimerGroup,
};
use log::info;
use protocol::{PART_BYTES, SEALED_BYTES, ToServer};

esp_bootloader_esp_idf::esp_app_desc!();

/// The partition `test`.
const SIGNED_AT: u32 = 0x81_0000;
const PLAN: Option<&str> = option_env!("APLAT_PLAN");

#[main]
fn main() -> ! {
    let mut peripherals = esp_hal::init(esp_hal::Config::default().with_cpu_clock(CpuClock::max()));
    let _ = start_log(peripherals.UART0, peripherals.GPIO43, peripherals.GPIO44);
    info!("BOOT trial, version {}", update::VERSION);
    esp_rtos::start(TimerGroup::new(peripherals.TIMG0).timer0);
    let trial = Trial::start(peripherals.FLASH.reborrow());
    let is_new = trial.is_some();
    let mut updates = Updates::new(trial, peripherals.FLASH);
    match (is_new, PLAN) {
        (false, _) => {
            let last = take_all(&mut updates);
            info!("RESULT not new, {last:?}");
            if updates.is_ready() {
                forget_signed();
                software_reset();
            }
        }
        (true, Some("crash")) => panic!("on purpose"),
        (true, Some("pass")) => {
            updates.has_drawn();
            info!("RESULT new, {:?}", updates.pass());
        }
        (true, _) => info!("RESULT new, hangs"),
    }
    loop {}
}

/// Returns the last answer of this version.
fn take_all(updates: &mut Updates) -> ToServer<'static> {
    let mut answer = updates.offer(&read(SIGNED_AT));
    let size = u32::from_le_bytes(read(SIGNED_AT + 64));
    while let ToServer::Wants(at) = answer
        && at < size
    {
        let part = read::<{ PART_BYTES as usize }>(SIGNED_AT + SEALED_BYTES as u32 + at);
        let count = PART_BYTES.min(size - at) as usize;
        answer = updates.take(at, &part[..count]).expect("it asked for this");
    }
    answer
}

/// * `N` - a multiple of 4
fn read<const N: usize>(at: u32) -> [u8; N] {
    let mut bytes = [0; N];
    bytes
        .as_chunks_mut()
        .0
        .iter_mut()
        .zip((at..).step_by(4))
        .for_each(|(bytes, at)| {
            let mut word = [0];
            flash().read(at, &mut word).expect("flash not readable");
            *bytes = u32::to_le_bytes(word[0]);
        });
    bytes
}

/// Otherwise the version before would take it again after going back.
fn forget_signed() {
    unsafe { flash().erase(SIGNED_AT, SIGNED_AT + PART_BYTES) }.expect("flash not writable");
}

fn flash() -> Flash<'static, esp_hal::Blocking> {
    Flash::new(unsafe { FLASH::steal() }, Default::default()).expect("no flash")
}
