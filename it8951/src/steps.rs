use crate::{Gray, Push};

const PUSHES_PER_LEVEL: u8 = 2;
const PUSHES_TO_WHITE: u8 = 24;
/// Level that `quick_step` uses for white with a short pulse, and for the step before white.
const QUICK_CLEANED_WHITE: Gray = Gray(13);
const QUICK_LAST_STEP: Gray = Gray(10);
const QUICK_LAST_STEP_PUSHES: u8 = 20;
const EVERY_PIXEL: u32 = 0x1111_1111;
const LEVELS_TO_WHITE: u32 = 12;
const MOVED_BIT: u32 = 3;
const CLEANED_WHITE: Gray = Gray(10);
const DEEP_CLEANED_WHITE: Gray = Gray(12);
const DEEP_CLEANING_PUSHES: usize = 10;
/// Half gray, for pixels that come from black and from white.
const HALF_FROM_BLACK: Gray = Gray(14);
const HALF_FROM_WHITE: Gray = Gray(13);
const PUSHES_TO_HALF: u8 = 3;
const CLEANING: [Push; 4] = [Push::Black, Push::White, Push::Black, Push::White];

/// Waveform rule in which a level means how far a pixel is from black.
///
/// Black and white are the same levels as in the chip's own modes. Two more levels stand for
/// white that gets a short or a long pulse, after which it matches white that never changed.
pub fn step(old: Gray, new: Gray, scan: usize) -> Push {
    drive(old, new, scan, CLEANED_WHITE, pushes)
}

/// Waveform rule like `step`, for six short steps between black and white instead of four.
pub fn quick_step(old: Gray, new: Gray, scan: usize) -> Push {
    drive(old, new, scan, QUICK_CLEANED_WHITE, |level| match level {
        QUICK_LAST_STEP => QUICK_LAST_STEP_PUSHES,
        QUICK_CLEANED_WHITE => PUSHES_TO_WHITE,
        level => pushes(level),
    })
}

fn drive(old: Gray, new: Gray, scan: usize, cleaned: Gray, pushes: fn(Gray) -> u8) -> Push {
    if (old, new) == (Gray::WHITE, cleaned) {
        return CLEANING.get(scan).copied().unwrap_or(Push::Nothing);
    }
    if (old, new) == (Gray::WHITE, DEEP_CLEANED_WHITE) {
        return match scan / DEEP_CLEANING_PUSHES {
            0 => Push::Black,
            1 => Push::White,
            _ => Push::Nothing,
        };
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
        CLEANED_WHITE | DEEP_CLEANED_WHITE => PUSHES_TO_WHITE,
        HALF_FROM_BLACK => PUSHES_TO_HALF,
        HALF_FROM_WHITE => PUSHES_TO_WHITE - PUSHES_TO_HALF,
        Gray(level) => (level * PUSHES_PER_LEVEL).min(PUSHES_TO_WHITE),
    }
}

/// Eight pixels that each are some steps away from black, and whether each has moved since it was
/// last cleaned.
///
/// * `STEPS` - from black to white: 4 for the table of `step`, 6 for that of `quick_step`
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Progress<const STEPS: u32>(u32);

/// Length of an update that gives white the long pulse.
pub const PUSHES_TO_CLEAN_DEEPLY: u16 = 2 * DEEP_CLEANING_PUSHES as u16;

impl<const STEPS: u32> Progress<STEPS> {
    pub const WHITE: Self = Self(STEPS * EVERY_PIXEL);
    pub const PUSHES_PER_STEP: u16 = PUSHES_TO_WHITE as u16 / STEPS as u16;
    const CLEANED: Gray = match STEPS {
        6 => QUICK_CLEANED_WHITE,
        _ => CLEANED_WHITE,
    };
    pub const PUSHES_TO_CLEAN: u16 = CLEANING.len() as u16;

    /// * `white` - one bit per pixel, 1 to go towards white, the first pixel in the lowest bit
    ///
    /// Returns the pixels one step further.
    pub fn towards(self, white: u8) -> Self {
        let white = spread(white);
        let up = white & !self.at_white();
        let down = !white & EVERY_PIXEL & !self.at_black();
        Self((self.0 + up - down) | (up | down) << MOVED_BIT)
    }

    /// Returns the levels like `words`, but with a pulse for white pixels that have moved.
    pub fn cleaning_words(self) -> [u16; 2] {
        let white = self.moved() & self.at_white();
        halves(self.levels() - white * u32::from(Gray::WHITE.0 - Self::CLEANED.0))
    }

    /// Returns the pixels after a cleaning.
    pub fn cleaned(self) -> Self {
        Self(self.0 & !(self.at_white() << MOVED_BIT))
    }

