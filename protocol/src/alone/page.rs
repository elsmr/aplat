//! A page as the server packs it for a screen that goes on without it.
//!
//! It is a list of pieces, each with its size in front (two bytes) and a first byte that says what
//! it is. First the whole page from top to bottom, as areas like those of the network. Then for each
//! part that goes on by itself:
//!
//! - what it is, see `Part`;
//! - its ground, again as areas: how the place looks without what changes there;
//! - its signs, 0 to 9 and the colon, each cut into pieces with 1 for ink.
//!
//! At the end what can be touched, see `touched`. A screen skips a piece that it does not know.

use heapless::{String, Vec};
use it8951::Area;

use super::{
    say::{MOST_LETTERS, Words, is_on},
    time::{Moment, Zone},
};
use crate::{FromServer, HEIGHT, Picture, WIDTH, from_server::unpack};

/// Most bytes of a piece, unpacked, and with what is in front of them.
const MAX_PIECE: usize = 8192 + 15;
const MAX_SIGN: usize = 4096;
/// Most parts of a page that go on.
pub const MOST_PARTS: usize = 6;
const MOST_SIGNS: usize = 8;
const AREA: u8 = 4;
const PART: u8 = 1;
const SIGN: u8 = 2;
const TOUCH: u8 = 3;
const PART_FIELDS: usize = 12;
const SIGN_FIELDS: usize = 7;
const TOUCH_FIELDS: usize = 10;
const COLON: u8 = 10;

/// Where the bytes of a page come from.
pub trait Source {
    fn read(&mut self, at: u32, bytes: &mut [u8]) -> Option<()>;
}

pub type Text = String<MOST_SIGNS>;

/// To unpack pieces.
pub struct Room {
    piece: [u8; MAX_PIECE],
    sign: [u8; MAX_SIGN],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    /// Hours and minutes.
    Clock,
    /// Whole minutes until a moment, rounded up.
    Minutes,
    /// Minutes and seconds until a moment.
    Seconds,
    /// What is only true until a moment.
    Until,
}

/// A place of the page that goes on without the server.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Part {
    kind: Kind,
    moment: Moment,
    is_white: bool,
    /// Of every sign, the width a multiple of 8.
    width: u16,
    height: u16,
    /// The left top corner of every sign on the page. A shorter text uses the last ones.
    signs: Vec<(u16, u16), MOST_SIGNS>,
    /// Where its pieces start.
    pub at: u32,
}

/// What a part shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Face {
    AsDrawn,
    /// Only the ground, because nobody knows better.
    Gone,
    Text(Text),
}

impl Room {
    pub const EMPTY: Self = Self {
        piece: [0; _],
        sign: [0; _],
    };
}

/// Size and first byte of a piece, and where the next one starts.
struct Head {
    size: usize,
    kind: u8,
    next: u32,
}

fn head(source: &mut impl Source, at: u32) -> Option<Head> {
    let mut bytes = [0; 3];
    source.read(at, &mut bytes)?;
    let size = usize::from(u16::from_le_bytes([bytes[0], bytes[1]]));
    (1..=MAX_PIECE).contains(&size).then_some(Head {
        size,
        kind: bytes[2],
        next: at + 2 + size as u32,
    })
}

fn area<'r>(
    source: &mut impl Source,
    at: u32,
    size: usize,
    room: &'r mut [u8],
) -> Option<Picture<'r>> {
    let bytes = room.get_mut(..size)?;
    source.read(at + 2, bytes)?;
    match FromServer::parse(bytes) {
        Ok(FromServer::Area(picture)) => Some(picture),
        _ => None,
    }
}

/// Reads the next strip of the page itself.
///
/// Returns where it is and where the one after it starts, or nothing after the last one.
pub fn strip(
    source: &mut impl Source,
    at: u32,
    room: &mut Room,
    bits: &mut [u8],
) -> Option<(Area, u32)> {
    let Head { size, kind, next } = head(source, at)?;
    if kind != AREA {
        return None;
    }
    let picture = area(source, at, size, &mut room.piece)?;
    picture.unpack(bits).ok()?;
    Some((picture.area, next))
}

