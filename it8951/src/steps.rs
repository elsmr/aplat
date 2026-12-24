use crate::{Gray, Push};

const PUSHES_PER_LEVEL: u8 = 2;
const PUSHES_TO_WHITE: u8 = 24;
const EVERY_PIXEL: u32 = 0x1111_1111;
const LEVELS_PER_STEP: u32 = 3;

/// Waveform rule in which a level means how far a pixel is from black.
///
/// Black and white are the same levels as in the chip's own modes.
pub fn step(old: Gray, new: Gray, scan: usize) -> Push {
    let (old, new) = (pushes(old), pushes(new));
    match scan < usize::from(old.abs_diff(new)) {
        true if new > old => Push::White,
        true => Push::Black,
        false => Push::Nothing,
    }
}

/// Returns the number of pushes that bring a black pixel to a level.
fn pushes(level: Gray) -> u8 {
    (level.level() * PUSHES_PER_LEVEL).min(PUSHES_TO_WHITE)
}

/// Eight pixels that each are 0 to 4 steps away from black.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Progress(u32);

impl Progress {
    pub const WHITE: Self = Self(4 * EVERY_PIXEL);
    pub const STEPS: usize = 4;
    pub const PUSHES_PER_STEP: u16 = 6;

    /// * `white` - one bit per pixel, 1 to go towards white, the first pixel in the lowest bit
    ///
    /// Returns the pixels one step further.
    pub fn towards(self, white: u8) -> Self {
        let Self(steps) = self;
        let white = spread(white);
        let at_white = steps >> 2 & EVERY_PIXEL;
        let at_black = !(steps | steps >> 1 | steps >> 2) & EVERY_PIXEL;
        Self(steps + (white & !at_white) - (!white & EVERY_PIXEL & !at_black))
    }

    /// Returns the levels, four pixels per word, the first one in the highest bits.
    pub fn words(self) -> [u16; 2] {
        let Self(steps) = self;
        let at_white = steps >> 2 & EVERY_PIXEL;
        let levels = (steps + at_white) * LEVELS_PER_STEP;
        [(levels >> 16) as u16, levels as u16]
    }
}

/// Returns bit 0 in the highest four bits, bit 7 in the lowest four.
const fn spread(bits: u8) -> u32 {
    const TABLE: [u32; 256] = {
        let mut table = [0; 256];
        let mut value = 0;
        while value < 256 {
            let mut bit = 0;
            while bit < 8 {
                table[value] |= (value as u32 >> bit & 1) << (28 - 4 * bit);
                bit += 1;
            }
            value += 1;
        }
        table
    };
    TABLE[bits as usize]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn net_pushes(from: u16, to: u16) -> i32 {
        let gray = |level| Gray::new(level as u8).unwrap();
        (0..26)
            .map(|scan| match step(gray(from), gray(to), scan) {
                Push::White => 1,
                Push::Black => -1,
                Push::Nothing => 0,
            })
            .sum()
    }

    fn first_level(pixels: Progress) -> u16 {
        pixels.words()[0] >> 12
    }

    #[test]
    fn four_steps_go_all_the_way_and_then_stop() {
        let steps: Vec<u16> = (0..6)
            .scan(Progress::WHITE, |pixels, _| {
                *pixels = pixels.towards(0);
                Some(first_level(*pixels))
            })
            .collect();
        assert_eq!(steps, [9, 6, 3, 0, 0, 0]);
    }

    #[test]
    fn any_wandering_that_returns_is_balanced() {
        let targets = [0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1];
        let levels: Vec<u16> = targets
            .iter()
            .scan(Progress::WHITE, |pixels, &white| {
                *pixels = pixels.towards(white);
                Some(first_level(*pixels))
            })
            .collect();
        let path = [&[15], &levels[..]].concat();
        assert_eq!(path.last(), Some(&15));
        assert_eq!(
            path.windows(2).map(|w| net_pushes(w[0], w[1])).sum::<i32>(),
            0
        );
        assert!(path.windows(2).all(|w| net_pushes(w[0], w[1]).abs() <= 6));
    }

    #[test]
    fn pixels_move_independently() {
        let words = Progress::WHITE.towards(0b1000_0001).words();
        assert_eq!(words, [0xF999, 0x999F]);
    }
}