    fn levels(self) -> u32 {
        let past_last_step = u32::from(Gray::WHITE.0) - LEVELS_TO_WHITE;
        (self.0 & !(EVERY_PIXEL << MOVED_BIT)) * (LEVELS_TO_WHITE / STEPS)
            + self.at_white() * past_last_step
    }

    fn at_white(self) -> u32 {
        match STEPS {
            6 => self.0 >> 2 & self.0 >> 1 & EVERY_PIXEL,
            _ => self.0 >> 2 & EVERY_PIXEL,
        }
    }

    fn at_black(self) -> u32 {
        !(self.0 | self.0 >> 1 | self.0 >> 2) & EVERY_PIXEL
    }

    fn moved(self) -> u32 {
        self.0 >> MOVED_BIT & EVERY_PIXEL
    }
}

/// Eight pixels of a picture that moves in steps.
pub trait Cell: Copy + PartialEq + From<u32> + Into<u32> {
    const WHITE: Self;

    /// Returns the levels, four pixels per word, the first one in the highest bits.
    fn words(self) -> [u16; 2];
}

impl<const STEPS: u32> Cell for Progress<STEPS> {
    const WHITE: Self = Self::WHITE;

    fn words(self) -> [u16; 2] {
        halves(self.levels())
    }
}

impl<const STEPS: u32> From<u32> for Progress<STEPS> {
    fn from(state: u32) -> Self {
        Self(state)
    }
}

impl<const STEPS: u32> From<Progress<STEPS>> for u32 {
    fn from(Progress(state): Progress<STEPS>) -> Self {
        state
    }
}

impl From<u32> for Levels {
    fn from(levels: u32) -> Self {
        Self(levels)
    }
}

impl From<Levels> for u32 {
    fn from(Levels(levels): Levels) -> Self {
        levels
    }
}

/// Levels of eight pixels that were planned beforehand, the first one in the highest bits.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Levels(pub u32);

impl Cell for Levels {
    const WHITE: Self = Self(u32::MAX);

    fn words(self) -> [u16; 2] {
        halves(self.0)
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

    type Progress = super::Progress<4>;

    fn net_pushes(from: u16, to: u16) -> i32 {
        net_pushes_with(step, from, to)
    }

    fn net_pushes_with(rule: fn(Gray, Gray, usize) -> Push, from: u16, to: u16) -> i32 {
        let gray = |level| Gray::new(level as u8).unwrap();
        (0..26)
            .map(|scan| match rule(gray(from), gray(to), scan) {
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
    fn six_quick_steps_take_four_pushes_each() {
        let path: Vec<u16> = (0..7)
            .scan(super::Progress::<6>::WHITE, |pixels, _| {
                let before = pixels.words()[0] >> 12;
                *pixels = pixels.towards(0);
                Some(before)
            })
            .collect();
        assert_eq!(path, [15, 10, 8, 6, 4, 2, 0]);
        let net = |from, to| net_pushes_with(quick_step, from, to);
        assert!(
            path.windows(2)
                .all(|w| net(w[0], w[1]) == -4 && net(w[1], w[0]) == 4)
        );
        let back = (0..12).fold(super::Progress::<6>::WHITE, |pixels, i| {
            pixels.towards(if i < 6 { 0 } else { 0xFF })
        });
        assert_eq!(back.cleaning_words(), [0xDDDD, 0xDDDD]);
        assert_eq!((net(15, 13), net(13, 15), net(13, 10)), (0, 0, -4));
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
    fn only_white_pixels_that_moved_are_cleaned() {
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
    }

    #[test]
    fn cleaning_is_balanced_and_leaves_the_color_alone() {
        assert_eq!(net_pushes(15, 10), 0);
        assert_eq!(net_pushes(10, 15), 0);
        assert_eq!(net_pushes(15, 12), 0);
        assert_eq!(net_pushes(12, 15), 0);
        for step in [0, 3, 9] {
            assert_eq!(net_pushes(10, step), net_pushes(15, step));
            assert_eq!(net_pushes(12, step), net_pushes(15, step));
        }
    }

    #[test]
    fn grays_take_few_pushes_from_the_nearest_end() {
        assert_eq!([1, 14, 3].map(|gray| net_pushes(0, gray)), [2, 3, 6]);
        assert_eq!([11, 13, 9].map(|gray| net_pushes(15, gray)), [-2, -3, -6]);
        assert_eq!(net_pushes(14, 3) + net_pushes(3, 0), -3);
    }

    #[test]
    fn pixels_move_independently() {
        let words = Progress::WHITE.towards(0b1000_0001).words();
        assert_eq!(words, [0xF999, 0x999F]);
    }
}
