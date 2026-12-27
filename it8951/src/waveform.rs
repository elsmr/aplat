use crate::{Controller, Gray, Link, Register};

const TABLE_ADDRESS: Register = Register(0x1110);
const BYTES_PER_SCAN: usize = 64;
const LEVELS: usize = 16;

/// What the panel does to a pixel during one scan.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Push {
    Nothing = 0,
    Black = 1,
    White = 2,
}

/// * `scans` - length of the table
/// * `rule` - told the old level, the new level and the scan, counted from 0
///
/// Returns the table as the chip stores it.
pub fn table(
    scans: usize,
    rule: impl Fn(Gray, Gray, usize) -> Push,
) -> impl ExactSizeIterator<Item = u16> {
    let byte = move |scan: usize, index: usize| {
        (0..4).fold(0, |byte, pixel| {
            let entry = index * 4 + pixel;
            let old = Gray((entry / LEVELS) as u8);
            let new = Gray((LEVELS - 1 - entry % LEVELS) as u8);
            byte | (rule(old, new, scan) as u8) << (2 * pixel)
        })
    };
    (0..scans * BYTES_PER_SCAN / 2).map(move |word| {
        let (scan, index) = (word * 2 / BYTES_PER_SCAN, word * 2 % BYTES_PER_SCAN);
        u16::from_le_bytes([byte(scan, index), byte(scan, index + 1)])
    })
}

/// How often a pixel is pushed, for one panel at one temperature.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pushes {
    /// From black to white, or back.
    pub full: u8,
    /// Away from a color that stays, and as many back; at most half of `full`.
    pub away: u8,
}

/// Waveform rule for black and white that moves only pixels that change.
pub fn plain(Pushes { full, .. }: Pushes) -> impl Fn(Gray, Gray, usize) -> Push + Copy {
    move |old, new, scan| match (old, new) {
        (Gray::BLACK, Gray::WHITE) if scan < full.into() => Push::White,
        (Gray::WHITE, Gray::BLACK) if scan < full.into() => Push::Black,
        _ => Push::Nothing,
    }
}

/// Waveform rule for black and white that also moves pixels that stay the same, against traces.
///
/// Those go a part of the way to the other color and back. Only for now and then: 50 times in a row
/// cannot be seen, 200 times make white darker.
pub fn refresh(Pushes { full, away }: Pushes) -> impl Fn(Gray, Gray, usize) -> Push + Copy {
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

/// Black and white for pixels that get a refresh, in a table that does both.
pub const REFRESHED: [Gray; 2] = [Gray(1), Gray(14)];

/// Waveform rule that follows `refresh` for the levels of `REFRESHED`, and `plain` for black and
/// white, so that both can run at the same time.
pub fn plain_or_refresh(pushes: Pushes) -> impl Fn(Gray, Gray, usize) -> Push + Copy {
    let (plain, refresh) = (plain(pushes), refresh(pushes));
    move |old, new, scan| match (color(old), color(new)) {
        (Some(from), Some(to)) if REFRESHED.contains(&new) => refresh(from, to, scan),
        (Some(from), Some(to)) => plain(from, to, scan),
        _ => Push::Nothing,
    }
}

fn color(level: Gray) -> Option<Gray> {
    let [black, white] = REFRESHED;
    match level {
        Gray::BLACK | Gray::WHITE => Some(level),
        _ if level == black => Some(Gray::BLACK),
        _ if level == white => Some(Gray::WHITE),
        _ => None,
    }
}

impl<L: Link> Controller<L> {
    /// Returns where the table is that the engines follow.
    pub fn table_address(&mut self) -> Result<u32, L::Error> {
        let Register(low) = TABLE_ADDRESS;
        let low_half = self.register(TABLE_ADDRESS)?;
        let high_half = self.register(Register(low + 2))?;
        Ok(u32::from(high_half) << 16 | u32::from(low_half))
    }

    /// Makes the engines follow another table; all of them have to be idle.
    ///
    /// * `address` - of a table in the chip's memory
    pub fn follow_table(&mut self, address: u32) -> Result<(), L::Error> {
        self.set_registers(TABLE_ADDRESS, &[address as u16, (address >> 16) as u16])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_transitions_like_the_table_in_the_chip() {
        let words: Vec<u16> = table(26, plain(Pushes { full: 24, away: 8 })).collect();
        let first_scan: Vec<u8> = words[..32].iter().flat_map(|w| w.to_le_bytes()).collect();
        assert_eq!(words.len(), 26 * 32);
        assert_eq!((first_scan[0], first_scan[63]), (0x02, 0x40));
        assert!(first_scan[1..63].iter().all(|&byte| byte == 0));
        assert!(words[24 * 32..].iter().all(|&word| word == 0));
    }
}
