//! Listens to the microphone, to find out how far away it understands someone.
//!
//! The left button records ten seconds with the slow clock of the microphone, the right one with the
//! fast clock, and the light is on meanwhile. Each tenth of a second goes to the USB log: how loud it
//! was, and the sound. `hear.ts` plays that and keeps it nowhere. The green button ends the program.
//!
//! It touches neither the display nor the Wi-Fi. As an update over Wi-Fi it never passes its trial, so
//! the version before is back after the green button, a crash, or five minutes.
#![no_std]
#![no_main]

use core::fmt::{self, Display, Formatter};

use e1003::{
    board::{Board, COMMAND_CLOCK},
    microphone::{Microphone, NoSound, Speed},
    trial::Trial,
    update,
};
use embassy_executor::Spawner;
use embassy_futures::select::{Either3, select3};
use embassy_time::Timer;
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, system::software_reset, timer::timg::TimerGroup};
use log::info;

esp_bootloader_esp_idf::esp_app_desc!();

/// Each is a tenth of a second.
const PIECES: u32 = 100;
/// A voice is so soft that its steps would get lost in mu-law.
const LOUDER: i32 = 32;
/// Silence does not lie at 0. In samples, how slowly that is followed.
const SLOWLY: i32 = 1024;
const SIGNS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/// In samples, so that a line of the log goes out in parts of 64 signs.
const PART: usize = 48;

/// Base64 of samples as mu-law: a byte for each, because the log is too slow for two.
struct Sound<'a>(&'a [i16]);

/// The sign, three bits for how loud, and four for the place in between, all turned around (G.711).
fn to_byte(sample: i16) -> u8 {
    let loud = sample.unsigned_abs().min(32_635) + 132;
    let step = (loud >> 7).ilog2();
    let place = loud >> (step + 3) & 15;
    !(u8::from(sample < 0) << 7 | (step as u8) << 4 | place as u8)
}

impl Display for Sound<'_> {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        self.0.chunks(PART).try_for_each(|part| {
            let mut bytes = [0; PART];
            for (byte, &sample) in bytes.iter_mut().zip(part) {
                *byte = to_byte(sample);
            }
            let mut signs = [b'='; 64];
            for (signs, &[a, b, c]) in signs
                .as_chunks_mut::<4>()
                .0
                .iter_mut()
                .zip(bytes.as_chunks().0)
            {
                let bits = u32::from_be_bytes([0, a, b, c]);
                *signs = [18, 12, 6, 0].map(|shift| SIGNS[(bits >> shift & 63) as usize]);
            }
            let end = part.len().div_ceil(3) * 4;
            let missing = (3 - part.len() % 3) % 3;
            signs[end - missing..end].fill(b'=');
            f.write_str(str::from_utf8(&signs[..end]).map_err(|_| fmt::Error)?)
        })
    }
}

#[esp_hal::main]
async fn main(_spawner: Spawner) -> ! {
    let mut peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let trial = Trial::start(peripherals.FLASH.reborrow());
    let (_board, mut controls, radio) = Board::with_radio(peripherals, COMMAND_CLOCK);
    esp_rtos::start(TimerGroup::new(radio.timers).timer0);
    let mut microphone = radio.microphone;
    info!(
        "BOOT mic, version {}, on trial: {}",
        update::VERSION,
        trial.is_some()
    );
    loop {
        info!("READY");
        let pressed = select3(
            controls.left.wait_for_low(),
            controls.right.wait_for_low(),
            controls.green.wait_for_low(),
        );
        let speed = match pressed.await {
            Either3::First(()) => Speed::Slow,
            Either3::Second(()) => Speed::Fast,
            Either3::Third(()) => break,
        };
        let end = take(&mut microphone, speed).await;
        info!("END {end:?}");
        Timer::after_millis(300).await;
    }
    info!("DONE");
    software_reset()
}

async fn take(microphone: &mut Microphone, speed: Speed) -> Result<(), NoSound> {
    info!("TAKE {speed:?}");
    let mut left = PIECES;
    let mut silence = None;
    microphone
        .record(speed, |samples| {
            let mut lies_at = silence.unwrap_or(i32::from(samples[0]) * SLOWLY);
            let louder = samples.map(|sample| {
                lies_at += i32::from(sample) - lies_at / SLOWLY;
                let sample = (i32::from(sample) - lies_at / SLOWLY) * LOUDER;
                sample.clamp(i16::MIN.into(), i16::MAX.into()) as i16
            });
            silence = Some(lies_at);
            info!("SOUND {}", Sound(&louder));
            left -= 1;
            left > 0
        })
        .await
}
