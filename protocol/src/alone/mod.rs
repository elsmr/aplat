//! What a screen shows while its server is away.
//!
//! While they are connected the server draws all but the digits of clocks and countdowns, and gives
//! the screen some pages to keep. Without a connection the screen goes on by itself: the buttons
//! turn the kept pages, and a small text says since when nothing is new. After that it tells the
//! server what is on the glass, see `Glass`.
//!
//! The digits belong to the screen from `FromServer::Runs` on. Their place is empty in all that the
//! server sends then, and the screen writes them on it, see `Alone::write_digits`.

mod letters;
mod page;
mod shelf;
mod time;

use core::fmt::Write;

use heapless::{String, Vec};
use it8951::Area;

pub use page::Room;
use page::{Face, MOST_PARTS, Part, Source, parts, strip};
use shelf::Step;
pub use shelf::{Flash, Name, PLACES, Record, SECTOR, Shelf};
pub use time::{Moment, Ticking, Zone, from_chip, to_chip};

use crate::{FromServer, HEIGHT, Level, Look, ToServer, WIDTH};

/// Every part that goes on, and the text of the screen itself.
const MOST_DRAWN: usize = MOST_PARTS + 1;
/// Where the text of the screen itself is, over any page. Also in `server/src/alone/line.ts`.
const LINE: Area = Area {
    x: 608,
    y: 32,
    width: 656,
    height: letters::HEIGHT,
};
const WHOLE: Area = Area {
    x: 0,
    y: 0,
    width: WIDTH,
    height: HEIGHT,
};
/// A short dropout is not worth a word.
const UNNOTICED_S: u64 = 60;
const NOTE_S: u64 = 5;
const NOTE: &str = "Needs the server";
const EMPTY: &str = "Battery empty";
const LOW: &str = ", battery low";
const LONGEST_REST_S: u32 = 60;

type Line = String<40>;

