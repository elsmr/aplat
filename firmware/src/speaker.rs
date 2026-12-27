//! What the screen lets hear: a click for a tap, by itself, and what the server asks for.

use core::sync::atomic::{AtomicBool, AtomicU8, Ordering::Relaxed};

use embassy_sync::{blocking_mutex::raw::CriticalSectionRawMutex, signal::Signal};
use embassy_time::Timer;
use protocol::{FromServer, Note, click};

use crate::buzzer::Buzzer;

pub static SPEAKER: Speaker = Speaker::new();

pub struct Speaker {
    next: Signal<CriticalSectionRawMutex, &'static [Note]>,
    is_playing: AtomicBool,
    /// The number of the click, 0 for none.
    click: AtomicU8,
    has_cable: AtomicBool,
}

impl Speaker {
    const fn new() -> Self {
        Self {
            next: Signal::new(),
            is_playing: AtomicBool::new(false),
            click: AtomicU8::new(0),
            has_cable: AtomicBool::new(false),
        }
    }

    pub fn hear(&self, message: FromServer<'_>) {
        match message {
            FromServer::Click(number) => self.click.store(number, Relaxed),
            FromServer::Sound(sound) => self.next.signal(sound.notes()),
            _ => {}
        }
    }

    /// Without a server a tap does nothing, so it makes no sound either.
    pub fn lose_server(&self) {
        self.click.store(0, Relaxed);
    }

    pub fn set_cable(&self, has_cable: bool) {
        self.has_cable.store(has_cable, Relaxed);
    }

    /// Clicks, unless something else plays or waits.
    pub fn tap(&self) {
        let is_busy = self.is_playing.load(Relaxed) || self.next.signaled();
        let click = click(self.click.load(Relaxed)).filter(|_| self.has_cable.load(Relaxed));
        if let Some(click) = click.filter(|_| !is_busy) {
            self.next.signal(click);
        }
    }

    pub async fn play(&self, mut buzzer: Buzzer) -> ! {
        loop {
            let notes = self.next.wait().await;
            self.is_playing.store(true, Relaxed);
            for &note in notes {
                let _playing = buzzer.start(note);
                Timer::after_micros(note.lasts_us().into()).await;
            }
            self.is_playing.store(false, Relaxed);
        }
    }
}
