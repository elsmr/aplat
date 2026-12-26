//! What a screen and the server say to each other, version 3.

#![cfg_attr(not(test), no_std)]
#![forbid(unsafe_code)]

mod battery;
mod from_server;
mod key;
mod notice;
mod settings;
mod to_server;
mod touch;

pub use battery::{Battery, Power};
pub use from_server::{FromServer, Invalid, Look, MAX_BITS, MAX_FROM_SERVER, Picture};
pub use key::{Key, Nonce, Proof};
pub use notice::{Notice, Trouble, notice};
pub use settings::{MAX_SETTINGS, Settings};
pub use to_server::{Bytes, MAX_TO_SERVER, ToServer};
pub use touch::{Contact, Hand, MOST_FINGERS, Touches};

pub const VERSION: u8 = 3;
pub const WIDTH: u16 = 1872;
pub const HEIGHT: u16 = 1404;

/// * `failures` - attempts to connect since it last worked
///
/// Returns how many seconds to wait before the next one.
pub fn pause_after(failures: u32) -> u64 {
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
