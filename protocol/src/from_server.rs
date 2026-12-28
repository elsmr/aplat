use it8951::Area;

use crate::{
    HEIGHT, Listen, Nonce, Proof, SEALED_BYTES, Sound, Ticks, VERSION, WIDTH,
    alone::{Moment, Name, PLACES, Turn, Zone},
};

/// Most bytes in one area, before packing.
pub const MAX_BITS: usize = 32768;
const PICTURE_FIELDS: usize = 14;
pub const MAX_FROM_SERVER: usize = 1 + PICTURE_FIELDS + MAX_BITS;

/// Message from the server.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FromServer<'a> {
    Challenge(Nonce),
    Welcome {
        session: u32,
        proof: Proof,
    },
    Area(Picture<'a>),
    /// What makes a photo gray, which waits in the memory next to its dots until a `Show`.
    ///
    /// Two pictures, one after the other. In the first a pixel that stays black or white is 1, in the
    /// second one of the others is 1 if it becomes light.
    Grays(Picture<'a>),
    /// Brings what waits in an area to the panel.
    Show {
        number: u32,
        area: Area,
        look: Look,
    },
    ReadBack(Area),
    /// A firmware that this screen may ask for, see `Release`.
    Offer(&'a [u8; SEALED_BYTES]),
    /// What the screen asked for with `ToServer::Wants`.
    Part {
        at: u32,
        data: &'a [u8],
    },
    /// A page for when the server is away, that this screen may ask for. See `alone`.
    Keep {
        /// 0 for the parts of what is on the glass now, else a page to turn to.
        place: u8,
        name: Name,
        /// 0 to empty the place.
        size: u32,
    },
    /// What the screen asked for with `ToServer::WantsPage`.
    PagePart {
        at: u32,
        data: &'a [u8],
    },
    Time {
        now: Moment,
        /// What is over of that second.
        ms: u16,
        zone: Zone,
    },
    /// The screen draws the digits of the page at place 0 from now on, and the server leaves their
    /// place empty. All zeros when the server draws them again.
    Runs(Name),
    /// What every sure tap sounds like from now on, 0 for nothing. See `click`.
    Click(u8),
    Sound(Sound),
    /// How the page hangs, for what the screen draws by itself.
    Hangs(Turn),
    /// What a gesture did, as ticks of the buzzer. What is too loud or too long is skipped.
    Ticks(Ticks),
    Listen(Listen),
    /// This listening is over.
    Enough(u32),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Look {
    /// Moves only pixels that change.
    Plain,
    /// Goes to black and to white first.
    Flash,
    /// Makes the dots gray with what came in `FromServer::Grays`.
    Gray,
}

/// Pixels for a part of the page, one bit for each and picture.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Picture<'a> {
    pub number: u32,
    /// Always within the page, with x and width in multiples of 16.
    pub area: Area,
    /// Whether the area only goes to the memory of the display chip.
    pub waits: bool,
    pictures: usize,
    is_packed: bool,
    data: &'a [u8],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Invalid {
    /// Too short or too long.
    Message,
    /// From a newer server, which goes on without an answer.
    Unknown(u8),
    /// The oldest version that the server speaks is newer than this one.
    Version(u8),
    Area(Area),
    /// The pixels do not fill the area, or cannot be unpacked.
    Pixels,
}

impl<'a> FromServer<'a> {
    pub fn parse(message: &'a [u8]) -> Result<Self, Invalid> {
        match message {
            [1, oldest, ..] if *oldest > VERSION => Err(Invalid::Version(*oldest)),
            [1, _, nonce @ ..] => nonce
                .try_into()
                .map(Self::Challenge)
                .map_err(|_| Invalid::Message),
            [3, s0, s1, s2, s3, proof @ ..] => Ok(Self::Welcome {
                session: u32::from_le_bytes([*s0, *s1, *s2, *s3]),
                proof: proof.try_into().map_err(|_| Invalid::Message)?,
            }),
            [4, picture @ ..] => Picture::parse(picture, 1).map(Self::Area),
            [25, picture @ ..] => Picture::parse(picture, 2).map(Self::Grays),
            [9, area @ ..] => {
                let area = parse_area(area.try_into().map_err(|_| Invalid::Message)?)?;
                match bits_size(area) {
                    ..=MAX_BITS => Ok(Self::ReadBack(area)),
                    _ => Err(Invalid::Area(area)),
                }
            }
            [11, n0, n1, n2, n3, area @ .., look] => Ok(Self::Show {
                number: u32::from_le_bytes([*n0, *n1, *n2, *n3]),
                area: parse_area(area.try_into().map_err(|_| Invalid::Message)?)?,
                look: match look {
                    2 => Look::Flash,
                    3 => Look::Gray,
                    // 1 once moved the pixels that stay too, which made white grey.
                    _ => Look::Plain,
                },
            }),
            [13, sealed @ ..] => sealed
                .try_into()
                .map(Self::Offer)
                .map_err(|_| Invalid::Message),
            [14, a0, a1, a2, a3, data @ ..] => Ok(Self::Part {
                at: u32::from_le_bytes([*a0, *a1, *a2, *a3]),
                data,
            }),
            [17, place, s0, s1, s2, s3, name @ ..] if usize::from(*place) < PLACES => {
                Ok(Self::Keep {
                    place: *place,
                    size: u32::from_le_bytes([*s0, *s1, *s2, *s3]),
                    name: name.try_into().map_err(|_| Invalid::Message)?,
                })
            }
            [18, a0, a1, a2, a3, data @ ..] => Ok(Self::PagePart {
                at: u32::from_le_bytes([*a0, *a1, *a2, *a3]),
                data,
            }),
            // From a server that only speaks version 5, which rounds to a whole second.
            [19, n0, n1, n2, n3, zone @ ..] => Ok(Self::Time {
                now: u32::from_le_bytes([*n0, *n1, *n2, *n3]),
                ms: 0,
                zone: Zone::from_bytes(zone.try_into().map_err(|_| Invalid::Message)?),
            }),
            [21, name @ ..] => name
                .try_into()
                .map(Self::Runs)
                .map_err(|_| Invalid::Message),
            [22, n0, n1, n2, n3, m0, m1, zone @ ..] => Ok(Self::Time {
                now: u32::from_le_bytes([*n0, *n1, *n2, *n3]),
                ms: u16::from_le_bytes([*m0, *m1]),
                zone: Zone::from_bytes(zone.try_into().map_err(|_| Invalid::Message)?),
            }),
            [23, number] => Ok(Self::Click(*number)),
            [24, number] => Sound::from_number(*number)
                .map(Self::Sound)
                .ok_or(Invalid::Unknown(24)),
            [26, l0, l1, l2, l3, t0, t1, t2, t3, proof @ ..] => Ok(Self::Listen(Listen {
                listening: u32::from_le_bytes([*l0, *l1, *l2, *l3]),
                turn: u32::from_le_bytes([*t0, *t1, *t2, *t3]),
                proof: proof.try_into().map_err(|_| Invalid::Message)?,
            })),
            [27, l0, l1, l2, l3] => Ok(Self::Enough(u32::from_le_bytes([*l0, *l1, *l2, *l3]))),
            [28, ticks @ ..] => Ticks::parse(ticks)
                .map(Self::Ticks)
                .ok_or(Invalid::Unknown(28)),
            [29, quarters] => Ok(Self::Hangs(Turn::new(*quarters))),
            [] | [1 | 3 | 11 | 14 | 17..=19 | 22..=24 | 26 | 27, ..] => Err(Invalid::Message),
            [kind, ..] => Err(Invalid::Unknown(*kind)),
        }
    }
}

impl<'a> Picture<'a> {
    fn parse(fields: &'a [u8], pictures: usize) -> Result<Self, Invalid> {
        let (fields, data) = fields
            .split_first_chunk::<PICTURE_FIELDS>()
            .ok_or(Invalid::Message)?;
        let &[n0, n1, n2, n3, ref area @ .., look, packing] = fields;
        let area = parse_area(area)?;
        if pictures * bits_size(area) > MAX_BITS {
            return Err(Invalid::Area(area));
        }
        Ok(Self {
            number: u32::from_le_bytes([n0, n1, n2, n3]),
            area,
            waits: look == 1,
            pictures,
            is_packed: match packing {
                0 => false,
                1 => true,
                _ => return Err(Invalid::Pixels),
            },
            data,
        })
    }

    /// * `room` - for all pixels of the area, `MAX_BITS` at most
    ///
    /// Returns rows of eight pixels per byte, the left one in the high bit, 1 for white.
    pub fn unpack<'r>(&self, room: &'r mut [u8]) -> Result<&'r [u8], Invalid> {
        let bits = room
            .get_mut(..self.pictures * bits_size(self.area))
            .ok_or(Invalid::Pixels)?;
        unpack(self.data, self.is_packed, bits)
    }
}

