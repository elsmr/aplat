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

const FULL: usize = 24;
const AWAY: usize = 8;

/// Waveform rule for black and white that also moves pixels that stay the same, against traces.
///
/// Those go a third of the way to the other color and back.
pub fn refresh(old: Gray, new: Gray, scan: usize) -> Push {
    let (there, back) = match new {
        Gray::BLACK => (Push::Black, Push::White),
        Gray::WHITE => (Push::White, Push::Black),
        _ => return Push::Nothing,
    };
    match old {
        Gray::BLACK | Gray::WHITE if old != new && scan < FULL => there,
        _ if old == new && scan < AWAY => back,
        _ if old == new && scan < 2 * AWAY => there,
        _ => Push::Nothing,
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

    fn fast_black_and_white(old: Gray, new: Gray, scan: usize) -> Push {
        match (old, new) {
            (Gray::BLACK, Gray::WHITE) if scan < 24 => Push::White,
            (Gray::WHITE, Gray::BLACK) if scan < 24 => Push::Black,
            _ => Push::Nothing,
        }
    }

    #[test]
    fn places_transitions_like_the_table_in_the_chip() {
        let words: Vec<u16> = table(26, fast_black_and_white).collect();
        let first_scan: Vec<u8> = words[..32].iter().flat_map(|w| w.to_le_bytes()).collect();
        assert_eq!(words.len(), 26 * 32);
        assert_eq!((first_scan[0], first_scan[63]), (0x02, 0x40));
        assert!(first_scan[1..63].iter().all(|&byte| byte == 0));
        assert!(words[24 * 32..].iter().all(|&word| word == 0));
    }

    #[test]
    fn refreshing_is_balanced() {
        let net = |old, new| -> i32 {
            (0..26)
                .map(|scan| match refresh(old, new, scan) {
                    Push::White => 1,
                    Push::Black => -1,
                    Push::Nothing => 0,
                })
                .sum()
        };
        assert_eq!(net(Gray::WHITE, Gray::WHITE), 0);
        assert_eq!(net(Gray::BLACK, Gray::BLACK), 0);
        assert_eq!(net(Gray::BLACK, Gray::WHITE), 24);
        assert_eq!(net(Gray::WHITE, Gray::BLACK), -24);
        assert_eq!(refresh(Gray::WHITE, Gray::WHITE, 15), Push::White);
    }
}
