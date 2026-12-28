/// Rectangle in the chip's own coordinates.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Area {
    pub x: u16,
    pub y: u16,
    pub width: u16,
    pub height: u16,
}

impl Area {
    /// * `width` - of each strip; the last one is narrower if it does not fit
    ///
    /// Returns strips from left to right that together cover the area.
    pub fn strips(self, width: u16) -> impl Iterator<Item = Self> {
        (0..self.width).step_by(width.into()).map(move |done| Self {
            x: self.x + done,
            width: width.min(self.width - done),
            ..self
        })
    }

    /// Returns whether the areas share a pixel.
    pub fn overlaps(self, other: Self) -> bool {
        let meet = |from: u16, size: u16, other_from: u16, other_size: u16| {
            u32::from(from) < u32::from(other_from) + u32::from(other_size)
                && u32::from(other_from) < u32::from(from) + u32::from(size)
        };
        meet(self.x, self.width, other.x, other.width)
            && meet(self.y, self.height, other.y, other.height)
    }

    /// Returns whether all of the other area is in this one.
    pub(crate) fn covers(self, other: Self) -> bool {
        self.around(other) == self
    }

    /// Returns the smallest area with both in it.
    pub(crate) fn around(self, other: Self) -> Self {
        let (x, y) = (self.x.min(other.x), self.y.min(other.y));
        Self {
            x,
            y,
            width: (self.x + self.width).max(other.x + other.width) - x,
            height: (self.y + self.height).max(other.y + other.height) - y,
        }
    }

    pub(crate) const fn words(self) -> [u16; 4] {
        [self.x, self.y, self.width, self.height]
    }
}

/// Way of moving the ink. The E1003's waveform, `3M29T`, has only these three.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u16)]
pub enum Mode {
    Init = 0,
    Du = 1,
    Gc16 = 2,
}

/// Brightness from 0, black, to 15, white.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Gray(pub(crate) u8);

impl Gray {
    pub const BLACK: Self = Self(0);
    pub const WHITE: Self = Self(15);

    pub const fn new(level: u8) -> Option<Self> {
        match level {
            0..=15 => Some(Self(level)),
            _ => None,
        }
    }

    pub const fn level(self) -> u8 {
        self.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn neighbours_do_not_overlap() {
        let area = |x, y| Area {
            x,
            y,
            width: 16,
            height: 10,
        };
        let middle = area(16, 10);
        assert!(middle.overlaps(middle) && middle.overlaps(area(31, 19)));
        assert!(area(1, 1).overlaps(middle));
        assert!(
            ![area(0, 10), area(32, 10), area(16, 0), area(16, 20)]
                .iter()
                .any(|&other| middle.overlaps(other))
        );
    }
}