/// Fails if the data does not fill all of `bits`.
pub(crate) fn unpack<'r>(
    data: &[u8],
    is_packed: bool,
    bits: &'r mut [u8],
) -> Result<&'r [u8], Invalid> {
    let is_full = if is_packed {
        lz4_flex::block::decompress_into(data, bits).is_ok_and(|unpacked| unpacked == bits.len())
    } else {
        let fits = data.len() == bits.len();
        if fits {
            bits.copy_from_slice(data);
        }
        fits
    };
    is_full.then_some(&*bits).ok_or(Invalid::Pixels)
}

fn parse_area(bytes: &[u8; 8]) -> Result<Area, Invalid> {
    let &[x0, x1, y0, y1, w0, w1, h0, h1] = bytes;
    let area = Area {
        x: u16::from_le_bytes([x0, x1]),
        y: u16::from_le_bytes([y0, y1]),
        width: u16::from_le_bytes([w0, w1]),
        height: u16::from_le_bytes([h0, h1]),
    };
    is_on_page(area).then_some(area).ok_or(Invalid::Area(area))
}

fn is_on_page(area: Area) -> bool {
    let fits = |from: u16, size: u16, page: u16| {
        size > 0 && from.checked_add(size).is_some_and(|end| end <= page)
    };
    fits(area.x, area.width, WIDTH)
        && fits(area.y, area.height, HEIGHT)
        && area.x.is_multiple_of(16)
        && area.width.is_multiple_of(16)
}

