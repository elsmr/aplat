//! What the screen lets hear: a click for a tap, by itself, and what the server asks for.

use core::{
    cell::Cell,
    sync::atomic::{AtomicBool, AtomicU8, Ordering::Relaxed},
};

use embassy_sync::{
    blocking_mutex::{Mutex, raw::CriticalSectionRawMutex},
    signal::Signal,
};
use embassy_time::{Instant, Timer};
use protocol::{FromServer, Heard, Note, Ticks, click};

use crate::buzzer::Buzzer;

pub static SPEAKER: Speaker = Speaker::new();

#[derive(Clone, Copy)]
enum Playing {
    Notes(&'static [Note]),
    Ticks(Ticks),
}

pub struct Speaker {
    next: Signal<CriticalSectionRawMutex, Playing>,
    is_playing: AtomicBool,
    /// The number of the click, 0 for none.
    click: AtomicU8,
    has_cable: AtomicBool,
    heard: Mutex<CriticalSectionRawMutex, Cell<Option<Heard>>>,
}

impl Speaker {
    const fn new() -> Self {
        Self {
            next: Signal::new(),
            is_playing: AtomicBool::new(false),
            click: AtomicU8::new(0),
            has_cable: AtomicBool::new(false),
            heard: Mutex::new(Cell::new(None)),
        }
    }

    pub fn hear(&self, message: FromServer<'_>) {
        match message {
            FromServer::Click(number) => self.click.store(number, Relaxed),
            FromServer::Sound(sound) => self.next.signal(Playing::Notes(sound.notes())),
            FromServer::Ticks(ticks) => self.answer(ticks),
            _ => {}
        }
    }

    /// Plays what a gesture did, unless something else plays or this finger has clicked already.
    fn answer(&self, ticks: Ticks) {
        let may_play = self.has_cable.load(Relaxed) && !self.is_busy();
        if may_play && self.of_hand(|heard| heard.answer(now_ms())) {
            self.next.signal(Playing::Ticks(ticks));
        }
    }

    /// Notes that a finger is on the glass after there was none.
    pub fn land(&self) {
        self.of_hand(Heard::land);
    }

    fn of_hand<T>(&self, act: impl FnOnce(&mut Heard) -> T) -> T {
        self.heard.lock(|cell| {
            let mut heard = cell.take().unwrap_or_default();
            let result = act(&mut heard);
            cell.set(Some(heard));
            result
        })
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
        let is_silent = self.is_busy();
        let click = click(self.click.load(Relaxed)).filter(|_| self.has_cable.load(Relaxed));
        if let Some(click) = click.filter(|_| !is_silent)
            && self.of_hand(|heard| heard.click(now_ms()))
        {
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
                Playing::Ticks(ticks) => {
                    let _playing = buzzer.tick(&ticks);
                    Timer::after_micros(ticks.lasts_us().into()).await;
                }
            }
            self.is_playing.store(false, Relaxed);
        }
    }
}

fn now_ms() -> u64 {
    Instant::now().as_millis()
}
