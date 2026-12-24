use crate::{Gray, Push};

const PUSHES_PER_LEVEL: u8 = 2;
const PUSHES_TO_WHITE: u8 = 24;
const EVERY_PIXEL: u32 = 0x1111_1111;
const LEVELS_PER_STEP: u32 = 3;
const MOVED_BIT: u32 = 3;
const CLEANED_WHITE: Gray = Gray(10);
const CLEANED_BLACK: Gray = Gray(1);
const CLEANING_PUSHES: usize = 10;

/// Waveform rule in which a level means how far a pixel is from black.
///
/// Black and white are the same levels as in the chip's own modes. Two more levels stand for
/// black and white that get a pulse, after which they match pixels that never changed.
pub fn step(old: Gray, new: Gray, scan: usize) -> Push {
    let pulse = |first, second| match scan / CLEANING_PUSHES {
        0 => first,
        1 => second,
        _ => Push::Nothing,
    };
    match (old, new) {
        (Gray::WHITE, CLEANED_WHITE) => return pulse(Push::Black, Push::White),
        (Gray::BLACK, CLEANED_BLACK) => return pulse(Push::White, Push::Black),
        _ => {}
    }
    let (old, new) = (pushes(old), pushes(new));
    match scan < usize::from(old.abs_diff(new)) {
        true if new > old => Push::White,
        true => Push::Black,
        false => Push::Nothing,
    }
}

/// Returns the number of pushes that bring a black pixel to a level.
fn pushes(level: Gray) -> u8 {
    match level {
        CLEANED_WHITE => PUSHES_TO_WHITE,
        CLEANED_BLACK => 0,
        Gray(level) => (level * PUSHES_PER_LEVEL).min(PUSHES_TO_WHITE),
    }
}

/// Eight pixels that each are 0 to 4 steps away from black, and whether each has moved since it
/// was last cleaned.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Progress(u32);

impl Progress {
    pub const WHITE: Self = Self(4 * EVERY_PIXEL);
    pub const PUSHES_PER_STEP: u16 = 6;
    pub const PUSHES_TO_CLEAN: u16 = 2 * CLEANING_PUSHES as u16;

    /// * `white` - one bit per pixel, 1 to go towards white, the first pixel in the lowest bit
    ///
    /// Returns the pixels one step further.
    pub fn towards(self, white: u8) -> Self {
        let Self(state) = self;
        let white = spread(white);
        let up = white & !self.at_white();
        let down = !white & EVERY_PIXEL & !self.at_black();
        Self((state + up - down) | (up | down) << MOVED_BIT)
    }

    /// Returns the levels, four pixels per word, the first one in the highest bits.
    pub fn words(self) -> [u16; 2] {
        halves(self.levels())
    }

    /// Returns the levels like `words`, but with a pulse for pixels at rest that have moved.
    pub fn cleaning_words(self) -> [u16; 2] {
        let white = self.moved() & self.at_white();
        let black = self.moved() & self.at_black();
        let back_from_white = u32::from(Gray::WHITE.0 - CLEANED_WHITE.0);
        halves(self.levels() - white * back_from_white + black * u32::from(CLEANED_BLACK.0))
    }

    /// Returns the pixels after a cleaning.
    pub fn cleaned(self) -> Self {
        let at_rest = self.at_white() | self.at_black();
        Self(self.0 & !(at_rest << MOVED_BIT))
    }

    fn levels(self) -> u32 {
        ((self.0 & !(EVERY_PIXEL << MOVED_BIT)) + self.at_white()) * LEVELS_PER_STEP
    }

    fn at_white(self) -> u32 {
        self.0 >> 2 & EVERY_PIXEL
    }

    fn at_black(self) -> u32 {
        !(self.0 | self.0 >> 1 | self.0 >> 2) & EVERY_PIXEL
    }

    fn moved(self) -> u32 {
        self.0 >> MOVED_BIT & EVERY_PIXEL
    }
}

const fn halves(levels: u32) -> [u16; 2] {
    [(levels >> 16) as u16, levels as u16]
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
    fn only_pixels_that_moved_and_rest_are_cleaned() {
        let went_black_and_back = [0, 0, 0, 0, 1, 1, 1, 1];
        let once = went_black_and_back
            .iter()
            .fold(Progress::WHITE, |pixels, &bit| pixels.towards(0xFE | bit));
        assert_eq!(once.words(), Progress::WHITE.words());
        assert_eq!(once.cleaning_words(), [0xAFFF, 0xFFFF]);
        assert_eq!(once.cleaned(), Progress::WHITE);
        assert_eq!(
            Progress::WHITE.towards(0xFE).cleaning_words(),
            [0x9FFF, 0xFFFF]
        );
        let black = (0..4).fold(Progress::WHITE, |pixels, _| pixels.towards(0));
        assert_eq!(black.cleaning_words(), [0x1111, 0x1111]);
        assert_eq!(black.cleaned().cleaning_words(), [0, 0]);
    }

    #[test]
    fn cleaning_is_balanced_and_leaves_the_color_alone() {
        for (rest, cleaned) in [(15, 10), (0, 1)] {
            assert_eq!(net_pushes(rest, cleaned), 0);
            assert_eq!(net_pushes(cleaned, rest), 0);
            for step in [3, 9] {
                assert_eq!(net_pushes(cleaned, step), net_pushes(rest, step));
            }
        }
    }

    #[test]
    fn pixels_move_independently() {
        let words = Progress::WHITE.towards(0b1000_0001).words();
        assert_eq!(words, [0xF999, 0x999F]);
    }
}
