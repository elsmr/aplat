use it8951::Area;

use crate::{HEIGHT, Nonce, Proof, VERSION, WIDTH};

/// Most bytes in one area, before packing.
pub const MAX_BITS: usize = 32768;
const PICTURE_FIELDS: usize = 14;
pub const MAX_FROM_SERVER: usize = 1 + PICTURE_FIELDS + MAX_BITS;

/// Message from the server.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FromServer<'a> {
    Challenge(Nonce),
    Welcome(Proof),
    Area(Picture<'a>),
}

/// Black and white pixels for a part of the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Picture<'a> {
    pub number: u32,
    /// Always within the page, with x and width in multiples of 16.
    pub area: Area,
    /// Whether the area flashes first, against traces.
    pub is_clean: bool,
    is_packed: bool,
    data: &'a [u8],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Invalid {
    /// Too short, too long or of an unknown kind.
    Message,
    Version(u8),
    Area(Area),
    /// The pixels do not fill the area, or cannot be unpacked.
    Pixels,
}

impl<'a> FromServer<'a> {
    pub fn parse(message: &'a [u8]) -> Result<Self, Invalid> {
        match message {
            [1, VERSION, nonce @ ..] => nonce
                .try_into()
                .map(Self::Challenge)
                .map_err(|_| Invalid::Message),
            [1, version, ..] => Err(Invalid::Version(*version)),
            [3, proof @ ..] => proof
                .try_into()
                .map(Self::Welcome)
                .map_err(|_| Invalid::Message),
            [4, picture @ ..] => Picture::parse(picture).map(Self::Area),
            _ => Err(Invalid::Message),
        }
    }
}

impl<'a> Picture<'a> {
    fn parse(fields: &'a [u8]) -> Result<Self, Invalid> {
        let (fields, data) = fields
            .split_first_chunk::<PICTURE_FIELDS>()
            .ok_or(Invalid::Message)?;
        let &[
            n0,
            n1,
            n2,
            n3,
            x0,
            x1,
            y0,
            y1,
            w0,
            w1,
            h0,
            h1,
            look,
            packing,
        ] = fields;
        let area = Area {
            x: u16::from_le_bytes([x0, x1]),
            y: u16::from_le_bytes([y0, y1]),
            width: u16::from_le_bytes([w0, w1]),
            height: u16::from_le_bytes([h0, h1]),
        };
        if !is_on_page(area) || bits_size(area) > MAX_BITS {
            return Err(Invalid::Area(area));
        }
        Ok(Self {
            number: u32::from_le_bytes([n0, n1, n2, n3]),
            area,
            is_clean: look == 1,
            is_packed: match packing {
                0 => false,
                1 => true,
                _ => return Err(Invalid::Pixels),
            },
            data,
        })
    }

    /// * `room` - for at least `MAX_BITS`
    ///
    /// Returns rows of eight pixels per byte, the left one in the high bit, 1 for white.
    pub fn unpack<'r>(&self, room: &'r mut [u8]) -> Result<&'r [u8], Invalid> {
        let bits = room
            .get_mut(..bits_size(self.area))
            .ok_or(Invalid::Pixels)?;
        let is_full = if self.is_packed {
            lz4_flex::block::decompress_into(self.data, bits)
                .is_ok_and(|unpacked| unpacked == bits.len())
        } else {
            let fits = self.data.len() == bits.len();
            if fits {
                bits.copy_from_slice(self.data);
            }
            fits
        };
        is_full.then_some(&*bits).ok_or(Invalid::Pixels)
    }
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
            (picture.number, picture.area, picture.is_clean),
            (9, AREA, false)
        );
        assert_eq!(unpacked(&plain).as_ref(), Ok(&pixels));
        assert_eq!(unpacked(&message(AREA, 1, 1, &packed)), Ok(pixels));
    }

    #[test]
    fn an_unknown_look_is_plain() {
        let is_clean = |look| match FromServer::parse(&message(AREA, look, 0, &[0; 20])) {
            Ok(FromServer::Area(picture)) => picture.is_clean,
            other => panic!("{other:?}"),
        };
        assert_eq!([0, 1, 2, 255].map(is_clean), [false, true, false, false]);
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
            [&[3][..], &[5; 32]].concat(),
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
    fn another_version_is_named() {
        let message = [&[1, 2][..], &[0; 40]].concat();
        assert_eq!(FromServer::parse(&message), Err(Invalid::Version(2)));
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