/// Finds all parts that go on.
pub fn parts(source: &mut impl Source) -> Vec<Part, MOST_PARTS> {
    let mut parts = Vec::new();
    let mut at = 0;
    while let Some(Head { size, kind, next }) = head(source, at) {
        if kind == PART
            && let Some(part) = Part::read(source, at, size, next)
        {
            let _ = parts.push(part);
        }
        at = next;
    }
    parts
}

/// Finds what a finger is on: where it is, and what to say when it does nothing. Of more the last,
/// which lies on top.
pub fn touched(source: &mut impl Source, x: u16, y: u16) -> Option<(Area, Words)> {
    let mut found = None;
    let mut at = 0;
    while let Some(Head { size, kind, next }) = head(source, at) {
        if kind == TOUCH {
            found = touch(source, at, size)
                .filter(|&(area, _)| is_on(area, x, y))
                .or(found);
        }
        at = next;
    }
    found
}

fn touch(source: &mut impl Source, at: u32, size: usize) -> Option<(Area, Words)> {
    let mut bytes = [0; TOUCH_FIELDS + MOST_LETTERS];
    let bytes = bytes.get_mut(..size)?;
    source.read(at + 2, bytes)?;
    let (&[_, x0, x1, y0, y1, w0, w1, h0, h1, count], letters) = bytes.split_first_chunk()?;
    let area = Area {
        x: u16::from_le_bytes([x0, x1]),
        y: u16::from_le_bytes([y0, y1]),
        width: u16::from_le_bytes([w0, w1]),
        height: u16::from_le_bytes([h0, h1]),
    };
    let is_on_page =
        area.x.checked_add(area.width)? <= WIDTH && area.y.checked_add(area.height)? <= HEIGHT;
    let words = core::str::from_utf8(letters.get(..count.into())?).ok()?;
    is_on_page.then(|| Some((area, words.try_into().ok()?)))?
}

impl Part {
    fn read(source: &mut impl Source, at: u32, size: usize, next: u32) -> Option<Self> {
        let mut bytes = [0; PART_FIELDS + MOST_SIGNS * 4];
        let bytes = bytes.get_mut(..size)?;
        source.read(at + 2, bytes)?;
        let (fields, places) = bytes.split_first_chunk::<PART_FIELDS>()?;
        let &[_, kind, m0, m1, m2, m3, is_white, w0, w1, h0, h1, _] = fields;
        let (width, height) = (u16::from_le_bytes([w0, w1]), u16::from_le_bytes([h0, h1]));
        Some(Self {
            kind: match kind {
                0 => Kind::Clock,
                1 => Kind::Minutes,
                2 => Kind::Seconds,
                3 => Kind::Until,
                _ => return None,
            },
            moment: Moment::from_le_bytes([m0, m1, m2, m3]),
            is_white: is_white == 1,
            width: width.is_multiple_of(8).then_some(width)?,
            height,
            signs: places
                .as_chunks()
                .0
                .iter()
                .map(|&[x0, x1, y0, y1]| {
                    (u16::from_le_bytes([x0, x1]), u16::from_le_bytes([y0, y1]))
                })
                .collect(),
            at: next,
        })
    }

    /// * `now` - nothing if the time is not sure
    pub fn face(&self, now: Option<Moment>, zone: Zone) -> Face {
        let Some(now) = now else { return Face::Gone };
        let left = self.moment.saturating_sub(now);
        let mut text = Text::new();
        let is_short = match self.kind {
            Kind::Until if left > 0 => return Face::AsDrawn,
            Kind::Until => return Face::Gone,
            Kind::Clock => {
                let here = zone.local(now);
                core::fmt::write(
                    &mut text,
                    format_args!("{:02}:{:02}", here.hour, here.minute),
                )
            }
            Kind::Minutes => core::fmt::write(&mut text, format_args!("{}", left.div_ceil(60))),
            Kind::Seconds => {
                core::fmt::write(&mut text, format_args!("{}:{:02}", left / 60, left % 60))
            }
        };
        match is_short {
            Ok(()) if text.len() <= self.signs.len() => Face::Text(text),
            _ => Face::Gone,
        }
    }

    /// Whether it draws something there.
    pub fn is_in(&self, area: Area) -> bool {
        self.signs.iter().any(|&(x, y)| {
            area.overlaps(Area {
                x,
                y,
                width: self.width,
                height: self.height,
            })
        })
    }

