//! A page that the server packed, see `server/test/alone.test.ts`, on a screen that is alone.

use it8951::Area;
use protocol::{
    Contact, FromServer, Hand, Level, MAX_BITS, ToServer, Trouble,
    alone::{Action, Alone, Flash, Moment, Now, Order, SECTOR, Shelf, Zone},
};
use sha2::{Digest, Sha256};

const PAGE: &[u8] = include_bytes!("page.bin");
/// The same page for a screen that hangs upright, turned clockwise by 90 degrees.
const UPRIGHT: &[u8] = include_bytes!("upright.bin");
/// 2026-12-27 13:45:26 in UTC.
const NOW: Moment = 1_798_379_126;
const MIDNIGHT: Moment = 1_798_412_400;
const ROW: usize = 1872 / 8;

struct Memory(Vec<u8>);

impl Flash for Memory {
    fn size(&self) -> u32 {
        self.0.len() as u32
    }

    fn read(&mut self, at: u32, bytes: &mut [u8]) -> Option<()> {
        bytes.copy_from_slice(self.0.get(at as usize..at as usize + bytes.len())?);
        Some(())
    }

    fn erase(&mut self, at: u32) -> Option<()> {
        self.0
            .get_mut(at as usize..(at + SECTOR) as usize)?
            .fill(0xFF);
        Some(())
    }

    fn write(&mut self, at: u32, bytes: &[u8]) -> Option<()> {
        let cells = self.0.get_mut(at as usize..at as usize + bytes.len())?;
        cells
            .iter_mut()
            .zip(bytes)
            .for_each(|(cell, byte)| *cell &= byte);
        Some(())
    }
}

struct Glass(Vec<u8>);

impl Glass {
    /// Does all that is due; the page is only looked at when nothing more comes.
    fn settle(&mut self, alone: &mut Alone<Memory>, moment: Moment) {
        let mut bits = [0; MAX_BITS];
        let now = at(moment);
        while let Some(Order { action, area }) = alone.next(now, &mut bits) {
            if let Action::Show(_) = action {
                continue;
            }
            let (left, columns) = (usize::from(area.x / 8), usize::from(area.width / 8));
            for (y, line) in (area.y..area.y + area.height).zip(bits.chunks(columns)) {
                self.0[usize::from(y) * ROW + left..][..columns].copy_from_slice(line);
            }
        }
    }

    fn is_black(&self, x: usize, y: usize) -> bool {
        self.0[y * ROW + x / 8] & 0x80 >> (x % 8) == 0
    }

    /// Reads the clock: sign n has n + 1 black columns.
    fn clock(&self) -> String {
        let count = |place: usize| {
            (0..20)
                .filter(|x| self.is_black(200 + place * 20 + x, 120))
                .count()
        };
        let sign = |place| count(place).checked_sub(1).map(|sign| b"0123456789:"[sign]);
        (0..5).filter_map(sign).map(char::from).collect()
    }

    fn count(&self, area: Area) -> usize {
        (area.y..area.y + area.height)
            .flat_map(|y| (area.x..area.x + area.width).map(move |x| (x, y)))
            .filter(|&(x, y)| self.is_black(x.into(), y.into()))
            .count()
    }
}

fn at(moment: Moment) -> Now {
    Now {
        up: u64::from(moment - NOW),
        moment: Some(moment),
        battery: Level::Fine,
        trouble: Trouble::NoServer,
    }
}

/// A screen that got this page and then lost its server.
fn alone_with(page: &[u8]) -> Alone<Memory> {
    let flash = Memory(vec![0; 40 * SECTOR as usize]);
    let mut alone = Alone::new(Some(Shelf::open(flash, [0; 4])));
    let zone = Zone {
        minutes: 60,
        changes_at: 0,
        minutes_after: 60,
    };
    alone.hear(
        FromServer::Time {
            now: NOW,
            ms: 0,
            zone,
        },
        at(NOW),
    );
    let keep = FromServer::Keep {
        place: 1,
        name: Sha256::digest(page)[..8].try_into().unwrap(),
        size: page.len() as u32,
    };
    let mut answer = alone.hear(keep, at(NOW));
    while let Some(ToServer::WantsPage {
        at: from,
        count: count @ 1..,
    }) = answer
    {
        let data = &page[from as usize..][..count.into()];
        answer = alone.hear(FromServer::PagePart { at: from, data }, at(NOW));
    }
    alone.lose(at(NOW));
    alone
}

#[test]
fn a_page_of_the_server_goes_on_without_it() {
    let mut alone = alone_with(PAGE);
    let mut glass = Glass(vec![0xFF; ROW * 1404]);
    let words = Area {
        x: 656,
        y: 330,
        width: 32,
        height: 8,
    };
    let all = Area {
        x: 0,
        y: 96,
        width: 1872,
        height: 1308,
    };
    glass.settle(&mut alone, NOW);
    assert_eq!((glass.clock(), glass.count(words)), ("14:45".into(), 256));
    let signs = 40 * (2 + 5 + 11 + 5 + 6);
    assert_eq!(
        glass.count(all),
        160 * 160 + 256 + signs,
        "and nothing else"
    );
    glass.settle(&mut alone, NOW + 34);
    assert_eq!(glass.clock(), "14:46");
    let finger = Contact {
        id: 1,
        x: 200,
        y: 1200,
        size: 20,
    };
    alone.touch(&Hand::new([finger]), at(NOW + 34));
    glass.settle(&mut alone, NOW + 34);
    let over: Vec<_> = alone.glass().drawn.into_iter().rev().take(2).collect();
    let [tip, box_of_words] = over[..] else {
        panic!("{over:?}")
    };
    assert_eq!((box_of_words.y, tip.y + tip.height), (900, 1084));
    assert!(glass.is_black(200, 910), "at the button that lies on top");
    glass.settle(&mut alone, MIDNIGHT);
    assert_eq!((glass.clock(), glass.count(words)), ("00:00".into(), 0));
    assert!(glass.is_black(880, 880), "the rest of the page stays");
}

#[test]
fn a_page_that_hangs_upright_is_the_same_one_turned() {
    let (mut flat, mut upright) = (alone_with(PAGE), alone_with(UPRIGHT));
    let [mut one, mut other] = [(); 2].map(|()| Glass(vec![0xFF; ROW * 1404]));
    for moment in [NOW, NOW + 34, MIDNIGHT] {
        one.settle(&mut flat, moment);
        other.settle(&mut upright, moment);
        // The upper edge of the glass is for the signs of the screen itself, which do not turn.
        for (x, y) in (96..1000).flat_map(|y| (96..1300).map(move |x| (x, y))) {
            assert_eq!(one.is_black(x, y), other.is_black(1871 - y, x), "{x} {y}");
        }
    }
}
