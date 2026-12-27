use sha2::{Digest, Sha256};

use super::time::{Moment, Zone};

/// How many bytes are erased at once.
pub const SECTOR: u32 = 4096;
/// The page that is on the glass, of which only the parts that go on are kept, and three to turn.
pub const PLACES: usize = 4;
const MAGIC: [u8; 4] = *b"APL1";
const HEAD: usize = 48;
/// What is under the check at the end of the head.
const CHECKED: usize = 40;

/// Made from the key of a screen, which it says nothing about. See `Key::owner`.
pub type Owner = [u8; 4];

/// The first bytes of the hash of a page.
pub type Name = [u8; 8];

/// Memory that stays without power. Each function returns nothing if it failed.
pub trait Flash {
    fn size(&self) -> u32;
    fn read(&mut self, at: u32, bytes: &mut [u8]) -> Option<()>;
    /// Makes all bits of a sector 1.
    fn erase(&mut self, at: u32) -> Option<()>;
    /// * `at` - a multiple of 4, like the size of `bytes`
    fn write(&mut self, at: u32, bytes: &[u8]) -> Option<()>;
}

/// A page that was stored whole.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Record {
    at: u32,
    sequence: u32,
    pub place: u8,
    /// In bytes, 0 for a place that was emptied.
    pub size: u32,
    pub name: Name,
    /// When it was stored.
    pub made: Moment,
    pub zone: Zone,
}

/// Pages in flash, one after the other through all of it and then from the start again, so that
/// every sector wears as slowly as the others.
///
/// A page gets its head last, so one that a power cut stopped does not count, and the older one is
/// written over only after the newer one is there.
///
/// Pages of another owner do not count, so whoever sets up a used screen never sees them.
pub struct Shelf<F> {
    flash: F,
    owner: Owner,
    newest: [Option<Record>; PLACES],
    coming: Option<(Record, u32)>,
}

/// What a page needs next.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    Wants { at: u32, count: u16 },
    Stored,
    Failed,
}

impl Record {
    fn head(&self, owner: Owner) -> [u8; HEAD] {
        let mut head = [0xFF; HEAD];
        head[..4].copy_from_slice(&MAGIC);
        head[4..8].copy_from_slice(&self.sequence.to_le_bytes());
        head[8..12].copy_from_slice(&self.size.to_le_bytes());
        head[12..16].copy_from_slice(&self.made.to_le_bytes());
        head[16..24].copy_from_slice(&self.name);
        head[24..32].copy_from_slice(&self.zone.to_bytes());
        head[32] = self.place;
        head[36..40].copy_from_slice(&owner);
        let check = Sha256::digest(&head[..CHECKED]);
        head[CHECKED..].copy_from_slice(&check[..HEAD - CHECKED]);
        head
    }

    fn read(at: u32, head: &[u8; HEAD], owner: Owner) -> Option<Self> {
        let number = |from: usize| {
            u32::from_le_bytes([head[from], head[from + 1], head[from + 2], head[from + 3]])
        };
        let is_ours = head.starts_with(&MAGIC)
            && head[36..40] == owner
            && Sha256::digest(&head[..CHECKED])[..HEAD - CHECKED] == head[CHECKED..]
            && usize::from(head[32]) < PLACES;
        is_ours.then(|| Self {
            at,
            sequence: number(4),
            place: head[32],
            size: number(8),
            name: head[16..24].try_into().expect("8 bytes"),
            made: number(12),
            zone: Zone::from_bytes(head[24..32].try_into().expect("8 bytes")),
        })
    }

    /// Returns where the next one can start.
    fn end(&self) -> u32 {
        self.at + sectors(self.size) * SECTOR
    }
}

const fn sectors(size: u32) -> u32 {
    size.saturating_add(HEAD as u32).div_ceil(SECTOR)
}

