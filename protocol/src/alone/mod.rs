//! What a screen shows while its server is away.
//!
//! While they are connected the server draws all but the digits of clocks and countdowns, and gives
//! the screen some pages to keep. Without a connection the screen goes on by itself: the buttons
//! turn the kept pages, small signs say since when nothing is new, and whatever is touched says that
//! it did not work. After that it tells the server what is on the glass, see `Glass`.
//!
//! The digits belong to the screen from `FromServer::Runs` on. Their place is empty in all that the
//! server sends then, and the screen writes them on it, see `Alone::write_digits`.

mod letters;
mod page;
mod say;
mod shelf;
mod time;

use core::fmt::Write;

use heapless::{String, Vec};
use it8951::Area;

pub use page::Room;
use page::{Face, MOST_PARTS, Part, Source, parts, strip, touched};
pub use say::Turn;
use say::{Line, Message, is_on};
use shelf::Step;
pub use shelf::{Flash, Name, Owner, PLACES, Record, SECTOR, Shelf};
pub use time::{Moment, Ticking, Zone, from_chip, to_chip};

use crate::{Contact, FromServer, HEIGHT, Hand, Level, Look, ToServer, Trouble, WIDTH};

/// Every part that goes on, the lines of the screen itself, and a message with its tip.
const MOST_DRAWN: usize = MOST_PARTS + LINES + 2;
/// The signs in the corner, and the one of the battery.
const LINES: usize = 2;
const WHOLE: Area = Area {
    x: 0,
    y: 0,
    width: WIDTH,
    height: HEIGHT,
};
/// A short dropout is not worth a word.
const UNNOTICED_S: u64 = 60;
const MESSAGE_S: u64 = 8;
const NO_WIFI: &str = "No Wi-Fi";
const NO_SERVER: &str = "No connection to Aplat";
const TRYING: &str = "Trying again by itself";
const NO_OTHER_PAGE: &str = "No other page is kept";
const LONGEST_REST_S: u32 = 60;
/// Three fingers that go up go to the first page. In pixels, the same as `SURE` in
/// `server/src/touch.ts`.
const UP: i32 = 90;