fn bits_size(area: Area) -> usize {
    usize::from(area.width / 8) * usize::from(area.height)
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: Area = Area {
        x: 16,
        y: 3,
        width: 32,
        height: 5,
    };

    const AREA_BYTES: [u8; 8] = [16, 0, 3, 0, 32, 0, 5, 0];

    #[test]
    fn grays_are_two_pictures_of_the_same_area() {
        let of_kind = |data: &[u8]| [&[25], &message(AREA, 0, 0, data)[1..]].concat();
        let pixels: Vec<u8> = (0..40).collect();
        let whole = of_kind(&pixels);
        let Ok(FromServer::Grays(picture)) = FromServer::parse(&whole) else {
            panic!("no grays");
        };
        assert_eq!(picture.unpack(&mut [0; MAX_BITS]), Ok(&pixels[..]));
        let half = of_kind(&pixels[..20]);
        let Ok(FromServer::Grays(picture)) = FromServer::parse(&half) else {
            panic!("no grays");
        };
        assert_eq!(picture.unpack(&mut [0; MAX_BITS]), Err(Invalid::Pixels));
        let too_large = Area {
            width: 1024,
            height: 129,
            x: 0,
            y: 0,
        };
        let message = [&[25], &message(too_large, 0, 0, &[])[1..]].concat();
        assert_eq!(FromServer::parse(&message), Err(Invalid::Area(too_large)));
    }

    fn message(area: Area, look: u8, packing: u8, data: &[u8]) -> Vec<u8> {
        let numbers = [area.x, area.y, area.width, area.height].map(u16::to_le_bytes);
        [
            &[4, 9, 0, 0, 0],
            numbers.as_flattened(),
            &[look, packing],
            data,
        ]
        .concat()
    }

    fn unpacked(message: &[u8]) -> Result<Vec<u8>, Invalid> {
        match FromServer::parse(message)? {
            FromServer::Area(picture) => picture.unpack(&mut [0; MAX_BITS]).map(<[u8]>::to_vec),
            _ => Err(Invalid::Message),
        }
    }

    #[test]
    fn reads_a_plain_and_a_packed_area() {
        let pixels: Vec<u8> = (0..20).map(|i| i / 7).collect();
        let packed = lz4_flex::block::compress(&pixels);
        let plain = message(AREA, 0, 0, &pixels);
        let FromServer::Area(picture) = FromServer::parse(&plain).unwrap() else {
            panic!("no area");
        };
        assert_eq!(
            (picture.number, picture.area, picture.waits),
            (9, AREA, false)
        );
        assert_eq!(unpacked(&plain).as_ref(), Ok(&pixels));
        assert_eq!(unpacked(&message(AREA, 1, 1, &packed)), Ok(pixels));
    }

    #[test]
    fn an_area_with_an_unknown_look_does_not_wait() {
        let waits = |look| match FromServer::parse(&message(AREA, look, 0, &[0; 20])) {
            Ok(FromServer::Area(picture)) => picture.waits,
            other => panic!("{other:?}"),
        };
        assert_eq!([0, 1, 2, 255].map(waits), [false, true, false, false]);
    }

    #[test]
    fn the_largest_strip_fits() {
        let strip = Area {
            x: 0,
            y: 1276,
            width: 1872,
            height: 128,
        };
        let longest = message(strip, 1, 0, &[0xFF; 234 * 128]);
        assert!(unpacked(&longest).is_ok());
        assert!(longest.len() <= MAX_FROM_SERVER);
    }

    #[test]
    fn refuses_areas_that_do_not_fit() {
        let wrong = [
            Area { width: 0, ..AREA },
            Area { height: 0, ..AREA },
            Area { x: 8, ..AREA },
            Area { width: 40, ..AREA },
            Area { x: 1856, ..AREA },
            Area { x: 65520, ..AREA },
            Area { y: 1400, ..AREA },
            Area { y: 65535, ..AREA },
            Area {
                x: 0,
                width: 1872,
                height: 141,
                ..AREA
            },
        ];
        wrong.into_iter().for_each(|area| {
            let parsed = FromServer::parse(&message(area, 0, 0, &[0; 20])).map(|_| ());
            assert_eq!(parsed, Err(Invalid::Area(area)));
        });
    }

    #[test]
    fn refuses_pixels_that_do_not_fill_the_area() {
        let packed = lz4_flex::block::compress(&[0; 20]);
        let too_many = lz4_flex::block::compress(&[0; 21]);
        let too_few = lz4_flex::block::compress(&[0; 19]);
        let wrong = [
            message(AREA, 0, 0, &[0; 19]),
            message(AREA, 0, 0, &[0; 21]),
            message(AREA, 0, 1, &too_many),
            message(AREA, 0, 1, &too_few),
            message(AREA, 0, 2, &packed),
        ];
        wrong
            .iter()
            .for_each(|message| assert_eq!(unpacked(message), Err(Invalid::Pixels)));
    }

    #[test]
    fn every_cut_message_is_refused() {
        let whole = [
            [&[1, VERSION][..], &[5; 32]].concat(),
            [&[3][..], &[5; 36]].concat(),
            [&[9][..], &AREA_BYTES].concat(),
            [&[11, 9, 0, 0, 0][..], &AREA_BYTES, &[1]].concat(),
            [&[13][..], &[5; SEALED_BYTES]].concat(),
            message(AREA, 0, 0, &[0; 20]),
            message(AREA, 0, 1, &lz4_flex::block::compress(&[0; 20])),
        ];
        whole.iter().for_each(|message| {
            let is_valid = |message: &[u8]| match FromServer::parse(message) {
                Ok(FromServer::Area(_)) => unpacked(message).is_ok(),
                other => other.is_ok(),
            };
            assert!(is_valid(message));
            (0..message.len()).for_each(|end| assert!(!is_valid(&message[..end]), "{end}"));
        });
    }

    #[test]
    fn shows_and_reads_an_area() {
        let show = |look| [&[11, 9, 0, 0, 0][..], &AREA_BYTES, &[look]].concat();
        let looks = [0, 1, 2, 3, 9].map(|look| match FromServer::parse(&show(look)) {
            Ok(FromServer::Show {
                number: 9,
                area: AREA,
                look,
            }) => look,
            other => panic!("{other:?}"),
        });
        let plain = Look::Plain;
        assert_eq!(looks, [plain, plain, Look::Flash, Look::Gray, plain]);
        assert_eq!(
            FromServer::parse(&[&[9][..], &AREA_BYTES].concat()),
            Ok(FromServer::ReadBack(AREA))
        );
    }

    #[test]
    fn shows_a_whole_page_but_reads_only_a_strip() {
        let page = [0, 0, 0, 0, 0x50, 0x07, 0x7C, 0x05];
        let show = [&[11, 9, 0, 0, 0][..], &page, &[2]].concat();
        assert!(FromServer::parse(&show).is_ok());
        assert!(FromServer::parse(&[&[9][..], &page].concat()).is_err());
    }

    #[test]
    fn a_server_may_be_older_but_not_too_new() {
        let challenge = |oldest| [&[1, oldest][..], &[5; 32]].concat();
        let parsed = |oldest| FromServer::parse(&challenge(oldest)).map(|_| ());
        assert_eq!([3, VERSION].map(parsed), [Ok(()); 2]);
        assert_eq!(parsed(VERSION + 1), Err(Invalid::Version(VERSION + 1)));
    }

    #[test]
    fn a_message_of_a_newer_server_is_unknown_and_not_broken() {
        let parsed = [&[2][..], &[99], &[255, 1, 2]].map(FromServer::parse);
        assert_eq!(parsed, [2, 99, 255].map(|kind| Err(Invalid::Unknown(kind))));
        assert_eq!(FromServer::parse(&[]), Err(Invalid::Message));
    }

    #[test]
    fn reads_a_part_of_a_firmware() {
        assert_eq!(
            FromServer::parse(&[14, 0, 16, 0, 0, 7, 8]),
            Ok(FromServer::Part {
                at: 4096,
                data: &[7, 8]
            })
        );
        assert_eq!(FromServer::parse(&[14, 0, 16, 0]), Err(Invalid::Message));
    }

    #[test]
    fn a_sound_of_a_newer_server_is_skipped() {
        assert_eq!(FromServer::parse(&[23, 4]), Ok(FromServer::Click(4)));
        assert_eq!(
            [[24, 1], [24, 2], [24, 3]]
                .each_ref()
                .map(|message| FromServer::parse(message)),
            [
                Ok(FromServer::Sound(Sound::Bell)),
                Ok(FromServer::Sound(Sound::Timer)),
                Err(Invalid::Unknown(24))
            ]
        );
        assert_eq!(FromServer::parse(&[23]), Err(Invalid::Message));
        assert!(matches!(
            FromServer::parse(&[28, 20, 4, 0, 40]),
            Ok(FromServer::Ticks(_))
        ));
        assert_eq!(
            FromServer::parse(&[28, 100, 4, 0, 40]),
            Err(Invalid::Unknown(28)),
            "too loud, and the connection stays"
        );
    }

    #[test]
    fn reads_what_a_screen_needs_to_go_on_alone() {
        let messages: [&[u8]; 5] = [
            &[17, 3, 0, 1, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8],
            &[18, 0, 16, 0, 0, 7, 8],
            &[22, 1, 0, 0, 0, 0xF4, 1, 60, 0, 2, 0, 0, 0, 120, 0],
            &[21, 1, 2, 3, 4, 5, 6, 7, 8],
            &[19, 1, 0, 0, 0, 60, 0, 2, 0, 0, 0, 120, 0],
        ];
        let name = [1, 2, 3, 4, 5, 6, 7, 8];
        let zone = Zone {
            minutes: 60,
            changes_at: 2,
            minutes_after: 120,
        };
        let read = [
            FromServer::Keep {
                place: 3,
                name,
                size: 256,
            },
            FromServer::PagePart {
                at: 4096,
                data: &[7, 8],
            },
            FromServer::Time {
                now: 1,
                ms: 500,
                zone,
            },
            FromServer::Runs(name),
            FromServer::Time {
                now: 1,
                ms: 0,
                zone,
            },
        ];
        assert_eq!(messages.map(FromServer::parse), read.map(Ok));
        [0, 2, 3, 4].into_iter().for_each(|which| {
            let cut = &messages[which][..messages[which].len() - 1];
            assert_eq!(FromServer::parse(cut), Err(Invalid::Message));
        });
    }

    #[test]
    fn noise_never_panics() {
        let mut noise = (0_u32..).scan(1_u32, |state, _| {
            *state = state.wrapping_mul(0x0019_660D).wrapping_add(0x3C6E_F35F);
            Some((*state >> 24) as u8)
        });
        (0..20_000).for_each(|round| {
            let packed: Vec<u8> = noise.by_ref().take(round % 200).collect();
            let _ = FromServer::parse(&packed);
            let _ = unpacked(&message(AREA, 0, 1, &packed));
        });
    }
}