impl<F: Flash> Shelf<F> {
    /// Looks for the newest page of every place that is whole.
    pub fn open(mut flash: F, owner: Owner) -> Self {
        let mut newest = [None; PLACES];
        let mut below = [u32::MAX; PLACES];
        loop {
            find(&mut flash, owner, below, &mut newest);
            let damaged = (0..PLACES)
                .find(|&place| newest[place].is_some_and(|record| !is_whole(&mut flash, record)));
            let Some(place) = damaged else { break };
            below[place] = newest[place]
                .take()
                .map_or(0, |record: Record| record.sequence);
        }
        Self {
            flash,
            owner,
            newest,
            coming: None,
        }
    }

    pub fn find(&self, place: usize) -> Option<Record> {
        self.newest[place].filter(|record| record.size > 0)
    }

    /// Returns the zone that came with the last page.
    pub fn last(&self) -> Option<Record> {
        self.newest
            .into_iter()
            .flatten()
            .max_by_key(|record| record.sequence)
    }

    /// Reads a part of a page.
    pub fn read(&mut self, record: Record, at: u32, bytes: &mut [u8]) -> Option<()> {
        let end = at.checked_add(bytes.len() as u32)?;
        (end <= record.size).then_some(())?;
        self.flash.read(record.at + HEAD as u32 + at, bytes)
    }

    /// Starts to store a page. One that is there already is not written again.
    ///
    /// * `size` - 0 to empty the place
    pub fn begin(&mut self, place: u8, name: Name, size: u32, made: Moment, zone: Zone) -> Step {
        self.coming = None;
        let Some(&now) = self.newest.get(usize::from(place)) else {
            return Step::Failed;
        };
        let is_there = match now {
            Some(record) => record.size == size && record.name == name,
            None => size == 0,
        };
        if is_there {
            return Step::Stored;
        }
        let last = self.last();
        let Some(at) = self.free(last.map_or(0, |record| record.end()), size) else {
            return Step::Failed;
        };
        let record = Record {
            at,
            sequence: last.map_or(1, |record| record.sequence + 1),
            place,
            size,
            name,
            made,
            zone,
        };
        if size > 0 {
            return self.go_on(record, 0);
        }
        self.finish(record)
    }

    /// Stores what `Step::Wants` asked for. Returns nothing if it did not ask for this.
    pub fn take(&mut self, from: u32, bytes: &[u8]) -> Option<Step> {
        let (record, at) = self.coming.take_if(|(_, at)| *at == from)?;
        let next = at + bytes.len() as u32;
        if bytes.len() != usize::from(count(record.size, at)) {
            return Some(Step::Failed);
        }
        let to = record.at + HEAD as u32 + at;
        let (words, rest) = bytes.split_at(bytes.len() / 4 * 4);
        let mut last = [0xFF; 4];
        last[..rest.len()].copy_from_slice(rest);
        let is_written = self
            .flash
            .erase(to / SECTOR * SECTOR)
            .and_then(|()| self.flash.write(to, words))
            .and_then(|()| match rest {
                [] => Some(()),
                _ => self.flash.write(to + words.len() as u32, &last),
            });
        Some(match is_written {
            None => Step::Failed,
            Some(()) if next < record.size => self.go_on(record, next),
            Some(()) => self.finish(record),
        })
    }

    fn go_on(&mut self, record: Record, at: u32) -> Step {
        self.coming = Some((record, at));
        Step::Wants {
            at,
            count: count(record.size, at),
        }
    }

    fn finish(&mut self, record: Record) -> Step {
        let is_ready = match record.size {
            0 => self.flash.erase(record.at).is_some(),
            _ => is_whole(&mut self.flash, record),
        };
        if !is_ready
            || self
                .flash
                .write(record.at, &record.head(self.owner))
                .is_none()
        {
            return Step::Failed;
        }
        self.newest[usize::from(record.place)] = Some(record);
        Step::Stored
    }

