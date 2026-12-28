use heapless::Vec;
use it8951::Area;

use crate::{
    Air, Battery, Contact, Hand, Nonce, Proof, VERSION, Verdict,
    alone::{Glass, Moment},
    charger::Kept,
};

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
    /// The first message after the welcome.
    Glass(&'a Glass),
    /// So many bytes of the page that the server offered. No more after the last one, and
    /// `u32::MAX` if it could not be stored.
    WantsPage {
        at: u32,
        count: u16,
    },
    /// The name of the network that it is in.
    Wifi(&'a str),
    /// What time the clock chip makes it.
    Clock {
        now: Moment,
        /// What is over of that second.
        ms: u16,
        /// Seconds since it was set, missing if that was before the start.
        set_s: Option<u32>,
        centi_celsius: Option<i16>,
    },
    Air(Air),
    /// What the charger was told about the battery: after each time that USB came, and when it did
    /// not have that any more.
    Charger(Kept),
    /// There is a microphone. The sound itself comes from `Ear::seal`.
    HasMicrophone,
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
            Self::Glass(glass) => {
                let (base, name) = glass.base.to_bytes();
                let mut bytes = join(&[
                    &[17, glass.can_store.into(), base],
                    &name,
                    &[glass.drawn.len() as u8],
                ])?;
                glass
                    .drawn
                    .iter()
                    .flat_map(|area| [area.x, area.y, area.width, area.height])
                    .try_for_each(|number| bytes.extend_from_slice(&number.to_le_bytes()))
                    .ok()?;
                Some(bytes)
            }
            Self::WantsPage { at, count } => {
                join(&[&[18], &at.to_le_bytes(), &count.to_le_bytes()])
            }
            Self::HasMicrophone => join(&[&[22]]),
            Self::Wifi(name) => join(&[&[21], name.as_bytes()]),
            Self::Clock {
                now,
                ms,
                set_s,
                centi_celsius,
            } => join(&[
                &[19],
                &now.to_le_bytes(),
                &ms.to_le_bytes(),
                &set_s.unwrap_or(u32::MAX).to_le_bytes(),
                &centi_celsius.unwrap_or(i16::MIN).to_le_bytes(),
            ]),
            Self::Charger(kept) => join(&[&[24], &kept.to_bytes()]),
            Self::Air(Air {
                centi_celsius,
                centi_percent,
            }) => join(&[
                &[20],
                &centi_celsius.to_le_bytes(),
                &centi_percent.to_le_bytes(),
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
    use crate::{
        Power,
        alone::Base,
        charger::{Limit, Outcome},
    };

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
        assert_eq!(bytes[..15], *b"\x02\x08\x07\0\0\0\x04hall\x030.1");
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
        assert_eq!(bytes(ToServer::Wifi("Home")), *b"\x15Home");
        let clock = |set_s, centi_celsius| {
            bytes(ToServer::Clock {
                now: 1,
                ms: 500,
                set_s,
                centi_celsius,
            })
        };
        assert_eq!(
            clock(Some(3600), Some(-150)),
            [19, 1, 0, 0, 0, 244, 1, 16, 14, 0, 0, 106, 255]
        );
        assert_eq!(clock(None, None)[7..], [255, 255, 255, 255, 0, 128]);
        let air = Air {
            centi_celsius: -150,
            centi_percent: 4550,
        };
        assert_eq!(bytes(ToServer::Air(air)), [20, 106, 255, 198, 17]);
        let kept = Kept {
            limit: Limit::HALF,
            outcome: Outcome::Written,
            found: [1, 2, 3, 4, 5, 6],
            now: [7, 8, 9, 10, 11, 12],
        };
        assert_eq!(
            bytes(ToServer::Charger(kept)),
            [24, 1, 16, 15, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
        );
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
    fn tells_what_is_on_the_glass() {
        let area = Area {
            x: 16,
            y: 3,
            width: 32,
            height: 5,
        };
        let bytes = |base, drawn: &[Area]| {
            let glass = Glass {
                can_store: true,
                base,
                drawn: drawn.iter().copied().collect(),
            };
            ToServer::Glass(&glass).to_bytes().unwrap().to_vec()
        };
        assert_eq!(
            bytes(Base::Same, &[]),
            [17, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
        );
        assert_eq!(
            bytes(Base::Page([1, 2, 3, 4, 5, 6, 7, 8]), &[area]),
            [
                17, 1, 2, 1, 2, 3, 4, 5, 6, 7, 8, 1, 16, 0, 3, 0, 32, 0, 5, 0
            ]
        );
        assert!(bytes(Base::White, &[area; 7]).len() < MAX_TO_SERVER);
        let wants = ToServer::WantsPage { at: 4048, count: 9 };
        assert_eq!(wants.to_bytes().unwrap()[..], [18, 208, 15, 0, 0, 9, 0]);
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
