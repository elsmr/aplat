//! What a screen and the server say to each other, version 8.
//!
//! So that old and new go together:
//!
//! - The challenge names the oldest version that the server speaks, the hello that of the screen.
//!   Both keep their layout in every version.
//! - Both skip a message of a kind that they do not know. So a message that changes gets a new kind.
//! - Version 3 does not skip but closes the connection. A server never sends it something new.
//! - From version 5 on a screen says after the welcome what is on its glass, because it may have gone
//!   on alone. The server draws nothing before that.
//! - From version 6 on a screen can draw its digits while it is connected too.
//! - From version 7 on it can show photos in grays, and brings them back to dots by itself before
//!   anything else changes there.
//! - From version 8 on it can say that it has a microphone. Only then the server asks to listen.

#![cfg_attr(not(test), no_std)]
#![forbid(unsafe_code)]

mod air;
pub mod alone;
mod battery;
pub mod cable;
pub mod charger;
mod from_server;
mod key;
mod notice;
mod release;
mod search;
mod settings;
mod sound;
mod tap;
mod to_server;
mod touch;
mod voice;

pub use air::Air;
pub use battery::{Battery, Gauge, Holding, Level, Nap, Power, may_start};
pub use from_server::{FromServer, Invalid, Look, MAX_BITS, MAX_FROM_SERVER, Picture};
pub use key::{Key, Nonce, Proof};
pub use notice::{Notice, Tries, Trouble, Troubles};
pub use release::{PART_BYTES, Release, SEALED_BYTES, Verdict};
pub use search::{AT_ONCE, Network, Next, Search, who_has};
pub use settings::{MAX_SETTINGS, Settings};
pub use sound::{Heard, MOST_PARTS, Note, Part, Sound, Ticks, click};
pub use tap::Taps;
pub use to_server::{Bytes, MAX_TO_SERVER, ToServer};
pub use touch::{Contact, Hand, MOST_FINGERS, Touches};
pub use voice::{Ear, Listen, MOST_PIECE, SAMPLES};

pub const VERSION: u8 = 8;
pub const WIDTH: u16 = 1872;
pub const HEIGHT: u16 = 1404;

/// * `failures` - attempts to connect since it last worked
///
/// Returns how many seconds to wait before the next one.
fn pause_after(failures: u32) -> u64 {
    match failures {
        0..=3 => 1 << failures,
        _ => 10,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pauses_grow_to_ten_seconds() {
        let pauses: Vec<u64> = (0..6).map(pause_after).collect();
        assert_eq!(pauses, [1, 2, 4, 8, 10, 10]);
    }
}
