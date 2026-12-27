//! Plays the six clicks with their number on the glass, for a person to choose one. After that every
//! tap clicks, the left and right button take another number, and the green one plays the bell and
//! the timer.
#![no_std]
#![no_main]

use e1003::{
    board::{Board, COMMAND_CLOCK, Controls, Result, still_alive},
    buzzer::Buzzer,
    digits::Digits,
    display::Display,
    touch::Touch,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, delay::Delay, gpio::Input, main, time::Instant};
use log::{error, info};
use protocol::{Note, Sound, Taps, click};

esp_bootloader_esp_idf::esp_app_desc!();

const NUMBER: Digits = Digits {
    x: 840,
    y: 580,
    count: 1,
    block: 48,
};
const NUMBER_BYTES: usize = 4 * 48 * 5 * 48 / 2;
const FIRST: u8 = 1;
const LAST: u8 = 6;
const TIMES: usize = 3;
const PAUSE_MS: u32 = 700;
const LOOK_EVERY_MS: u32 = 5;

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let (board, controls, radio) = Board::with_radio(peripherals, COMMAND_CLOCK);
    info!("BOOT click");
    let outcome = Display::start(board).and_then(|display| {
        let mut player = Player {
            display,
            buzzer: radio.buzzer,
        };
        player.play_all()?;
        info!("DONE");
        player.follow(controls)
    });
    if let Err(failure) = outcome {
        error!("FAILED {failure:?}");
    }
    info!("DONE");
    loop {}
}

struct Player {
    display: Display,
    buzzer: Buzzer,
}

impl Player {
    fn play_all(&mut self) -> Result<()> {
        (FIRST..=LAST).try_for_each(|number| {
            self.show(number)?;
            info!("RESULT click {number}: {:?}", click(number));
            (0..TIMES).for_each(|_| {
                self.click(number);
                pause(PAUSE_MS);
            });
            Ok(())
        })
    }

    fn follow(&mut self, controls: Controls) -> Result<()> {
        let Controls {
            left,
            right,
            green,
            mut touch,
        } = controls;
        let buttons = [left, right, green];
        let (mut taps, mut number, mut failures) = (Taps::default(), FIRST, 0);
        self.show(number)?;
        loop {
            pause(LOOK_EVERY_MS);
            if is_tap(&mut taps, touch.as_mut(), &mut failures) {
                self.click(number);
                info!("RESULT tap, click {number}, {failures} failures of the touch controller");
            }
            let [is_left, is_right, is_green] = buttons.each_ref().map(Input::is_low);
            let next = match (is_left, is_right) {
                (true, false) => number.saturating_sub(1).max(FIRST),
                (false, true) => (number + 1).min(LAST),
                _ => number,
            };
            if next != number {
                number = next;
                self.show(number)?;
                self.click(number);
            }
            if is_green {
                self.play(Sound::Bell.notes());
                pause(PAUSE_MS);
                self.play(Sound::Timer.notes());
            }
            while buttons.iter().any(Input::is_low) {
                pause(LOOK_EVERY_MS);
            }
        }
    }

    /// Takes the voltage off the panel again, because this program can run for hours.
    fn show(&mut self, number: u8) -> Result<()> {
        let area = NUMBER.area();
        let mut pixels = [0xFF; NUMBER_BYTES];
        pixels.iter_mut().enumerate().for_each(|(index, pair)| {
            let (x, y) = (index % 96 * 2, index / 96);
            *pair = [(x, 0xF0), (x + 1, 0x0F)]
                .into_iter()
                .filter(|&(x, _)| !NUMBER.is_black(number.into(), x as u16, y as u16))
                .fold(0, |pair, (_, white)| pair | white);
        });
        self.display.picture(area, &pixels)?;
        self.display.screen.hold_panel_power(false)
    }

    fn click(&mut self, number: u8) {
        self.play(click(number).unwrap_or_default());
    }

    fn play(&mut self, notes: &[Note]) {
        notes.iter().for_each(|&note| {
            let _playing = self.buzzer.start(note);
            Delay::new().delay_micros(note.lasts_us());
        });
    }
}

fn is_tap(taps: &mut Taps, touch: Option<&mut Touch>, failures: &mut u32) -> bool {
    match touch.map(Touch::poll) {
        Some(Ok(Some(hand))) => taps.hear(hand, Instant::now().duration_since_epoch().as_millis()),
        Some(Err(_)) => {
            *failures += 1;
            false
        }
        _ => false,
    }
}

/// * `ms` - shorter than the patience of the watchdog
fn pause(ms: u32) {
    still_alive();
    Delay::new().delay_millis(ms);
}
