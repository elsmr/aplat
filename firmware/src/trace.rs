use core::cell::RefCell;

use critical_section::Mutex;
use esp_hal::time::Instant;
use it8951::{Command, Observer};
use log::info;

use crate::board::still_alive;

/// The radio needs the memory more.
const CAPACITY: usize = if cfg!(feature = "screen") { 1 } else { 2048 };
const WORTH_NOTING_US: u32 = 100;

#[derive(Clone, Copy)]
enum Event {
    Sent(Command),
    Waited(Command, u32),
    Mark(&'static str, u32),
}

struct Ring {
    events: [(u32, Event); CAPACITY],
    written: usize,
}

static RING: Mutex<RefCell<Ring>> = Mutex::new(RefCell::new(Ring {
    events: [(0, Event::Mark("", 0)); CAPACITY],
    written: 0,
}));

pub struct Recorder;

impl Observer for Recorder {
    fn now_us(&self) -> u32 {
        now_us()
    }

    fn sent(&self, command: Command) {
        if command != Command::ReadRegister {
            still_alive();
        }
        if !matches!(command, Command::ReadRegister | Command::WriteRegister) {
            record(Event::Sent(command));
        }
    }

    fn waited(&self, after: Command, microseconds: u32) {
        if microseconds >= WORTH_NOTING_US {
            record(Event::Waited(after, microseconds));
        }
    }
}

/// Returns microseconds since boot.
pub fn now_us() -> u32 {
    Instant::now().duration_since_epoch().as_micros() as u32
}

pub fn mark(name: &'static str, value: u32) {
    record(Event::Mark(name, value));
}

pub fn clear() {
    critical_section::with(|cs| RING.borrow_ref_mut(cs).written = 0);
}

pub fn print() {
    let written = critical_section::with(|cs| RING.borrow_ref(cs).written);
    let oldest = written.saturating_sub(CAPACITY);
    let read = |i: usize| critical_section::with(|cs| RING.borrow_ref(cs).events[i % CAPACITY]);
    info!("TRACE {written} events, {oldest} lost");
    (oldest..written).for_each(|i| {
        let (at, event) = read(i);
        let since = |from: usize| at.wrapping_sub(read(from).0);
        let (total, step) = (since(oldest), since(i.saturating_sub(1).max(oldest)));
        match event {
            Event::Sent(command) => info!("TRACE {total:>9} +{step:<7} {command:?}"),
            Event::Waited(after, us) => {
                info!("TRACE {total:>9} +{step:<7}   busy {us} us after {after:?}")
            }
            Event::Mark(name, value) => info!("TRACE {total:>9} +{step:<7} {name} = {value:#x}"),
        }
    });
}

fn record(event: Event) {
    let at = now_us();
    critical_section::with(|cs| {
        let mut ring = RING.borrow_ref_mut(cs);
        let slot = ring.written % CAPACITY;
        ring.events[slot] = (at, event);
        ring.written += 1;
    });
}