#[derive(Clone, Copy, Debug)]
pub struct Now {
    /// Seconds since the start.
    pub up: u64,
    /// Nothing if it is not sure.
    pub moment: Option<Moment>,
    pub battery: Level,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    /// Load the pixels and show them.
    Change,
    /// Only load the pixels.
    Wait,
    Show(Look),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Order {
    pub action: Action,
    pub area: Area,
}

/// What the server has to know before it draws again.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Glass {
    pub can_store: bool,
    pub base: Base,
    /// What the screen drew on it by itself.
    pub drawn: Vec<Area, MOST_DRAWN>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Base {
    /// What the server drew last.
    Same,
    /// Nothing yet.
    White,
    /// A page that was kept.
    Page(Name),
}

impl Base {
    pub(crate) fn to_bytes(self) -> (u8, Name) {
        match self {
            Self::Same => (0, [0; 8]),
            Self::White => (1, [0; 8]),
            Self::Page(name) => (2, name),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Shown {
    White,
    Server,
    Page(Record),
}

/// What is under way. Each call of `next` goes one step on.
#[derive(Clone, Copy)]
enum Doing {
    Nothing,
    Page {
        at: u32,
    },
    /// * `is_new` - whether it waits until all of the new page is there
    Part {
        index: usize,
        at: u32,
        is_new: bool,
    },
    Line {
        is_new: bool,
    },
    Showing,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Drawer {
    Screen,
    Server,
    /// The server draws all but the digits.
    Both,
}

struct Going {
    part: Part,
    /// What is on the glass.
    face: Face,
}

struct Reader<'a, F>(&'a mut Shelf<F>, Record);

impl<F: Flash> Source for Reader<'_, F> {
    fn read(&mut self, at: u32, bytes: &mut [u8]) -> Option<()> {
        self.0.read(self.1, at, bytes)
    }
}

pub struct Alone<F> {
    /// Missing if this screen cannot store.
    shelf: Option<Shelf<F>>,
    room: Room,
    zone: Option<Zone>,
    /// Whether this server understands `Glass`.
    is_told: bool,
    drawer: Drawer,
    shown: Shown,
    /// The parts of what is on the glass that go on, and the page that they are from.
    going: Vec<Going, MOST_PARTS>,
    from: Option<Record>,
    line: Option<Line>,
    drawn: Vec<Area, MOST_DRAWN>,
    turn_to: Option<usize>,
    must_clean: bool,
    doing: Doing,
    lost_at: u64,
    lost: Option<Moment>,
    note_until: u64,
    /// When the server last said that a page is still right.
    checked: [Option<Moment>; PLACES],
}

impl<F: Flash> Alone<F> {
    /// Begins with the first page that was kept.
    pub fn new(shelf: Option<Shelf<F>>) -> Self {
        let zone = shelf
            .as_ref()
            .and_then(Shelf::last)
            .map(|record| record.zone);
        let mut alone = Self {
            shelf,
            room: Room::EMPTY,
            zone,
            is_told: false,
            drawer: Drawer::Screen,
            shown: Shown::White,
            going: Vec::new(),
            from: None,
            line: None,
            drawn: Vec::new(),
            turn_to: None,
            must_clean: false,
            doing: Doing::Nothing,
            lost_at: 0,
            lost: None,
            note_until: 0,
            checked: [None; PLACES],
        };
        alone.turn_to = alone.pages().first().copied();
        alone
    }

    /// Returns the time of the clock chip if it can be right: not from before the last page came.
    pub fn sure(&self, moment: Option<Moment>) -> Option<Moment> {
        let last = self.shelf.as_ref()?.last()?;
        moment.filter(|&moment| moment >= last.made)
    }

    /// Returns the number of the session to ask for. One that would leave our own drawing on the
    /// glass is not asked for.
    pub fn session(&self, last: u32) -> u32 {
        let is_ours = !self.drawn.is_empty() || matches!(self.shown, Shown::Page(_));
        if is_ours && !self.is_told { 0 } else { last }
    }

    pub fn glass(&self) -> Glass {
        Glass {
            can_store: self.shelf.is_some(),
            base: match self.shown {
                Shown::White => Base::White,
                Shown::Server => Base::Same,
                Shown::Page(record) => Base::Page(record.name),
            },
            drawn: self.drawn.clone(),
        }
    }

    /// Notes that the server is there. Returns what it has to know.
    pub fn meet(&mut self) -> Glass {
        self.drawer = Drawer::Server;
        self.glass()
    }

    /// Notes that the server draws something.
    pub fn server_draws(&mut self) {
        if self.drawer != Drawer::Both {
            self.going.clear();
        }
        if self.shown != Shown::Server || !self.drawn.is_empty() {
            self.shown = Shown::Server;
            self.going.clear();
            self.drawn.clear();
            self.line = None;
        }
    }

    /// Takes a message about going on alone. Returns the answer, if it needs one.
    pub fn hear(&mut self, message: FromServer<'_>, now: Now) -> Option<ToServer<'static>> {
        self.is_told = true;
        let shelf = self.shelf.as_mut()?;
        let (step, size) = match message {
            FromServer::Keep { place, name, size } => {
                let (made, zone) = (now.moment?, self.zone?);
                let step = shelf.begin(place, name, size, made, zone);
                if step == Step::Stored {
                    self.checked[usize::from(place)] = now.moment;
                }
                (step, size)
            }
            FromServer::PagePart { at, data } => {
                let step = shelf.take(at, data)?;
                (step, at + data.len() as u32)
            }
            FromServer::Time { zone, .. } => {
                self.zone = Some(zone);
                return None;
            }
            FromServer::Runs(name) => {
                let from = shelf.find(0).filter(|record| record.name == name);
                self.drawer = Drawer::Server;
                self.server_draws();
                self.drawer = match from {
                    Some(_) => Drawer::Both,
                    None => Drawer::Server,
                };
                self.follow(from);
                return None;
            }
            _ => return None,
        };
        Some(match step {
            Step::Wants { at, count } => ToServer::WantsPage { at, count },
            Step::Stored => ToServer::WantsPage { at: size, count: 0 },
            Step::Failed => ToServer::WantsPage {
                at: u32::MAX,
                count: 0,
            },
        })
    }

    /// Notes that the connection is gone.
    pub fn lose(&mut self, now: Now) {
        (self.lost_at, self.lost) = (now.up, now.moment);
        self.drawer = Drawer::Screen;
        match self.shown {
            Shown::White => self.turn_to = self.pages().first().copied(),
            Shown::Server => {}
            Shown::Page(record) => {
                let place = usize::from(record.place);
                if self.shelf.as_ref().and_then(|shelf| shelf.find(place)) != Some(record) {
                    let pages = self.pages();
                    self.turn_to = pages
                        .iter()
                        .find(|&&page| page >= place)
                        .or(pages.first())
                        .copied();
                    self.follow(None);
                }
            }
        }
    }

    /// Notes a finger, whose touch only the server understands.
    pub fn touch(&mut self, now: Now) {
        if self.shown != Shown::White {
            self.note_until = now.up + NOTE_S;
        }
    }

    /// * `button` - counted from the left
    pub fn press(&mut self, button: u8, now: Now) {
        if self.shown == Shown::White {
            return;
        }
        if button == 2 {
            self.must_clean = true;
            return;
        }
        let pages = self.pages();
        let current = self.turn_to.or(match self.shown {
            Shown::Page(record) => Some(record.place.into()),
            _ => pages.first().copied(),
        });
        let others = pages.iter().copied().filter(|&page| Some(page) != current);
        let next = match button {
            0 => others.max_by_key(|&page| (Some(page) < current, page)),
            _ => others.min_by_key(|&page| (Some(page) < current, page)),
        };
        match next {
            Some(page) => (self.turn_to, self.note_until) = (Some(page), 0),
            None => self.touch(now),
        }
    }

    /// Writes our digits on what the server sends, which leaves their place empty.
    pub fn write_digits(&mut self, area: Area, bits: &mut [u8]) {
        let (Drawer::Both, Some(shelf), Some(from)) = (self.drawer, &mut self.shelf, self.from)
        else {
            return;
        };
        for Going { part, face } in &self.going {
            if let Face::Text(text) = face {
                let source = &mut Reader(shelf, from);
                part.write(source, part.at, text, area, &mut self.room, bits);
            }
        }
    }

    /// Returns what to do next with the display, or nothing if all is as it should be.
    ///
    /// * `bits` - gets the pixels for it, eight per byte, 1 for white
    pub fn next(&mut self, now: Now, bits: &mut [u8]) -> Option<Order> {
        loop {
            match self.doing {
                Doing::Nothing => self.doing = self.decide(now)?,
                Doing::Page { at } => {
                    let (shelf, record) = (self.shelf.as_mut()?, self.from?);
                    let strip = strip(&mut Reader(shelf, record), at, &mut self.room, bits);
                    let Some((area, at)) = strip else {
                        self.doing = self.part(0, now);
                        continue;
                    };
                    self.doing = Doing::Page { at };
                    return Some(Order {
                        action: Action::Wait,
                        area,
                    });
                }
                Doing::Part { index, at, is_new } => {
                    let Some((area, at)) = self.draw_part(index, at, bits) else {
                        self.doing = match is_new {
                            true => self.part(index + 1, now),
                            false => Doing::Nothing,
                        };
                        continue;
                    };
                    self.doing = Doing::Part { index, at, is_new };
                    self.remember(area);
                    return Some(Order {
                        action: if is_new { Action::Wait } else { Action::Change },
                        area,
                    });
                }
                Doing::Line { is_new } => {
                    self.doing = if is_new {
                        Doing::Showing
                    } else {
                        Doing::Nothing
                    };
                    self.line = self.line_now(now);
                    let Some(line) = &self.line else { continue };
                    letters::draw(line, LINE.width, bits);
                    self.remember(LINE);
                    return Some(Order {
                        action: if is_new { Action::Wait } else { Action::Change },
                        area: LINE,
                    });
                }
                Doing::Showing => {
                    self.doing = Doing::Nothing;
                    let must_clean = core::mem::take(&mut self.must_clean);
                    let look = if must_clean {
                        Look::Flash
                    } else {
                        Look::Refresh
                    };
                    return Some(Order {
                        action: Action::Show(look),
                        area: WHOLE,
                    });
                }
            }
        }
    }

    /// Returns after how many seconds `next` has something to do, if nobody does something.
    pub fn rest(&self, now: Now) -> u32 {
        let until = |end: u64| end.checked_sub(now.up).filter(|&left| left > 0);
        let moments = [until(self.note_until), until(self.lost_at + UNNOTICED_S)];
        let parts = self
            .going
            .iter()
            .filter_map(|going| going.part.changes_in(now.moment?));
        moments
            .into_iter()
            .flatten()
            .filter(|_| self.drawer == Drawer::Screen)
            .map(|left| left as u32)
            .chain(parts)
            .fold(LONGEST_REST_S, u32::min)
    }

    /// Returns the places of all pages to turn to.
    fn pages(&self) -> Vec<usize, PLACES> {
        let is_kept = |place| {
            self.shelf
                .as_ref()
                .is_some_and(|shelf| shelf.find(place).is_some())
        };
        (1..PLACES).filter(|&place| is_kept(place)).collect()
    }

    /// Takes over the parts of a page that go on, as if they were on the glass.
    fn follow(&mut self, from: Option<Record>) {
        self.from = from;
        self.going = match (&mut self.shelf, from) {
            (Some(shelf), Some(record)) => parts(&mut Reader(shelf, record))
                .into_iter()
                .map(|part| Going {
                    part,
                    face: Face::AsDrawn,
                })
                .collect(),
            _ => Vec::new(),
        };
    }

    fn decide(&mut self, now: Now) -> Option<Doing> {
        match self.drawer {
            Drawer::Screen => {}
            Drawer::Server => return None,
            Drawer::Both => return self.changed(now),
        }
        let page = self
            .turn_to
            .take()
            .and_then(|page| self.shelf.as_ref()?.find(page));
        if let Some(record) = page {
            self.shown = Shown::Page(record);
            self.drawn.clear();
            self.follow(page);
            return Some(Doing::Page { at: 0 });
        }
        if self.must_clean {
            return Some(Doing::Showing);
        }
        self.changed(now).or_else(|| {
            let line = self.line_now(now);
            (line.is_some() && line != self.line).then_some(Doing::Line { is_new: false })
        })
    }

    /// Finds a part that shows something else now. With a server only digits that stay in their
    /// place: it sees the rest, and draws that itself.
    fn changed(&mut self, now: Now) -> Option<Doing> {
        let zone = self.zone.unwrap_or_default();
        let is_alone = self.drawer == Drawer::Screen;
        let is_ours = |part: &Part, face: &Face| match face {
            Face::Text(text) => is_alone || part.is_as_long_as(text),
            Face::AsDrawn | Face::Gone => is_alone,
        };
        self.going
            .iter_mut()
            .enumerate()
            .find_map(|(index, going)| {
                let face = going.part.face(now.moment, zone);
                (face != going.face && is_ours(&going.part, &face)).then(|| {
                    going.face = face;
                    Doing::Part {
                        index,
                        at: going.part.at,
                        is_new: false,
                    }
                })
            })
    }

    /// Returns how to go on with a new page from this part of it on.
    fn part(&mut self, index: usize, now: Now) -> Doing {
        let zone = self.zone.unwrap_or_default();
        let next = self
            .going
            .iter_mut()
            .enumerate()
            .skip(index)
            .find_map(|(index, going)| {
                going.face = going.part.face(now.moment, zone);
                (going.face != Face::AsDrawn).then_some(Doing::Part {
                    index,
                    at: going.part.at,
                    is_new: true,
                })
            });
        next.unwrap_or(Doing::Line { is_new: true })
    }

    fn draw_part(&mut self, index: usize, at: u32, bits: &mut [u8]) -> Option<(Area, u32)> {
        let Going { part, face } = self.going.get(index)?;
        let text = match face {
            Face::Text(text) => text.as_str(),
            Face::AsDrawn | Face::Gone => "",
        };
        let mut reader = Reader(self.shelf.as_mut()?, self.from?);
        part.draw(&mut reader, at, text, &mut self.room, bits)
    }

    fn line_now(&self, now: Now) -> Option<Line> {
        let mut line = Line::new();
        if now.battery == Level::Empty {
            line.push_str(EMPTY).ok()?;
            return Some(line);
        }
        if now.up < self.note_until {
            line.push_str(NOTE).ok()?;
            return Some(line);
        }
        let is_worth_it = self.line.is_some() || now.up >= self.lost_at + UNNOTICED_S;
        let since = match self.shown {
            Shown::White => return None,
            Shown::Server if !is_worth_it => return None,
            Shown::Server => self.lost,
            Shown::Page(record) => self.checked[usize::from(record.place)].max(Some(record.made)),
        };
        let written = match (since, self.zone) {
            (Some(since), Some(zone)) => {
                let at = zone.local(since);
                let is_today = now.moment.is_some_and(|now| zone.local(now).day == at.day);
                let (hour, minute) = (at.hour, at.minute);
                match is_today {
                    true => write!(line, "Since {hour:02}:{minute:02}"),
                    false => write!(line, "Since {} {} {hour:02}:{minute:02}", at.date, at.month),
                }
            }
            _ => line.write_str("No connection"),
        };
        written.ok()?;
        if now.battery == Level::Low {
            line.push_str(LOW).ok()?;
        }
        Some(line)
    }

    /// Adds an area to those that the server does not know. One right below another makes that longer.
    fn remember(&mut self, area: Area) {
        if self.drawer == Drawer::Both {
            return;
        }
        let end = area.y + area.height;
        let known = self.drawn.iter_mut().find(|known| {
            known.x == area.x
                && known.width == area.width
                && known.y <= area.y
                && area.y <= known.y + known.height
        });
        match known {
            Some(known) => known.height = known.height.max(end - known.y),
            None => {
                let _ = self.drawn.push(area);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{format, string::ToString, vec, vec::Vec};

    use super::{
        shelf::tests::{Chip, name_of, store},
        *,
    };

    /// 2026-12-27 13:45:26 in UTC, 14:45 here.
    const NOW: Moment = 1_798_379_126;
    const ZONE: Zone = Zone {
        minutes: 60,
        changes_at: 1_806_195_600,
        minutes_after: 120,
    };
    const ROW: usize = WIDTH as usize / 8;
    const CLOCK: Area = Area {
        x: 80,
        y: 100,
        width: 96,
        height: 48,
    };

    type Pixels = Vec<u8>;

    /// The memory of the display chip and what one sees.
    struct Panel {
        memory: Pixels,
        glass: Pixels,
        orders: Vec<Order>,
    }

    impl Panel {
        fn new() -> Self {
            let white = vec![0xFF; ROW * usize::from(HEIGHT)];
            Self {
                memory: white.clone(),
                glass: white,
                orders: Vec::new(),
            }
        }

        fn settle<F: Flash>(&mut self, alone: &mut Alone<F>, now: Now) -> &mut Self {
            let mut bits = vec![0; crate::MAX_BITS];
            self.orders.clear();
            while let Some(order) = alone.next(now, &mut bits) {
                let Order { action, area } = order;
                if !matches!(action, Action::Show(_)) {
                    paste(&mut self.memory, area, &bits);
                }
                if action != Action::Wait {
                    paste(&mut self.glass, area, &cut(&self.memory, area));
                }
                self.orders.push(order);
                assert!(self.orders.len() < 200);
            }
            self
        }

        fn looks(&self) -> Vec<Action> {
            let is_seen = |action: &Action| *action != Action::Wait;
            self.orders
                .iter()
                .map(|order| order.action)
                .filter(is_seen)
                .collect()
        }

        fn line(&self) -> std::string::String {
            let shown = cut(&self.glass, LINE);
            let is_drawn = |line: &str| {
                let mut bits = vec![0; shown.len()];
                letters::draw(line, LINE.width, &mut bits);
                bits == shown
            };
            let times = (0..24 * 60).map(|at| format!("{:02}:{:02}", at / 60, at % 60));
            times
                .flat_map(|at| [format!("Since {at}"), format!("Since 27 Dec {at}")])
                .chain([NOTE.to_string(), "No connection".to_string()])
                .find(|line| is_drawn(line))
                .unwrap_or_default()
        }

        /// Reads the signs of `page` back: each is as many black columns as it says, and one more.
        fn clock(&self) -> std::string::String {
            let row = cut(
                &self.glass,
                Area {
                    height: 1,
                    y: 110,
                    ..CLOCK
                },
            );
            let black = |cell: &u8| cell.count_zeros() as usize;
            row[1..11]
                .chunks(2)
                .map(|cells| cells.iter().map(black).sum::<usize>() - 1)
                .map(|sign| char::from(b"0123456789:"[sign]))
                .collect()
        }
    }

    fn rows(area: Area) -> impl Iterator<Item = core::ops::Range<usize>> {
        (area.y..area.y + area.height).map(move |y| {
            let start = usize::from(y) * ROW + usize::from(area.x / 8);
            start..start + usize::from(area.width / 8)
        })
    }

    fn cut(pixels: &[u8], area: Area) -> Pixels {
        rows(area).flat_map(|row| pixels[row].to_vec()).collect()
    }

    fn paste(pixels: &mut [u8], area: Area, bits: &[u8]) {
        rows(area)
            .zip(bits.chunks(usize::from(area.width / 8)))
            .for_each(|(row, bits)| pixels[row].copy_from_slice(bits));
    }

    fn piece(bytes: &[&[u8]]) -> Vec<u8> {
        let bytes = bytes.concat();
        [&(bytes.len() as u16).to_le_bytes()[..], &bytes].concat()
    }

    fn area(area: Area, fill: u8) -> Vec<u8> {
        let numbers = [area.x, area.y, area.width, area.height].map(u16::to_le_bytes);
        let bits = vec![fill; usize::from(area.width / 8) * usize::from(area.height)];
        let packed = lz4_flex::block::compress(&bits);
        piece(&[&[4, 0, 0, 0, 0], numbers.as_flattened(), &[1, 1], &packed])
    }

    /// A part with five signs, 16 apart. Sign n is n + 1 black columns.
    fn part(kind: u8, moment: Moment) -> Vec<u8> {
        let (top, bottom) = (
            Area {
                height: 24,
                ..CLOCK
            },
            Area {
                y: 124,
                height: 24,
                ..CLOCK
            },
        );
        let places: Vec<u8> = (0..5)
            .flat_map(|place| [88 + place * 16, 104].map(u16::to_le_bytes))
            .flatten()
            .collect();
        let head = piece(&[
            &[1, kind],
            &moment.to_le_bytes(),
            &[0, 16, 0, 40, 0, 5],
            &places,
        ]);
        let signs = (0..11).flat_map(|sign| {
            let ink = (0xFFFF_u16 << (15 - sign)).to_be_bytes();
            piece(&[&[2, sign, 0, 0, 40, 0, 0], &ink.repeat(40)])
        });
        [head, area(top, 0xFF), area(bottom, 0xFF), signs.collect()].concat()
    }

    fn page(fill: u8, parts: &[Vec<u8>]) -> Vec<u8> {
        let strips = (0..HEIGHT / 32 + 1).map(|strip| Area {
            y: strip * 32,
            height: 32.min(HEIGHT - strip * 32),
            ..WHOLE
        });
        let strips: Vec<u8> = strips.flat_map(|strip| area(strip, fill)).collect();
        [strips, parts.concat()].concat()
    }

    fn at(up: u64) -> Now {
        Now {
            up,
            moment: Some(NOW + up as u32),
            battery: Level::Fine,
        }
    }

    fn time(alone: &mut Alone<Chip>) {
        assert_eq!(
            alone.hear(
                FromServer::Time {
                    now: NOW,
                    ms: 0,
                    zone: ZONE
                },
                at(0)
            ),
            None
        );
    }

    /// Gives a page like the server does.
    fn keep(alone: &mut Alone<Chip>, place: u8, page: &[u8], now: Now) -> u32 {
        let name = name_of(page);
        let size = page.len() as u32;
        let mut answer = alone.hear(FromServer::Keep { place, name, size }, now);
        let mut parts = 0;
        while let Some(ToServer::WantsPage {
            at,
            count: count @ 1..,
        }) = answer
        {
            let data = &page[at as usize..][..count.into()];
            answer = alone.hear(FromServer::PagePart { at, data }, now);
            parts += 1;
        }
        assert_eq!(answer, Some(ToServer::WantsPage { at: size, count: 0 }));
        parts
    }

    fn kept(pages: &[Vec<u8>]) -> (Chip, Alone<Chip>) {
        let chip = Chip::new(200);
        let mut alone = Alone::new(Some(Shelf::open(chip.clone())));
        time(&mut alone);
        for (place, page) in (1..).zip(pages) {
            assert!(keep(&mut alone, place, page, at(0)) > 0);
        }
        (chip, alone)
    }

    #[test]
    fn after_a_power_cut_the_first_page_comes_back_with_the_right_time() {
        let (chip, _) = kept(&[page(0xF0, &[part(0, 0)]), page(0, &[])]);
        let mut alone = Alone::new(Some(Shelf::open(chip)));
        let later = at(3600);
        assert_eq!(alone.sure(later.moment), later.moment);
        assert_eq!(alone.sure(Some(NOW - 1)), None);
        let mut panel = Panel::new();
        panel.settle(&mut alone, later);
        assert_eq!(panel.looks(), [Action::Show(Look::Refresh)], "all at once");
        assert_eq!(panel.glass[..ROW], [0xF0; ROW]);
        assert_eq!(
            (panel.clock(), panel.line()),
            ("15:45".into(), "Since 14:45".into())
        );
        assert_eq!(alone.rest(later), 34);
        assert!(panel.settle(&mut alone, at(3633)).orders.is_empty());
        panel.settle(&mut alone, at(3634));
        assert_eq!(panel.clock(), "15:46");
        assert_eq!(panel.looks(), [Action::Change; 2], "only the clock");
        assert_eq!(alone.glass().drawn, [CLOCK, LINE]);
    }

    #[test]
    fn without_a_sure_time_there_is_no_clock() {
        let (chip, _) = kept(&[page(0xF0, &[part(0, 0)])]);
        let mut alone = Alone::new(Some(Shelf::open(chip)));
        let mut panel = Panel::new();
        let unsure = Now {
            up: 9,
            moment: None,
            battery: Level::Fine,
        };
        panel.settle(&mut alone, unsure);
        assert!(cut(&panel.glass, CLOCK).iter().all(|&cell| cell == 0xFF));
        assert_eq!(panel.line(), "Since 27 Dec 14:45");
        assert_eq!(alone.rest(unsure), 51);
    }

    /// Puts something from the server on the panel, which has white where the digits are.
    fn receive(panel: &mut Panel, alone: &mut Alone<Chip>, area: Area) {
        let mut bits = vec![0xFF; usize::from(area.width / 8) * usize::from(area.height)];
        alone.server_draws();
        alone.write_digits(area, &mut bits);
        paste(&mut panel.memory, area, &bits);
        paste(&mut panel.glass, area, &bits);
    }

    #[test]
    fn with_a_server_the_screen_draws_only_the_digits() {
        let (_, mut alone) = kept(&[page(0xF0, &[])]);
        let parts = [part(0, 0), part(3, NOW + 40)].concat();
        keep(&mut alone, 0, &parts, at(0));
        let mut panel = Panel::new();
        alone.meet();
        assert!(panel.settle(&mut alone, at(100)).orders.is_empty());

        alone.hear(FromServer::Runs(name_of(&parts)), at(0));
        assert_eq!(panel.settle(&mut alone, at(0)).clock(), "14:45");
        assert_eq!(alone.rest(at(0)), 34);
        panel.settle(&mut alone, at(100));
        assert_eq!((panel.clock(), panel.line()), ("14:47".into(), "".into()));
        assert_eq!(panel.looks(), [Action::Change; 2]);
        assert_eq!(alone.glass().drawn, [], "the server knows");

        receive(&mut panel, &mut alone, CLOCK);
        assert_eq!(panel.clock(), "14:47");
        let half = Area {
            x: 96,
            width: 32,
            ..CLOCK
        };
        receive(&mut panel, &mut alone, half);
        assert_eq!(panel.clock(), "14:47", "also when it is cut");

        alone.hear(FromServer::Runs([0; 8]), at(100));
        assert!(panel.settle(&mut alone, at(200)).orders.is_empty());
        receive(&mut panel, &mut alone, CLOCK);
        assert!(cut(&panel.glass, CLOCK).iter().all(|&cell| cell == 0xFF));
    }

    #[test]
    fn without_the_server_its_clock_goes_on() {
        let (_, mut alone) = kept(&[page(0xF0, &[])]);
        let clock = part(0, 0);
        keep(&mut alone, 0, &clock, at(0));
        alone.server_draws();
        let mut panel = Panel::new();
        alone.lose(at(0));
        assert!(
            panel.settle(&mut alone, at(34)).orders.is_empty(),
            "this clock is not on the glass"
        );

        alone.meet();
        alone.hear(FromServer::Runs(name_of(&clock)), at(0));
        panel.settle(&mut alone, at(0));
        alone.lose(at(0));
        assert!(panel.settle(&mut alone, at(33)).orders.is_empty());
        assert_eq!(panel.settle(&mut alone, at(34)).clock(), "14:46");
        assert_eq!(panel.line(), "");
        assert_eq!(alone.glass().drawn, [CLOCK]);
        assert_eq!(panel.settle(&mut alone, at(60)).line(), "Since 14:45");
        assert_eq!(alone.meet().base, Base::Same);
        assert!(panel.settle(&mut alone, at(200)).orders.is_empty());
        alone.server_draws();
        assert_eq!(alone.glass().drawn, []);
    }

    #[test]
    fn the_server_draws_a_countdown_that_gets_shorter() {
        let countdown = part(2, NOW + 601);
        let (_, mut alone) = kept(&[]);
        keep(&mut alone, 0, &countdown, at(0));
        alone.meet();
        alone.hear(FromServer::Runs(name_of(&countdown)), at(0));
        let mut panel = Panel::new();
        assert_eq!(panel.settle(&mut alone, at(0)).clock(), "10:01");
        assert_eq!(panel.settle(&mut alone, at(1)).clock(), "10:00");
        assert!(panel.settle(&mut alone, at(2)).orders.is_empty());
        assert_eq!(alone.rest(at(2)), 1);
    }

    #[test]
    fn a_countdown_ends_and_what_is_over_goes_away() {
        let parts = [part(2, NOW + 61), part(1, NOW + 61)];
        let faces = |which: usize| {
            let (_, mut alone) = kept(&[page(0xFF, &parts[which..=which])]);
            alone.lose(at(0));
            Panel::new().settle(&mut alone, at(0));
            let going = &alone.going[0].part;
            [0, 1, 2, 61, 99].map(|up| match going.face(at(up).moment, ZONE) {
                Face::Text(text) => (text.to_string(), going.changes_in(NOW + up as u32)),
                other => panic!("{other:?}"),
            })
        };
        let text = |text: &str, next| (text.to_string(), next);
        assert_eq!(
            faces(0),
            [
                text("1:01", Some(1)),
                text("1:00", Some(1)),
                text("0:59", Some(1)),
                text("0:00", None),
                text("0:00", None)
            ]
        );
        assert_eq!(
            faces(1),
            [
                text("2", Some(1)),
                text("1", Some(60)),
                text("1", Some(59)),
                text("0", None),
                text("0", None)
            ]
        );
        let (_, mut alone) = kept(&[page(0, &[part(3, NOW + 61)])]);
        let mut panel = Panel::new();
        alone.lose(at(0));
        panel.settle(&mut alone, at(0));
        assert!(cut(&panel.glass, CLOCK).iter().all(|&cell| cell == 0));
        panel.settle(&mut alone, at(61));
        assert!(cut(&panel.glass, CLOCK).iter().all(|&cell| cell == 0xFF));
    }

    #[test]
    fn the_buttons_turn_the_pages_and_clean() {
        let (_, mut alone) = kept(&[page(1, &[]), page(2, &[]), page(3, &[])]);
        alone.server_draws();
        alone.lose(at(0));
        let mut panel = Panel::new();
        let mut press = |alone: &mut Alone<Chip>, button| {
            alone.press(button, at(5));
            panel.settle(alone, at(5));
            (panel.glass[0], panel.looks())
        };
        let turned = vec![Action::Show(Look::Refresh)];
        let shown = [1, 1, 1, 0, 0].map(|button| press(&mut alone, button));
        assert_eq!(shown, [2, 3, 1, 3, 2].map(|fill| (fill, turned.clone())));
        assert_eq!(press(&mut alone, 2), (2, vec![Action::Show(Look::Flash)]));
        assert_eq!(panel.line(), "Since 14:45");
    }

    #[test]
    fn what_needs_the_server_says_so_for_a_moment() {
        let (_, mut alone) = kept(&[page(1, &[])]);
        let mut panel = Panel::new();
        alone.server_draws();
        alone.lose(at(0));
        alone.touch(at(10));
        assert_eq!(panel.settle(&mut alone, at(10)).line(), NOTE);
        assert_eq!(alone.rest(at(10)), 5);
        assert_eq!(panel.settle(&mut alone, at(15)).line(), "Since 14:45");
        alone.press(1, at(20));
        assert_eq!(
            panel.settle(&mut alone, at(20)).line(),
            NOTE,
            "there is no other page"
        );
        assert_eq!(alone.glass().base, Base::Same);
    }

    #[test]
    fn an_empty_battery_has_the_last_word() {
        let is_drawn = |panel: &Panel, line: &str| {
            let mut bits = vec![0; usize::from(LINE.width / 8 * LINE.height)];
            letters::draw(line, LINE.width, &mut bits);
            cut(&panel.glass, LINE) == bits
        };
        let with = |battery, up| Now { battery, ..at(up) };
        let (_, mut alone) = kept(&[page(1, &[])]);
        let mut panel = Panel::new();
        alone.server_draws();
        alone.lose(at(0));
        panel.settle(&mut alone, with(Level::Low, 70));
        assert!(is_drawn(&panel, "Since 14:45, battery low"));
        alone.touch(at(70));
        panel.settle(&mut alone, with(Level::Empty, 71));
        assert!(is_drawn(&panel, EMPTY));
        let mut nothing = Alone::<Chip>::new(None);
        let mut panel = Panel::new();
        panel.settle(&mut nothing, with(Level::Empty, 0));
        assert!(is_drawn(&panel, EMPTY), "also without a page");
    }

    #[test]
    fn a_page_that_is_still_right_is_not_written_again_but_counts_as_checked() {
        let pages = [page(1, &[]), page(2, &[])];
        let (_, mut alone) = kept(&pages);
        assert_eq!(keep(&mut alone, 1, &pages[0], at(7200)), 0);
        alone.server_draws();
        alone.lose(at(7300));
        let mut panel = Panel::new();
        alone.press(1, at(7300));
        assert_eq!(panel.settle(&mut alone, at(7300)).line(), "Since 14:45");
        alone.press(1, at(7300));
        assert_eq!(panel.settle(&mut alone, at(7300)).line(), "Since 16:45");
        assert_eq!(alone.glass().base, Base::Page(name_of(&pages[0])));
        let newer = page(9, &[]);
        keep(&mut alone, 1, &newer, at(7300));
        alone.lose(at(7400));
        assert_eq!(
            panel.settle(&mut alone, at(7400)).glass[0],
            9,
            "the server came and went"
        );
    }

    #[test]
    fn a_server_that_does_not_know_what_we_drew_gets_a_new_session() {
        let chip = Chip::new(50);
        let mut alone = Alone::new(Some(Shelf::open(chip.clone())));
        alone.server_draws();
        assert_eq!(alone.session(7), 7);
        alone.lose(at(0));
        let mut panel = Panel::new();
        assert_eq!(panel.settle(&mut alone, at(60)).line(), "No connection");
        assert_eq!(alone.session(7), 0);
        time(&mut alone);
        assert_eq!(alone.session(7), 7);
    }

    #[test]
    fn a_screen_that_cannot_store_stays_as_it_is() {
        let mut alone = Alone::<Chip>::new(None);
        let mut panel = Panel::new();
        let keep = FromServer::Keep {
            place: 1,
            name: [1; 8],
            size: 5,
        };
        assert_eq!(alone.hear(keep, at(0)), None);
        assert!(panel.settle(&mut alone, at(99)).orders.is_empty());
        alone.server_draws();
        alone.lose(at(100));
        [0, 1]
            .into_iter()
            .for_each(|button| alone.press(button, at(100)));
        assert_eq!(panel.settle(&mut alone, at(100)).line(), NOTE);
        assert!(!alone.glass().can_store);
    }

    #[test]
    fn a_page_of_noise_never_panics() {
        let mut noise = (0_u32..).scan(1_u32, |state, _| {
            *state = state.wrapping_mul(0x0019_660D).wrapping_add(0x3C6E_F35F);
            Some((*state >> 24) as u8)
        });
        let whole = page(1, &[part(0, 0)]);
        for _ in 0..300 {
            let mut broken = whole.clone();
            (0..4).for_each(|_| {
                let [a, b, value] = [(); 3].map(|()| noise.next().unwrap());
                let at = usize::from(u16::from_le_bytes([a, b])) % broken.len();
                broken[at] = value;
            });
            let chip = Chip::new(20);
            store(&mut Shelf::open(chip.clone()), 1, &broken, 0);
            let mut alone = Alone::new(Some(Shelf::open(chip)));
            Panel::new().settle(&mut alone, at(0));
        }
    }
}
