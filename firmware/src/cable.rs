//! Takes the commands of a computer that sets this screen up. What is said is in `protocol::cable`.

use core::fmt::Display;

use embassy_sync::{blocking_mutex::raw::CriticalSectionRawMutex, signal::Signal};
use embassy_time::{Duration, Timer};
use esp_hal::{Blocking, flash::Flash, peripherals::FLASH, uart::UartRx};
use log::info;
use protocol::{
    MAX_SETTINGS,
    cable::{Answer, Command, Draft, Lines},
};

use crate::wifi::{self, Wish};

/// The partition `settings`.
pub const SETTINGS_OFFSET: u32 = 0x9000;
const SECTOR: u32 = 4096;
const ERASED: u8 = 0xFF;
/// So that a cable that is only half in does not take all the time.
const AFTER_AN_ERROR: Duration = Duration::from_millis(50);

/// A computer wants to use the radio, which is off in a screen without settings.
pub static WANTS_RADIO: Signal<CriticalSectionRawMutex, ()> = Signal::new();

/// One line of the log, so that nothing else gets in between.
pub fn say(answer: impl Display) {
    info!("{answer}");
}

/// * `kept` - what the settings partition had at the start
pub async fn listen(cable: UartRx<'static, Blocking>, kept: &[u8], has_settings: bool) -> ! {
    let ready = Answer::Ready { has_settings };
    let (mut cable, mut lines, mut draft) =
        (cable.into_async(), Lines::default(), Draft::default());
    say(ready);
    loop {
        let mut room = [0; 64];
        let Ok(count) = cable.read_async(&mut room).await else {
            Timer::after(AFTER_AN_ERROR).await;
            continue;
        };
        for &byte in &room[..count] {
            let answer = match lines.hear(byte) {
                None => continue,
                Some(Err(answer)) => answer,
                Some(Ok(Command::Hello)) => ready,
                Some(Ok(Command::Set { name, value })) => match draft.set(name, value) {
                    Some(()) => Answer::Noted(name),
                    None => Answer::Failed,
                },
                Some(Ok(Command::Networks)) => {
                    ask(Wish::Networks).await;
                    continue;
                }
                Some(Ok(Command::Try)) => match draft.wifi(kept) {
                    Ok(wifi) => {
                        ask(Wish::Try(wifi)).await;
                        continue;
                    }
                    Err(name) => Answer::Wrong(name),
                },
                Some(Ok(Command::Keep)) => match draft.settings(kept) {
                    Ok(settings) => match write(settings.as_bytes()) {
                        Some(()) => Answer::Kept,
                        None => Answer::Failed,
                    },
                    Err(name) => Answer::Wrong(name),
                },
            };
            say(answer);
        }
    }
}

/// Returns when it is answered.
async fn ask(wish: Wish) {
    WANTS_RADIO.signal(());
    wifi::fulfil(wish).await;
}

/// Returns nothing if the flash does not have it afterwards.
fn write(settings: &[u8]) -> Option<()> {
    let mut words = [u32::MAX; MAX_SETTINGS / 4];
    for (word, bytes) in words.iter_mut().zip(settings.chunks(4)) {
        let mut whole = [ERASED; 4];
        whole[..bytes.len()].copy_from_slice(bytes);
        *word = u32::from_le_bytes(whole);
    }
    // Others have it too. All use it only within one call, on the same core.
    let mut flash = Flash::new(unsafe { FLASH::steal() }, Default::default()).ok()?;
    let mut written = [0; MAX_SETTINGS / 4];
    unsafe {
        flash
            .erase(SETTINGS_OFFSET, SETTINGS_OFFSET + SECTOR)
            .ok()?;
        flash.write(SETTINGS_OFFSET, &words).ok()?;
    }
    flash.read(SETTINGS_OFFSET, &mut written).ok()?;
    (written == words).then_some(())
}
