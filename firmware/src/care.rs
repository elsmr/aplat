//! What the program `traces` does to white and black, next to what the live page does.

use it8951::{Gray, Push, Pushes, plain};

const THERE_AND_BACK: usize = 2;

/// Way to treat pixels, each with a black and a white of its own, so that one table has them all.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Care {
    /// Moves only what changes, like the live page.
    Change,
    /// Takes the rest a part of the way and back, like the live page two seconds after a change.
    Refresh,
    /// Takes the rest all the way and back, like the mode for grays of the display chip.
    AllTheWay,
    /// Takes the rest one push away and back, twice.
    Gentle,
    /// Moves only what changes, and what became white then gets the part of the way of `Refresh`.
    LongTail,
    /// Moves only what changes, and what became white then gets what `Gentle` does.
    ShortTail,
}

impl Care {
    pub const ALL: [Self; 6] = [
        Self::Change,
        Self::Refresh,
        Self::AllTheWay,
        Self::Gentle,
        Self::LongTail,
        Self::ShortTail,
    ];

    /// Returns the levels that mean black and white.
    pub fn levels(self) -> [Gray; 2] {
        [self as u8, Gray::WHITE.level() - self as u8]
            .map(|level| Gray::new(level).expect("fewer than 8 ways"))
    }

    /// Returns after how many scans every pixel is done.
    pub fn length(self, Pushes { full, away, .. }: Pushes) -> u16 {
        let (full, away) = (u16::from(full), u16::from(away));
        match self {
            Self::Change | Self::Refresh | Self::Gentle => full,
            Self::AllTheWay => 2 * full,
            Self::LongTail => full + 2 * away,
            Self::ShortTail => full + 2 * THERE_AND_BACK as u16,
        }
    }

    fn of(level: Gray) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|care| care.levels().contains(&level))
    }
}

/// Waveform rule in which the new level says how to treat the pixel.
pub fn rule(pushes: Pushes) -> impl Fn(Gray, Gray, usize) -> Push + Copy {
    let full = usize::from(pushes.full);
    let all_the_way = Pushes {
        away: pushes.full,
        ..pushes
    };
    move |old, new, scan| {
        let (from, to) = (color(old), color(new));
        let became_white = from != to && to == Gray::WHITE && scan >= full;
        match Care::of(new) {
            Some(Care::Refresh) => refresh(pushes)(from, to, scan),
            Some(Care::AllTheWay) => refresh(all_the_way)(from, to, scan),
            Some(Care::Gentle) if from == to => gentle(to, scan),
            Some(Care::LongTail) if became_white => refresh(pushes)(to, to, scan - full),
            Some(Care::ShortTail) if became_white => gentle(to, scan - full),
            Some(_) => plain(pushes)(from, to, scan),
            None => Push::Nothing,
        }
    }
}

fn gentle(color: Gray, scan: usize) -> Push {
    match (color, scan % 2) {
        _ if scan >= 2 * THERE_AND_BACK => Push::Nothing,
        (Gray::BLACK, 0) | (Gray::WHITE, 1) => Push::White,
        _ => Push::Black,
    }
}

fn color(level: Gray) -> Gray {
    if level.level() * 2 > Gray::WHITE.level() {
        Gray::WHITE
    } else {
        Gray::BLACK
    }
}

/// Waveform rule for black and white that also moves pixels that stay the same, against traces.
///
/// Those go a part of the way to the other color and back. Only for now and then: 50 times in a row
/// cannot be seen, 200 times make white darker.
pub fn refresh(Pushes { full, away, .. }: Pushes) -> impl Fn(Gray, Gray, usize) -> Push + Copy {
    let (full, away) = (usize::from(full), usize::from(away));
    move |old, new, scan| {
        let (there, back) = match new {
            Gray::BLACK => (Push::Black, Push::White),
            Gray::WHITE => (Push::White, Push::Black),
            _ => return Push::Nothing,
        };
        match old {
            Gray::BLACK | Gray::WHITE if old != new && scan < full => there,
            _ if old == new && scan < away => back,
            _ if old == new && scan < 2 * away => there,
            _ => Push::Nothing,
        }
    }
}
