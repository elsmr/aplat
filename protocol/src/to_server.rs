use heapless::Vec;
use it8951::Area;

use crate::{Contact, Nonce, Proof, Touch, VERSION};

/// A hello with two texts of 64 bytes.
pub const MAX_TO_SERVER: usize = 200;
pub type Bytes = Vec<u8, MAX_TO_SERVER>;

/// Message from a screen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToServer<'a> {
    Hello {
        /// The last one it got, 0 after a start.
        session: u32,
        id: &'a str,
        firmware: &'a str,
        nonce: Nonce,
        proof: Proof,
    },
    /// The ink of an area stands still.
    Done {
        number: u32,
    },
    Touch(Touch),
    /// Counted from the left.
    Button(u8),
    Status {
        uptime_s: u32,
        free_heap: u32,
        lowest_free_heap: u32,
        wifi_dbm: i8,
    },
    /// Part of the memory of the display chip; the pixels follow in the same message.
    Read(Area),
}

impl ToServer<'_> {
    /// Returns nothing if a text is longer than 64 bytes.
    pub fn to_bytes(self) -> Option<Bytes> {
        match self {
            Self::Hello {
                session,
                id,
                firmware,
                nonce,
                proof,
            } => join(&[
                &[2, VERSION],
                &session.to_le_bytes(),
                &[id.len().try_into().ok()?],
                id.as_bytes(),
                &[firmware.len().try_into().ok()?],
                firmware.as_bytes(),
                &nonce,
                &proof,
            ]),
            Self::Done { number } => join(&[&[5], &number.to_le_bytes()]),
            Self::Touch(touch) => {
                let (phase, Contact { fingers, x, y }) = match touch {
                    Touch::Down(contact) => (0, contact),
                    Touch::Move(contact) => (1, contact),
                    Touch::Up(contact) => (2, contact),
                };
                join(&[&[6, phase, fingers], &x.to_le_bytes(), &y.to_le_bytes()])
            }
            Self::Button(which) => join(&[&[7, which]]),
            Self::Status {
                uptime_s,
                free_heap,
                lowest_free_heap,
                wifi_dbm,
            } => join(&[
                &[8],
                &uptime_s.to_le_bytes(),
                &free_heap.to_le_bytes(),
                &lowest_free_heap.to_le_bytes(),
                &wifi_dbm.to_le_bytes(),
            ]),
            Self::Read(area) => join(&[
                &[10],
                &area.x.to_le_bytes(),
                &area.y.to_le_bytes(),
                &area.width.to_le_bytes(),
                &area.height.to_le_bytes(),
            ]),
        }
    }
}

fn join(parts: &[&[u8]]) -> Option<Bytes> {
    let mut bytes = Bytes::new();
    parts
        .iter()
        .try_for_each(|part| bytes.extend_from_slice(part))
        .ok()?;
    Some(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hello_starts_with_the_version_and_the_texts() {
        let hello = |id: &str| {
            ToServer::Hello {
                session: 7,
                id,
                firmware: "0.1",
                nonce: [7; 32],
                proof: [8; 32],
            }
            .to_bytes()
        };
        let bytes = hello("hall").unwrap();
        assert_eq!(bytes[..15], *b"\x02\x02\x07\0\0\0\x04hall\x030.1");
        assert_eq!(bytes[15..], [[7; 32], [8; 32]].concat());
        assert!(hello(&"x".repeat(64)).is_some());
        assert_eq!(hello(&"x".repeat(300)), None);
    }

    #[test]
    fn short_messages_are_little_endian() {
        let bytes = |message: ToServer| message.to_bytes().unwrap().to_vec();
        assert_eq!(bytes(ToServer::Done { number: 0x0102 }), [5, 2, 1, 0, 0]);
        assert_eq!(
            bytes(ToServer::Touch(Touch::Up(Contact {
                fingers: 2,
                x: 0x0304,
                y: 5
            }))),
            [6, 2, 2, 4, 3, 5, 0]
        );
        assert_eq!(bytes(ToServer::Button(2)), [7, 2]);
        assert_eq!(
            bytes(ToServer::Status {
                uptime_s: 1,
                free_heap: 2,
                lowest_free_heap: 3,
                wifi_dbm: -60,
            }),
            [8, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 196]
        );
    }
}