    /// Whether it draws this text on the same places as the server drew the last one.
    pub fn is_as_long_as(&self, text: &str) -> bool {
        text.len() == self.signs.len()
    }

    /// Returns after how many seconds it shows something else, if it ever does.
    pub fn changes_in(&self, now: Moment) -> Option<u32> {
        let left = self.moment.saturating_sub(now);
        match self.kind {
            Kind::Clock => Some(60 - now % 60),
            _ if left == 0 => None,
            Kind::Minutes => Some((left - 1) % 60 + 1),
            Kind::Seconds => Some(1),
            Kind::Until => Some(left),
        }
    }

    /// Draws the next piece of its ground with the text on it.
    ///
    /// * `at` - `Part::at` at first, then what the last call returned
    ///
    /// Returns where it is and where to go on, or nothing after the last one.
    pub fn draw(
        &self,
        source: &mut impl Source,
        at: u32,
        text: &str,
        room: &mut Room,
        bits: &mut [u8],
    ) -> Option<(Area, u32)> {
        let (ground, next) = strip(source, at, room, bits)?;
        self.write(source, next, text, ground, room, bits)?;
        Some((ground, next))
    }

    /// Writes the text on a picture of any place, as far as it belongs there.
    ///
    /// * `at` - `Part::at`, or a later piece before the first sign
    pub fn write(
        &self,
        source: &mut impl Source,
        mut at: u32,
        text: &str,
        ground: Area,
        room: &mut Room,
        bits: &mut [u8],
    ) -> Option<()> {
        let first = self.signs.len().checked_sub(text.len())?;
        if text.is_empty() || !self.is_in(ground) {
            return Some(());
        }
        while let Some(Head { size, kind, next }) =
            head(source, at).filter(|head| head.kind != PART)
        {
            let mut fields = [0; SIGN_FIELDS];
            if kind == SIGN && size > SIGN_FIELDS {
                source.read(at + 2, &mut fields)?;
                let [_, which, y0, y1, r0, r1, packing] = fields;
                let (down, rows) = (u16::from_le_bytes([y0, y1]), u16::from_le_bytes([r0, r1]));
                let places = text
                    .bytes()
                    .zip(&self.signs[first..])
                    .filter(|&(letter, _)| {
                        which == if letter == b':' { COLON } else { letter - b'0' }
                    })
                    .map(|(_, &(x, y))| Area {
                        x,
                        y: y + down,
                        width: self.width,
                        height: rows,
                    })
                    .filter(|place| {
                        place.y < ground.y + ground.height && ground.y < place.y + rows
                    });
                let mut is_unpacked = false;
                for place in places {
                    let sign = room
                        .sign
                        .get_mut(..usize::from(self.width / 8) * usize::from(rows))?;
                    if !is_unpacked {
                        let packed = room.piece.get_mut(..size - SIGN_FIELDS)?;
                        source.read(at + 2 + SIGN_FIELDS as u32, packed)?;
                        unpack(packed, packing == 1, sign).ok()?;
                        is_unpacked = true;
                    }
                    lay(bits, ground, sign, place, self.is_white);
                }
            }
            at = next;
        }
        Some(())
    }
}

/// Puts the ink of a sign on a picture; what is outside of it is left out.
fn lay(bits: &mut [u8], ground: Area, sign: &[u8], place: Area, is_white: bool) {
    let (columns, bytes) = (usize::from(ground.width / 8), usize::from(place.width / 8));
    let left = i32::from(place.x) - i32::from(ground.x);
    for (row, ink) in (place.y..).zip(sign.chunks_exact(bytes)) {
        let Some(line) = row
            .checked_sub(ground.y)
            .and_then(|row| {
                bits.get_mut(usize::from(row) * columns..)?
                    .get_mut(..columns)
            })
            .filter(|_| row < ground.y + ground.height)
        else {
            continue;
        };
        for (x, ink) in (left..).step_by(8).zip(ink) {
            let (column, shift) = (x.div_euclid(8), x.rem_euclid(8));
            let both = u16::from(*ink) << (8 - shift);
            for (column, ink) in [(column, (both >> 8) as u8), (column + 1, both as u8)] {
                if let Some(cell) = usize::try_from(column)
                    .ok()
                    .and_then(|column| line.get_mut(column))
                {
                    *cell = if is_white { *cell | ink } else { *cell & !ink };
                }
            }
        }
    }
}