    /// Returns the next place from `start` on where nothing is that still counts.
    fn free(&self, start: u32, size: u32) -> Option<u32> {
        let need = sectors(size).checked_mul(SECTOR)?;
        let mut at = start;
        for _ in 0..PLACES * 2 + 2 {
            if at.checked_add(need)? > self.flash.size() {
                at = 0;
            }
            let in_the_way = self
                .newest
                .iter()
                .flatten()
                .find(|record| at < record.end() && record.at < at + need);
            match in_the_way {
                Some(record) => at = record.end(),
                None => return (at + need <= self.flash.size()).then_some(at),
            }
        }
        None
    }
}

/// Returns how many bytes fill the sector that comes next.
fn count(size: u32, at: u32) -> u16 {
    (SECTOR - (HEAD as u32 + at) % SECTOR).min(size - at) as u16
}

/// Fills every place that is empty with the newest record that is older than `below`.
fn find(
    flash: &mut impl Flash,
    owner: Owner,
    below: [u32; PLACES],
    newest: &mut [Option<Record>; PLACES],
) {
    let is_missing = newest.map(|record| record.is_none());
    for at in (0..flash.size() / SECTOR).map(|sector| sector * SECTOR) {
        let mut head = [0; HEAD];
        let found = flash
            .read(at, &mut head)
            .and_then(|()| Record::read(at, &head, owner));
        let Some(record) = found.filter(|record| record.end() <= flash.size()) else {
            continue;
        };
        let place = usize::from(record.place);
        let is_newer = newest[place].is_none_or(|other| other.sequence < record.sequence);
        if is_missing[place] && is_newer && record.sequence < below[place] {
            newest[place] = Some(record);
        }
    }
}

fn is_whole(flash: &mut impl Flash, record: Record) -> bool {
    let mut hash = Sha256::new();
    let mut room = [0; 256];
    let start = record.at + HEAD as u32;
    let is_read = (0..record.size).step_by(room.len()).all(|at| {
        let part = &mut room[..(record.size - at).min(256) as usize];
        let is_read = flash.read(start + at, part).is_some();
        hash.update(part);
        is_read
    });
    record.size == 0 || (is_read && hash.finalize()[..8] == record.name)
}

#[cfg(test)]
pub(crate) mod tests {
    use std::{cell::RefCell, rc::Rc};

    use super::*;

    pub(crate) const OWNER: Owner = [1, 2, 3, 4];

    /// Flash in memory that others can look into, and whose power can be cut.
    #[derive(Clone)]
    pub(crate) struct Chip {
        pub bytes: Rc<RefCell<Vec<u8>>>,
        pub erased: Rc<RefCell<Vec<u32>>>,
        /// How many bytes can still be erased or written.
        pub power: Rc<RefCell<usize>>,
    }

    impl Chip {
        pub(crate) fn new(sectors: usize) -> Self {
            Self {
                bytes: Rc::new(RefCell::new(vec![0xFF; sectors * SECTOR as usize])),
                erased: Rc::new(RefCell::new(vec![0; sectors])),
                power: Rc::new(RefCell::new(usize::MAX)),
            }
        }

        fn change(&self, at: u32, count: usize, change: impl Fn(usize, &mut u8)) -> Option<()> {
            let mut power = self.power.borrow_mut();
            let done = count.min(*power);
            *power -= done;
            let mut bytes = self.bytes.borrow_mut();
            bytes[at as usize..][..done]
                .iter_mut()
                .enumerate()
                .for_each(|(i, byte)| change(i, byte));
            (done == count).then_some(())
        }
    }

    impl Flash for Chip {
        fn size(&self) -> u32 {
            self.bytes.borrow().len() as u32
        }

        fn read(&mut self, at: u32, bytes: &mut [u8]) -> Option<()> {
            bytes.copy_from_slice(
                self.bytes
                    .borrow()
                    .get(at as usize..at as usize + bytes.len())?,
            );
            Some(())
        }

        fn erase(&mut self, at: u32) -> Option<()> {
            assert_eq!(at % SECTOR, 0);
            self.erased.borrow_mut()[(at / SECTOR) as usize] += 1;
            self.change(at, SECTOR as usize, |_, byte| *byte = 0xFF)
        }

