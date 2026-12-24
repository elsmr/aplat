#![cfg_attr(not(test), no_std)]
#![forbid(unsafe_code)]

use core::ops::{BitAnd, BitOr, BitXor, Not};

/// One bit for each of many pixels.
pub trait Lanes:
    Copy
    + Default
    + PartialEq
    + BitAnd<Output = Self>
    + BitOr<Output = Self>
    + BitXor<Output = Self>
    + Not<Output = Self>
{
}

impl<T> Lanes for T where
    T: Copy
        + Default
        + PartialEq
        + BitAnd<Output = T>
        + BitOr<Output = T>
        + BitXor<Output = T>
        + Not<Output = T>
{
}

/// Number of scans a pixel is pushed after it changes, from 1 to 7.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Scans(u8);

impl Scans {
    pub const fn new(count: u8) -> Option<Self> {
        match count {
            1..=7 => Some(Self(count)),
            _ => None,
        }
    }

    fn has_bit(self, bit: usize) -> bool {
        self.0 >> bit & 1 == 1
    }
}

/// Pixels to push this scan.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Push<L> {
    pub black: L,
    pub white: L,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Pixels<L> {
    white: L,
    scans_left: [L; 3],
}

impl<L: Lanes> Pixels<L> {
    /// * `white` - pixels that are white and at rest
    pub fn at_rest(white: L) -> Self {
        Self {
            white,
            scans_left: [L::default(); 3],
        }
    }

    /// Returns whether scanning with the same target would push nothing.
    pub fn is_settled(&self, target: L) -> bool {
        self.white == target && self.scans_left == [L::default(); 3]
    }

    /// * `target` - pixels that should become white; the others become black
    ///
    /// Returns the pixels after one scan, and what to push during it.
    pub fn scan(self, target: L, scans: Scans) -> (Self, Push<L>) {
        let changed = self.white ^ target;
        let started = |bit: usize| {
            let restart = if scans.has_bit(bit) {
                changed
            } else {
                L::default()
            };
            self.scans_left[bit] & !changed | restart
        };
        let [ones, twos, fours] = [started(0), started(1), started(2)];
        let active = ones | twos | fours;
        let borrow_twos = active & !ones;
        let borrow_fours = borrow_twos & !twos;
        (
            Self {
                white: target,
                scans_left: [ones ^ active, twos ^ borrow_twos, fours ^ borrow_fours],
            },
            Push {
                black: active & !target,
                white: active & target,
            },
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn random_targets(seed: u32) -> impl Iterator<Item = u32> {
        core::iter::successors(Some(seed), |&x| {
            let x = x ^ x << 13;
            let x = x ^ x >> 17;
            Some(x ^ x << 5)
        })
    }

    #[test]
    fn matches_a_plain_counter_per_pixel() {
        for scans in 1..=7 {
            let mut pixels = Pixels::at_rest(u32::MAX);
            let mut plain = [(true, 0); 32];
            for (i, random) in random_targets(7).take(3000).enumerate() {
                let target = if i % 5 == 0 { random } else { pixels.white };
                let (next, push) = pixels.scan(target, Scans::new(scans).unwrap());
                pixels = next;
                for (bit, (white, left)) in plain.iter_mut().enumerate() {
                    let wanted = target >> bit & 1 == 1;
                    if wanted != *white {
                        (*white, *left) = (wanted, scans);
                    }
                    let pushed = (push.black >> bit & 1 == 1, push.white >> bit & 1 == 1);
                    assert_eq!(pushed, (*left > 0 && !wanted, *left > 0 && wanted));
                    *left = left.saturating_sub(1);
                }
            }
        }
    }

    #[test]
    fn settles_after_the_given_number_of_scans() {
        let scans = Scans::new(4).unwrap();
        let start = Pixels::at_rest(u128::MAX);
        let after = |count| (0..count).fold(start, |pixels, _| pixels.scan(0, scans).0);
        assert!(!after(3).is_settled(0));
        assert!(after(4).is_settled(0));
    }
}
