use heapless::Vec;
use it8951::Area;

use crate::{Battery, Contact, Hand, Nonce, Proof, VERSION, Verdict};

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
    Touch(Hand),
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
    Battery(Battery),
    /// The part of the offered firmware that starts here. Its size means that all of it is there,
    /// whole, and starts now.
    Wants(u32),
    Update(Verdict),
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
            Self::Touch(hand) => {
                let mut bytes = join(&[&[6, hand.count() as u8]])?;
                hand.contacts()
                    .try_for_each(|&Contact { id, x, y, size }| {
                        let ([x_low, x_high], [y_low, y_high]) = (x.to_le_bytes(), y.to_le_bytes());
                        bytes.extend_from_slice(&[id, x_low, x_high, y_low, y_high, size])
                    })
                    .ok()?;
                Some(bytes)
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
            Self::Battery(Battery { power, millivolts }) => {
                join(&[&[12, power as u8], &millivolts.to_le_bytes()])
            }
            Self::Wants(at) => join(&[&[15], &at.to_le_bytes()]),
            Self::Update(verdict) => join(&[&[16, verdict as u8]]),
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
    use crate::Power;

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
        assert_eq!(bytes[..15], *b"\x02\x04\x07\0\0\0\x04hall\x030.1");
        assert_eq!(bytes[15..], [[7; 32], [8; 32]].concat());
        assert!(hello(&"x".repeat(64)).is_some());
        assert_eq!(hello(&"x".repeat(300)), None);
    }

    #[test]
    fn short_messages_are_little_endian() {
        let bytes = |message: ToServer| message.to_bytes().unwrap().to_vec();
        assert_eq!(bytes(ToServer::Done { number: 0x0102 }), [5, 2, 1, 0, 0]);
        assert_eq!(bytes(ToServer::Button(2)), [7, 2]);
        let battery = |power, millivolts| bytes(ToServer::Battery(Battery { power, millivolts }));
        assert_eq!(battery(Power::Charging, 4012), [12, 3, 172, 15]);
        assert_eq!(battery(Power::NoBattery, 0), [12, 0, 0, 0]);
        assert_eq!(bytes(ToServer::Wants(4096)), [15, 0, 16, 0, 0]);
        assert_eq!(bytes(ToServer::Update(Verdict::NotWritten)), [16, 7]);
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

    #[test]
    fn a_touch_lists_every_finger() {
        let finger = |id, x| Contact {
            id,
            x,
            y: 0x0506,
            size: 40,
        };
        let bytes = |hand| ToServer::Touch(hand).to_bytes().unwrap().to_vec();
        assert_eq!(bytes(Hand::NONE), [6, 0]);
        assert_eq!(
            bytes(Hand::new([finger(3, 0x0102), finger(1, 0x0304)])),
            [6, 2, 3, 2, 1, 6, 5, 40, 1, 4, 3, 6, 5, 40]
        );
        assert_eq!(bytes(Hand::new((0..9).map(|id| finger(id, 0)))).len(), 32);
    }
}