        fn write(&mut self, at: u32, bytes: &[u8]) -> Option<()> {
            assert!(at.is_multiple_of(4) && bytes.len().is_multiple_of(4));
            self.change(at, bytes.len(), |i, byte| *byte &= bytes[i])
        }
    }

    pub(crate) fn name_of(page: &[u8]) -> Name {
        Sha256::digest(page)[..8].try_into().unwrap()
    }

    pub(crate) fn store<F: Flash>(
        shelf: &mut Shelf<F>,
        place: u8,
        page: &[u8],
        made: Moment,
    ) -> Step {
        let mut step = shelf.begin(
            place,
            name_of(page),
            page.len() as u32,
            made,
            Zone::default(),
        );
        while let Step::Wants { at, count } = step {
            step = shelf
                .take(at, &page[at as usize..][..count.into()])
                .unwrap();
        }
        step
    }

    fn page(number: u32, size: usize) -> Vec<u8> {
        (0..size as u32)
            .map(|i| (i * 7 + number * 31 + i / 256) as u8)
            .collect()
    }

    fn read<F: Flash>(shelf: &mut Shelf<F>, place: usize) -> Option<Vec<u8>> {
        let record = shelf.find(place)?;
        let mut bytes = vec![0; record.size as usize];
        shelf.read(record, 0, &mut bytes).map(|()| bytes)
    }

    #[test]
    fn pages_are_there_after_a_restart_and_the_same_one_is_not_written_again() {
        let chip = Chip::new(64);
        let mut shelf = Shelf::open(chip.clone(), OWNER);
        assert_eq!((shelf.find(1), shelf.last()), (None, None));
        for (place, size) in [(1, 13_001), (2, 4048), (3, 4049), (0, 1)] {
            assert_eq!(
                store(&mut shelf, place, &page(place.into(), size), 5),
                Step::Stored
            );
        }
        let worn: u32 = chip.erased.borrow().iter().sum();
        assert_eq!(store(&mut shelf, 1, &page(1, 13_001), 6), Step::Stored);
        assert_eq!(chip.erased.borrow().iter().sum::<u32>(), worn);

        let mut again = Shelf::open(chip, OWNER);
        assert_eq!(read(&mut again, 1), Some(page(1, 13_001)));
        assert_eq!(read(&mut again, 2), Some(page(2, 4048)));
        assert_eq!(read(&mut again, 3), Some(page(3, 4049)));
        assert_eq!(again.last().map(|record| record.place), Some(0));
        assert_eq!(again.read(again.find(2).unwrap(), 4000, &mut [0; 49]), None);
    }

    #[test]
    fn pages_of_an_owner_before_are_never_seen_and_written_over() {
        let chip = Chip::new(8);
        store(&mut Shelf::open(chip.clone(), [9; 4]), 1, &page(1, 9000), 5);
        let mut shelf = Shelf::open(chip.clone(), OWNER);
        assert_eq!((shelf.find(1), shelf.last()), (None, None));
        assert_eq!(store(&mut shelf, 1, &page(2, 9000), 5), Step::Stored);
        assert_eq!(shelf.find(1).unwrap().at, 0);
        assert_eq!(
            read(&mut Shelf::open(chip.clone(), OWNER), 1),
            Some(page(2, 9000))
        );
        assert_eq!(Shelf::open(chip, [9; 4]).find(1), None);
    }

    #[test]
    fn a_power_cut_at_any_moment_leaves_the_older_page_or_the_newer_one() {
        let (old, new, other) = (page(1, 9000), page(2, 6001), page(3, 500));
        let full = 2 * SECTOR as usize + 6004 + HEAD;
        for power in (0..full + 40).step_by(37) {
            let chip = Chip::new(12);
            let mut shelf = Shelf::open(chip.clone(), OWNER);
            store(&mut shelf, 2, &other, 0);
            store(&mut shelf, 1, &old, 0);
            *chip.power.borrow_mut() = power;
            let step = store(&mut shelf, 1, &new, 1);
            *chip.power.borrow_mut() = usize::MAX;
            let mut again = Shelf::open(chip, OWNER);
            let right = if step == Step::Stored { &new } else { &old };
            assert_eq!(read(&mut again, 1).as_ref(), Some(right), "{power}");
            assert_eq!(read(&mut again, 2).as_ref(), Some(&other));
            assert_eq!(store(&mut again, 1, &new, 2), Step::Stored);
            assert_eq!(read(&mut again, 1).as_ref(), Some(&new));
        }
    }

