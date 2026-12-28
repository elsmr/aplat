//! What the screen lets hear: a click for a tap, by itself, and what the server asks for.

use core::sync::atomic::{AtomicBool, AtomicU8, AtomicU32, Ordering::Relaxed};

use embassy_sync::{blocking_mutex::raw::CriticalSectionRawMutex, signal::Signal};
use embassy_time::{Instant, Timer};
use protocol::{FromServer, Note, Pushes, click};

use crate::buzzer::Buzzer;

pub static SPEAKER: Speaker = Speaker::new();
/// What the server says this soon after a click is about the same finger.
const SAME_HAND_MS: u32 = 200;

#[derive(Clone, Copy)]
enum Playing {
    Notes(&'static [Note]),
    Pushes(Pushes),
}

pub struct Speaker {
    next: Signal<CriticalSectionRawMutex, Playing>,
    is_playing: AtomicBool,
    /// The number of the click, 0 for none.
    click: AtomicU8,
    has_cable: AtomicBool,
    /// The server said already what the hand on the glass did.
    is_answered: AtomicBool,
    /// In milliseconds since the start.
    clicked_at: AtomicU32,
}

impl Speaker {
    const fn new() -> Self {
        Self {
            next: Signal::new(),
            is_playing: AtomicBool::new(false),
            click: AtomicU8::new(0),
            has_cable: AtomicBool::new(false),
            is_answered: AtomicBool::new(false),
            clicked_at: AtomicU32::new(0),
        }
    }

    pub fn hear(&self, message: FromServer<'_>) {
        match message {
            FromServer::Click(number) => self.click.store(number, Relaxed),
            FromServer::Sound(sound) => self.next.signal(Playing::Notes(sound.notes())),
            FromServer::Pushes(pushes) => self.answer(pushes),
            _ => {}
        }
    }

    /// Plays what a gesture did, unless something else plays or this finger has clicked already.
    fn answer(&self, pushes: Pushes) {
        let since_click = now_ms().wrapping_sub(self.clicked_at.load(Relaxed));
        if self.has_cable.load(Relaxed) && !self.is_busy() && since_click >= SAME_HAND_MS {
            self.is_answered.store(true, Relaxed);
            self.next.signal(Playing::Pushes(pushes));
        }
    }

    /// Notes that a finger is on the glass after there was none.
    pub fn land(&self) {
        self.is_answered.store(false, Relaxed);
    }

    fn is_busy(&self) -> bool {
        self.is_playing.load(Relaxed) || self.next.signaled()
    }

    /// Without a server a tap does nothing, so it makes no sound either.
    pub fn lose_server(&self) {
        self.click.store(0, Relaxed);
    }

    pub fn set_cable(&self, has_cable: bool) {
        self.has_cable.store(has_cable, Relaxed);
    }

    /// Clicks, unless something else plays or waits, or this hand was heard already.
    pub fn tap(&self) {
        let is_silent = self.is_busy() || self.is_answered.load(Relaxed);
        let click = click(self.click.load(Relaxed)).filter(|_| self.has_cable.load(Relaxed));
        if let Some(click) = click.filter(|_| !is_silent) {
            self.clicked_at.store(now_ms(), Relaxed);
            self.next.signal(Playing::Notes(click));
        }
    }

    pub async fn play(&self, mut buzzer: Buzzer) -> ! {
        loop {
            let next = self.next.wait().await;
            self.is_playing.store(true, Relaxed);
            match next {
                Playing::Notes(notes) => {
                    for &note in notes {
                        let _playing = buzzer.start(note);
                        Timer::after_micros(note.lasts_us().into()).await;
                    }
                }
                Playing::Pushes(pushes) => {
                    let _playing = buzzer.push(&pushes);
                    Timer::after_micros(pushes.lasts_us().into()).await;
                }
            }
            self.is_playing.store(false, Relaxed);
        }
    }
}

fn now_ms() -> u32 {
    Instant::now().as_millis() as u32
}
