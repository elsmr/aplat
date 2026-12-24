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
pub struct Gray(u8);

impl Gray {
    pub const BLACK: Self = Self(0);
    pub const WHITE: Self = Self(15);

    pub const fn new(level: u8) -> Option<Self> {
        match level {
            0..=15 => Some(Self(level)),
            _ => None,
        }
    }

    pub(crate) const fn pair(self) -> u8 {
        self.0 << 4 | self.0
    }
}