    #[test]
    fn a_page_that_was_damaged_later_makes_room_for_the_one_before() {
        let chip = Chip::new(32);
        let mut shelf = Shelf::open(chip.clone(), OWNER);
        (0..3).for_each(|number| {
            store(&mut shelf, 1, &page(number, 5000), number);
        });
        let newest = shelf.find(1).unwrap();
        chip.bytes.borrow_mut()[newest.at as usize + 3000] ^= 4;
        assert_eq!(
            read(&mut Shelf::open(chip.clone(), OWNER), 1),
            Some(page(1, 5000))
        );
        chip.bytes.borrow_mut()[newest.at as usize + 9] ^= 4;
        assert_eq!(read(&mut Shelf::open(chip, OWNER), 1), Some(page(1, 5000)));
    }

    #[test]
    fn an_emptied_place_stays_empty() {
        let chip = Chip::new(16);
        let mut shelf = Shelf::open(chip.clone(), OWNER);
        store(&mut shelf, 2, &page(0, 100), 0);
        assert_eq!(shelf.begin(2, [0; 8], 0, 1, Zone::default()), Step::Stored);
        (0..40).for_each(|number| {
            store(&mut shelf, 1, &page(number, 5000), number);
        });
        assert_eq!(shelf.find(2), None);
        assert_eq!(Shelf::open(chip, OWNER).find(2), None);
    }

    #[test]
    fn every_sector_wears_the_same_and_no_page_is_lost() {
        let chip = Chip::new(300);
        let mut shelf = Shelf::open(chip.clone(), OWNER);
        store(&mut shelf, 3, &page(9, 20_000), 0);
        let largest = 11 * 32_800;
        for number in 0..400 {
            let size = if number % 9 == 0 { largest } else { 15_000 };
            assert_eq!(store(&mut shelf, 1, &page(number, size), 0), Step::Stored);
            assert_eq!(store(&mut shelf, 2, &page(number, 9000), 0), Step::Stored);
        }
        assert_eq!(read(&mut shelf, 3), Some(page(9, 20_000)));
        let erased = chip.erased.borrow();
        let most = *erased.iter().max().unwrap();
        let least_used = erased.iter().filter(|&&count| count * 2 < most).count();
        assert!(
            least_used < 300 / 5,
            "{least_used} sectors were spared, {most} times at most"
        );
    }

    #[test]
    fn refuses_what_does_not_fit_or_is_not_what_it_says() {
        let mut shelf = Shelf::open(Chip::new(4), OWNER);
        let zone = Zone::default();
        assert_eq!(shelf.begin(4, [0; 8], 1, 0, zone), Step::Failed);
        assert_eq!(shelf.begin(1, [0; 8], 5 * SECTOR, 0, zone), Step::Failed);
        assert_eq!(shelf.begin(1, [0; 8], u32::MAX, 0, zone), Step::Failed);
        assert_eq!(
            shelf.begin(1, [0; 8], 3, 0, zone),
            Step::Wants { at: 0, count: 3 }
        );
        assert_eq!(shelf.take(1, &[1; 3]), None);
        assert_eq!(shelf.take(0, &[1; 3]), Some(Step::Failed), "another name");
        assert_eq!(shelf.take(0, &[1; 3]), None);
        shelf.begin(1, [0; 8], 3, 0, zone);
        assert_eq!(shelf.take(0, &[1; 2]), Some(Step::Failed));
        assert_eq!(shelf.find(1), None);
    }
}