#[derive(Clone, Copy, Debug)]
pub struct Now {
    /// Seconds since the start.
    pub up: u64,
    /// Nothing if it is not sure.
    pub moment: Option<Moment>,
    pub battery: Level,
    /// Only counts while there is no connection.
    pub trouble: Trouble,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    /// Load the pixels and show them.
    Change,
    /// Only load the pixels.
    Wait,
    /// Show the pixels over the page, which stays whole below. `Show` brings it back.
    Over,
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
    /// * `which` - counted like `lines_now`
    Line {
        which: usize,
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
    lines: [Option<Line>; LINES],
    turn: Turn,
    drawn: Vec<Area, MOST_DRAWN>,
    turn_to: Option<usize>,
    must_clean: bool,
    doing: Doing,
    lost_at: u64,
    lost: Option<Moment>,
    message: Option<Message>,
    /// The message whose areas are over the page now, maybe not all of them yet.
    covers: Option<Message>,
    covered: Vec<Area, 2>,
    is_touched: bool,
    /// Three fingers, as they were when the last of them landed.
    three: Option<Hand>,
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
            lines: [const { None }; LINES],
            turn: Turn::default(),
            drawn: Vec::new(),
            turn_to: None,
            must_clean: false,
            doing: Doing::Nothing,
            lost_at: 0,
            lost: None,
            message: None,
            covers: None,
            covered: Vec::new(),
            is_touched: false,
            three: None,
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
        let is_ours = !self.glass().drawn.is_empty() || matches!(self.shown, Shown::Page(_));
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
            drawn: self.drawn.iter().chain(&self.covered).copied().collect(),
        }
    }

    /// Notes that the server is there. Returns what it has to know.
    pub fn meet(&mut self) -> Glass {
        self.drawer = Drawer::Server;
        let glass = self.glass();
        self.forget_message();
        glass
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
            self.lines = [const { None }; LINES];
        }
    }

    /// Takes a message about going on alone. Returns the answer, if it needs one.
    pub fn hear(&mut self, message: FromServer<'_>, now: Now) -> Option<ToServer<'static>> {
        self.is_told = true;
        if let FromServer::Hangs(turn) = message {
            self.turn = turn;
        }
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

    /// Notes what fingers do. When one lands on something that only the server can do, or on our own
    /// signs, the screen says what is wrong.
    pub fn touch(&mut self, hand: &Hand, now: Now) {
        let before = self.three.filter(|three| hand.has_same_fingers(three));
        self.three = before.or((hand.count() == 3).then_some(*hand));
        if before.is_some_and(|three| goes_up(&three, hand)) {
            self.three = None;
            self.go_to_first();
        }
        let finger = hand.contacts().next();
        let was_touched = core::mem::replace(&mut self.is_touched, finger.is_some());
        let Some(&Contact { x, y, .. }) = finger.filter(|_| !was_touched) else {
            return;
        };
        self.message = None;
        let mut signs = self.lines.iter().flatten().map(Line::area);
        if let Some(signs) = signs.find(|&signs| is_on(signs, x, y)) {
            self.say(trouble(now), signs, Some(x), now);
        } else if let (Some(shelf), Some(from)) = (&mut self.shelf, self.from)
            && let Some((button, words)) = touched(&mut Reader(shelf, from), x, y)
        {
            self.say([&words, trouble(now)[0]], button, Some(x), now);
        }
    }

    fn go_to_first(&mut self) {
        let current = match self.shown {
            Shown::Page(record) => Some(record.place.into()),
            Shown::White | Shown::Server => None,
        };
        let first = self.pages().first().copied();
        if first.is_some() && first != current {
            self.turn_to = first;
        }
        self.message = None;
    }

    fn say(&mut self, lines: [&str; 2], button: Area, finger: Option<u16>, now: Now) {
        if now.battery != Level::Empty {
            self.message = Some(Message::new(lines, button, finger, now.up + MESSAGE_S));
        }
    }

    fn forget_message(&mut self) {
        (self.message, self.covers) = (None, None);
        self.covered.clear();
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
            Some(page) => self.turn_to = Some(page),
            None => self.say([NO_OTHER_PAGE, trouble(now)[0]], say::CORNER, None, now),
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
                Doing::Nothing => {
                    let message = self.next_of_message(now, bits);
                    if message.is_some() {
                        return message;
                    }
                    self.doing = self.decide(now)?;
                }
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
                Doing::Line { which, is_new } => {
                    self.doing = match (is_new, which + 1) {
                        (true, LINES) => Doing::Showing,
                        (true, which) => Doing::Line { which, is_new },
                        (false, _) => Doing::Nothing,
                    };
                    self.lines[which] = self.line_now(which, now);
                    let Some(line) = &self.lines[which] else {
                        continue;
                    };
                    let area = line.area();
                    line.draw(bits);
                    self.remember(area);
                    return Some(Order {
                        action: if is_new { Action::Wait } else { Action::Change },
                        area,
                    });
                }
                Doing::Showing => {
                    self.doing = Doing::Nothing;
                    let must_clean = core::mem::take(&mut self.must_clean);
                    let look = if must_clean { Look::Flash } else { Look::Plain };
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
        let message = self.message.as_ref().map(|message| message.until);
        let moments = [message.and_then(until), until(self.lost_at + UNNOTICED_S)];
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

    /// Brings one more area of the message on the glass, or away from it.
    fn next_of_message(&mut self, now: Now, bits: &mut [u8]) -> Option<Order> {
        if self.drawer != Drawer::Screen || self.turn_to.is_some() || self.must_clean {
            return None;
        }
        self.message.take_if(|message| message.until <= now.up);
        if self.covers != self.message {
            if let Some(area) = self.covered.pop() {
                return Some(Order {
                    action: Action::Show(Look::Plain),
                    area,
                });
            }
            self.covers.clone_from(&self.message);
        }
        let message = self.covers.as_ref()?;
        let which = self.covered.len();
        let &area = message.areas.get(which)?;
        message.draw(which, bits);
        let _ = self.covered.push(area);
        Some(Order {
            action: Action::Over,
            area,
        })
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
            self.lines = [const { None }; LINES];
            self.forget_message();
            self.follow(page);
            return Some(Doing::Page { at: 0 });
        }
        if self.must_clean {
            self.forget_message();
            return Some(Doing::Showing);
        }
        self.changed(now).or_else(|| {
            let is_free = |line: &Line| !self.is_covered(line.area());
            let which = (0..LINES).find(|&which| {
                let line = self.line_now(which, now);
                line.as_ref().is_some_and(is_free) && line != self.lines[which]
            })?;
            Some(Doing::Line {
                which,
                is_new: false,
            })
        })
    }

    /// Finds a part that shows something else now. With a server only digits that stay in their
    /// place: it sees the rest, and draws that itself.
    fn changed(&mut self, now: Now) -> Option<Doing> {
        let zone = self.zone.unwrap_or_default();
        let is_alone = self.drawer == Drawer::Screen;
        let covered = &self.covered;
        let is_ours = |part: &Part, face: &Face| match face {
            Face::Text(text) => is_alone || part.is_as_long_as(text),
            Face::AsDrawn | Face::Gone => is_alone,
        };
        self.going
            .iter_mut()
            .enumerate()
            .find_map(|(index, going)| {
                let face = going.part.face(now.moment, zone);
                let is_covered = || covered.iter().any(|&area| going.part.is_in(area));
                (face != going.face && is_ours(&going.part, &face) && !is_covered()).then(|| {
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
        next.unwrap_or(Doing::Line {
            which: 0,
            is_new: true,
        })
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

    fn is_covered(&self, area: Area) -> bool {
        self.covered.iter().any(|&other| other.overlaps(area))
    }

    fn line_now(&self, which: usize, now: Now) -> Option<Line> {
        match which {
            0 => self.corner_now(now),
            _ => self.battery_now(now),
        }
    }

    /// A battery that is empty is said at once, also on a page that the server drew. One that was
    /// never said needs no white place.
    fn battery_now(&self, now: Now) -> Option<Line> {
        let was_said = self.lines[1].is_some();
        let is_alone = self.corner_now(now).is_some();
        let is_worth_it = match now.battery {
            Level::Fine => was_said,
            Level::Low => was_said || is_alone,
            Level::Empty => true,
        };
        is_worth_it.then_some(Line::Battery {
            level: now.battery,
            turn: self.turn,
        })
    }

    fn corner_now(&self, now: Now) -> Option<Line> {
        let is_worth_it = self.lines[0].is_some() || now.up >= self.lost_at + UNNOTICED_S;
        let since = match self.shown {
            Shown::White => return None,
            Shown::Server if !is_worth_it => return None,
            Shown::Server => self.lost,
            Shown::Page(record) => self.checked[usize::from(record.place)].max(Some(record.made)),
        };
        let updated = since.zip(self.zone).zip(now.moment);
        Some(Line::Corner {
            updated: updated.and_then(|((since, zone), now)| words_for(since, zone, now)),
            has_wifi: !now.trouble.is_wifi(),
        })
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

/// * `from` - the same fingers when they landed
fn goes_up(from: &Hand, now: &Hand) -> bool {
    let sum = |hand: &Hand, of: fn(&Contact) -> u16| -> i32 {
        hand.contacts().map(|finger| i32::from(of(finger))).sum()
    };
    let gone = |of| (sum(now, of) - sum(from, of)) / now.count().max(1) as i32;
    let (across, up) = (gone(|finger| finger.x).abs(), -gone(|finger| finger.y));
    up >= UP && 2 * up >= 3 * across
}

/// Whoever has pages set the screen up before. So when it is not sure what is wrong, it says that it
/// goes on by itself.
fn trouble(now: Now) -> [&'static str; 2] {
    match now.trouble {
        Trouble::NoServer | Trouble::NoSettings => [NO_SERVER, TRYING],
        Trouble::NoWifi => [NO_WIFI, TRYING],
        sure => sure.notice().words(),
    }
}

fn words_for(since: Moment, zone: Zone, now: Moment) -> Option<String<16>> {
    let at = zone.local(since);
    let mut words = String::new();
    let written = match zone.local(now).day == at.day {
        true => write!(words, "Updated {:02}:{:02}", at.hour, at.minute),
        false => write!(words, "Updated {} {}", at.date, at.month),
    };
    written.ok().map(|()| words)
}

#[cfg(test)]
mod tests {
    use std::{format, string::ToString, vec, vec::Vec};

    use super::{
        shelf::tests::{Chip, OWNER, name_of, store},
        *,
    };
    use crate::Notice;

    #[test]
    fn the_words_for_each_trouble_fit_in_a_message() {
        for trouble in [
            Trouble::NotFound,
            Trouble::Security,
            Trouble::Password,
            Trouble::NoAddress,
            Trouble::Stranger,
        ] {
            for line in trouble.notice().words() {
                assert!(line.len() <= say::MOST_LETTERS, "{line}");
                assert!(line.bytes().all(|letter| (b' '..=b'z').contains(&letter)));
            }
        }
    }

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
                match action {
                    Action::Change | Action::Wait => paste(&mut self.memory, area, &bits),
                    Action::Over => paste(&mut self.glass, area, &bits),
                    Action::Show(_) => {}
                }
                if matches!(action, Action::Change | Action::Show(_)) {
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

        fn has(&self, line: &Line) -> bool {
            let shown = cut(&self.glass, line.area());
            let mut bits = vec![0; shown.len()];
            line.draw(&mut bits);
            bits == shown
        }

        /// Reads the words in the corner back, "" if there are only signs and "-" if nothing is there.
        fn line(&self) -> std::string::String {
            let times = (0..24 * 60).map(|at| format!("Updated {:02}:{:02}", at / 60, at % 60));
            times
                .chain(["Updated 27 Dec".to_string(), "".to_string()])
                .find(|words| self.has(&corner(words, true)))
                .unwrap_or("-".to_string())
        }

        /// Whether this message is over the page, and nothing if there is none.
        fn says(&self, alone: &Alone<Chip>) -> Option<Vec<Area>> {
            let message = alone.covers.as_ref()?;
            for (which, &area) in message.areas.iter().enumerate() {
                let mut bits = vec![0; cut(&self.glass, area).len()];
                message.draw(which, &mut bits);
                assert_eq!(bits, cut(&self.glass, area));
            }
            Some(message.areas.to_vec())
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

    fn battery(level: Level) -> Line {
        let turn = Turn::default();
        Line::Battery { level, turn }
    }

    fn corner(words: &str, has_wifi: bool) -> Line {
        Line::Corner {
            updated: (!words.is_empty()).then(|| words.try_into().unwrap()),
            has_wifi,
        }
    }

    fn finger(x: u16, y: u16) -> Hand {
        Hand::new([Contact {
            id: 1,
            x,
            y,
            size: 20,
        }])
    }

    fn touchable(area: Area, words: &str) -> Vec<u8> {
        let numbers = [area.x, area.y, area.width, area.height].map(u16::to_le_bytes);
        let count = [words.len() as u8];
        piece(&[&[3], numbers.as_flattened(), &count, words.as_bytes()])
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
            trouble: Trouble::NoServer,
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
        let mut alone = Alone::new(Some(Shelf::open(chip.clone(), OWNER)));
        time(&mut alone);
        for (place, page) in (1..).zip(pages) {
            assert!(keep(&mut alone, place, page, at(0)) > 0);
        }
        (chip, alone)
    }

    #[test]
    fn after_a_power_cut_the_first_page_comes_back_with_the_right_time() {
        let (chip, _) = kept(&[page(0xF0, &[part(0, 0)]), page(0, &[])]);
        let mut alone = Alone::new(Some(Shelf::open(chip, OWNER)));
        let later = at(3600);
        assert_eq!(alone.sure(later.moment), later.moment);
        assert_eq!(alone.sure(Some(NOW - 1)), None);
        let mut panel = Panel::new();
        panel.settle(&mut alone, later);
        assert_eq!(panel.looks(), [Action::Show(Look::Plain)], "all at once");
        assert_eq!(panel.glass[..ROW], [0xF0; ROW]);
        assert_eq!(
            (panel.clock(), panel.line()),
            ("15:45".into(), "Updated 14:45".into())
        );
        assert_eq!(alone.rest(later), 34);
        assert!(panel.settle(&mut alone, at(3633)).orders.is_empty());
        panel.settle(&mut alone, at(3634));
        assert_eq!(panel.clock(), "15:46");
        assert_eq!(panel.looks(), [Action::Change; 2], "only the clock");
        assert_eq!(alone.glass().drawn, [CLOCK, say::CORNER]);
    }

    #[test]
    fn without_a_sure_time_there_is_no_clock() {
        let (chip, _) = kept(&[page(0xF0, &[part(0, 0)])]);
        let mut alone = Alone::new(Some(Shelf::open(chip, OWNER)));
        let mut panel = Panel::new();
        let unsure = Now {
            up: 9,
            moment: None,
            battery: Level::Fine,
            trouble: Trouble::NoServer,
        };
        panel.settle(&mut alone, unsure);
        assert!(cut(&panel.glass, CLOCK).iter().all(|&cell| cell == 0xFF));
        assert_eq!(panel.line(), "", "only the signs");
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
        assert_eq!((panel.clock(), panel.line()), ("14:47".into(), "-".into()));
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
        assert_eq!(panel.line(), "-");
        assert_eq!(alone.glass().drawn, [CLOCK]);
        assert_eq!(panel.settle(&mut alone, at(60)).line(), "Updated 14:45");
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
        let turned = vec![Action::Show(Look::Plain)];
        let shown = [1, 1, 1, 0, 0].map(|button| press(&mut alone, button));
        assert_eq!(shown, [2, 3, 1, 3, 2].map(|fill| (fill, turned.clone())));
        assert_eq!(press(&mut alone, 2), (2, vec![Action::Show(Look::Flash)]));
        assert_eq!(panel.line(), "Updated 14:45");
    }

    #[test]
    fn three_fingers_up_go_to_the_first_page_and_nothing_else_does() {
        let hand = |count: u8, x: u16, y: u16| {
            Hand::new((0..count).map(|id| Contact {
                id,
                x: x + 180 * u16::from(id),
                y,
                size: 20,
            }))
        };
        let shown_after = |hands: &[Hand]| {
            let (_, mut alone) = kept(&[page(1, &[]), page(2, &[]), page(3, &[])]);
            alone.lose(at(0));
            let mut panel = Panel::new();
            panel.settle(&mut alone, at(0));
            alone.press(1, at(1));
            panel.settle(&mut alone, at(1));
            assert_eq!(panel.glass[0], 2);
            hands.iter().for_each(|hand| alone.touch(hand, at(5)));
            panel.settle(&mut alone, at(5));
            (panel.glass[0], alone.message.is_some())
        };
        let land = [hand(1, 400, 900), hand(2, 400, 900), hand(3, 400, 900)];
        let after = |x, y| shown_after(&[&land[..], &[hand(3, x, y), Hand::NONE]].concat());
        assert_eq!(after(400, 810), (1, false));
        assert_eq!([after(400, 820).0, after(400, 990).0], [2, 2]);
        assert_eq!([after(310, 900).0, after(500, 800).0], [2, 2], "sideways");
        assert_eq!(shown_after(&[hand(2, 400, 900), hand(2, 400, 700)]).0, 2);
        let four = [hand(4, 400, 900), hand(4, 400, 700)];
        assert_eq!(shown_after(&four).0, 2);
        let (_, mut alone) = kept(&[page(1, &[])]);
        alone.lose(at(0));
        let mut panel = Panel::new();
        panel.settle(&mut alone, at(1));
        [hand(3, 400, 900), hand(3, 400, 700)]
            .iter()
            .for_each(|hand| alone.touch(hand, at(5)));
        assert!(
            panel.settle(&mut alone, at(5)).orders.is_empty(),
            "already there"
        );
    }

    const BUTTON: Area = Area {
        x: 112,
        y: 1092,
        width: 280,
        height: 196,
    };

    /// A screen that comes back with this page after a power cut.
    fn started(page: &[u8]) -> (Alone<Chip>, Panel) {
        let (chip, _) = kept(&[page.to_vec()]);
        let mut alone = Alone::new(Some(Shelf::open(chip, OWNER)));
        let mut panel = Panel::new();
        panel.settle(&mut alone, at(0));
        (alone, panel)
    }

    #[test]
    fn a_touched_button_says_for_a_while_that_it_did_nothing() {
        let above = Area {
            x: 200,
            width: 64,
            ..BUTTON
        };
        let buttons = [
            part(0, 0),
            touchable(BUTTON, "Cooking did not start"),
            touchable(above, "On top"),
        ];
        let (mut alone, mut panel) = started(&page(0xF0, &buttons));
        let before = panel.glass.clone();

        alone.touch(&finger(900, 700), at(10));
        assert!(
            panel.settle(&mut alone, at(10)).orders.is_empty(),
            "nothing is there"
        );
        alone.touch(&Hand::NONE, at(10));
        alone.touch(&finger(130, 1100), at(10));
        panel.settle(&mut alone, at(10));
        assert_eq!(panel.looks(), [Action::Over; 2]);
        let areas = panel.says(&alone).unwrap();
        let words = ["Cooking did not start", NO_SERVER];
        assert_eq!(
            alone.message,
            Some(Message::new(words, BUTTON, Some(130), 18))
        );
        assert_eq!(alone.glass().drawn[2..], areas, "the server has to know");
        alone.touch(&finger(140, 1100), at(11));
        assert!(
            panel.settle(&mut alone, at(11)).orders.is_empty(),
            "the same finger"
        );
        assert_eq!(alone.rest(at(11)), 7);

        panel.settle(&mut alone, at(18));
        assert_eq!(panel.looks(), [Action::Show(Look::Plain); 2]);
        assert!(panel.glass == before, "the page below stayed whole");
        assert_eq!(alone.glass().drawn, [CLOCK, say::CORNER]);

        alone.touch(&Hand::NONE, at(19));
        let no_wifi = Now {
            trouble: Trouble::NoWifi,
            ..at(19)
        };
        alone.touch(&finger(210, 1100), no_wifi);
        let on_top = Message::new(["On top", NO_WIFI], above, Some(210), 27);
        assert_eq!(alone.message, Some(on_top));
        panel.settle(&mut alone, no_wifi);
        alone.touch(&Hand::NONE, at(20));
        alone.touch(&finger(900, 700), at(20));
        panel.settle(&mut alone, at(20));
        assert!(panel.glass == before, "the next finger takes it away");
    }

    #[test]
    fn a_page_that_the_server_drew_knows_its_buttons_too() {
        let (_, mut alone) = kept(&[page(0xF0, &[])]);
        let buttons = touchable(BUTTON, "Cooking did not start");
        keep(&mut alone, 0, &buttons, at(0));
        let mut panel = Panel::new();
        alone.meet();
        alone.hear(FromServer::Runs(name_of(&buttons)), at(0));
        assert!(
            panel.settle(&mut alone, at(0)).orders.is_empty(),
            "there are no digits"
        );
        alone.lose(at(1));
        alone.touch(&finger(130, 1100), at(2));
        panel.settle(&mut alone, at(2));
        assert_eq!(panel.says(&alone).map(|areas| areas.len()), Some(2));
        assert_eq!(alone.meet().drawn.len(), 2);
        assert!(
            panel.settle(&mut alone, at(60)).orders.is_empty(),
            "now the server draws there"
        );
        assert_eq!(alone.glass().drawn, []);
    }

    #[test]
    fn the_clock_waits_while_a_message_is_over_it() {
        let button = Area {
            y: 160,
            height: 60,
            ..CLOCK
        };
        let over = Area { y: 300, ..button };
        for (button, waits) in [
            (button, false),
            (
                Area {
                    y: 0,
                    height: 60,
                    ..over
                },
                true,
            ),
        ] {
            let parts = [part(0, 0), touchable(button, "Nothing")];
            let (mut alone, mut panel) = started(&page(0xFF, &parts));
            panel.settle(&mut alone, at(30));
            alone.touch(&finger(button.x + 9, button.y + 9), at(30));
            panel.settle(&mut alone, at(30));
            panel.settle(&mut alone, at(34));
            assert_eq!(panel.orders.is_empty(), waits);
            assert!(panel.says(&alone).is_some());
            assert_eq!(panel.settle(&mut alone, at(38)).clock(), "14:46");
        }
    }

    #[test]
    fn the_signs_say_what_is_wrong_and_more_when_touched() {
        let (_, mut alone) = kept(&[page(1, &[])]);
        let mut panel = Panel::new();
        alone.server_draws();
        alone.lose(at(0));
        alone.touch(&finger(1700, 60), at(10));
        assert!(
            panel.settle(&mut alone, at(10)).orders.is_empty(),
            "they are not there yet"
        );
        alone.touch(&Hand::NONE, at(60));
        assert_eq!(panel.settle(&mut alone, at(60)).line(), "Updated 14:45");
        let now = Now {
            trouble: Trouble::NoWifi,
            battery: Level::Low,
            ..at(70)
        };
        panel.settle(&mut alone, now);
        assert!(panel.has(&corner("Updated 14:45", false)) && panel.has(&battery(Level::Low)));
        alone.touch(&finger(1700, 60), now);
        let message = Message::new([NO_WIFI, TRYING], say::CORNER, Some(1700), 78);
        assert_eq!(alone.message, Some(message));
        alone.press(1, now);
        panel.settle(&mut alone, now);
        alone.touch(&Hand::NONE, now);
        let trouble = Trouble::Password;
        alone.touch(&finger(1700, 60), Now { trouble, ..now });
        let message = Message::new(Notice::Password.words(), say::CORNER, Some(1700), 78);
        assert_eq!(alone.message, Some(message));
        alone.press(1, now);
        panel.settle(&mut alone, now);
        let lines = [NO_OTHER_PAGE, NO_WIFI];
        assert_eq!(
            alone.covers,
            Some(Message::new(lines, say::CORNER, None, 78))
        );
        assert_eq!(panel.says(&alone).map(|areas| areas.len()), Some(1));
        panel.settle(&mut alone, at(24 * 3600));
        assert_eq!(panel.line(), "Updated 27 Dec");
        assert_eq!(alone.glass().base, Base::Same);
    }

    #[test]
    fn an_empty_battery_has_the_last_word() {
        let with = |battery, up| Now { battery, ..at(up) };
        let (_, mut alone) = kept(&[page(1, &[])]);
        let mut panel = Panel::new();
        alone.server_draws();
        alone.lose(at(0));
        panel.settle(&mut alone, with(Level::Low, 70));
        assert!(panel.has(&corner("Updated 14:45", true)) && panel.has(&battery(Level::Low)));
        alone.touch(&finger(1700, 60), with(Level::Empty, 71));
        panel.settle(&mut alone, with(Level::Empty, 71));
        assert!(panel.has(&battery(Level::Empty)) && alone.message.is_none());
        assert!(
            panel.has(&corner("Updated 14:45", true)),
            "that is still true"
        );
        panel.settle(&mut alone, with(Level::Fine, 72));
        assert!(panel.has(&battery(Level::Fine)), "nothing of it is left");
        alone.press(1, at(73));
        panel.settle(&mut alone, at(73));
        let mut nothing = Alone::<Chip>::new(None);
        let mut panel = Panel::new();
        panel.settle(&mut nothing, with(Level::Empty, 0));
        assert!(panel.has(&battery(Level::Empty)), "also without a page");
    }

    #[test]
    fn right_after_the_server_only_an_empty_battery_is_said() {
        let with = |battery, up| Now { battery, ..at(up) };
        let (_, mut alone) = kept(&[page(1, &[])]);
        let mut panel = Panel::new();
        alone.server_draws();
        alone.lose(at(0));
        assert!(
            panel
                .settle(&mut alone, with(Level::Low, 1))
                .orders
                .is_empty()
        );
        panel.settle(&mut alone, with(Level::Empty, 2));
        assert_eq!(panel.orders.len(), 1);
        assert!(panel.has(&battery(Level::Empty)));
    }

    #[test]
    fn a_page_that_hangs_upright_has_the_sign_at_its_own_top_right() {
        for quarters in 0..4 {
            let mut alone = Alone::<Chip>::new(None);
            let turn = Turn::new(quarters);
            assert_eq!(alone.hear(FromServer::Hangs(turn), at(0)), None);
            let mut panel = Panel::new();
            let now = Now {
                battery: Level::Empty,
                ..at(0)
            };
            panel.settle(&mut alone, now);
            let level = Level::Empty;
            assert!(panel.has(&Line::Battery { level, turn }));
        }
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
        assert_eq!(panel.settle(&mut alone, at(7300)).line(), "Updated 14:45");
        alone.press(1, at(7300));
        assert_eq!(panel.settle(&mut alone, at(7300)).line(), "Updated 16:45");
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
        let mut alone = Alone::new(Some(Shelf::open(chip.clone(), OWNER)));
        alone.server_draws();
        assert_eq!(alone.session(7), 7);
        alone.lose(at(0));
        let mut panel = Panel::new();
        assert_eq!(panel.settle(&mut alone, at(60)).line(), "");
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
        assert_eq!(
            panel
                .settle(&mut alone, at(100))
                .says(&alone)
                .map(|areas| areas.len()),
            Some(1)
        );
        assert!(!alone.glass().can_store);
    }

    #[test]
    fn a_page_of_noise_never_panics() {
        let mut noise = (0_u32..).scan(1_u32, |state, _| {
            *state = state.wrapping_mul(0x0019_660D).wrapping_add(0x3C6E_F35F);
            Some((*state >> 24) as u8)
        });
        let whole = page(1, &[part(0, 0), touchable(CLOCK, "Nothing")]);
        for _ in 0..300 {
            let mut broken = whole.clone();
            (0..4).for_each(|_| {
                let [a, b, value] = [(); 3].map(|()| noise.next().unwrap());
                let at = usize::from(u16::from_le_bytes([a, b])) % broken.len();
                broken[at] = value;
            });
            let chip = Chip::new(20);
            store(&mut Shelf::open(chip.clone(), OWNER), 1, &broken, 0);
            let mut alone = Alone::new(Some(Shelf::open(chip, OWNER)));
            let mut panel = Panel::new();
            panel.settle(&mut alone, at(0));
            alone.touch(&finger(90, 110), at(0));
            panel.settle(&mut alone, at(0));
        }
    }
}
