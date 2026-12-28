use it8951::{Pushes, Scans, Steps, Still};

/// Everything that is tuned for one kind of glass.
pub struct Panel {
    pub width: u16,
    pub height: u16,
    /// Time to scan the whole glass once.
    pub scan_us: u32,
    /// Scans without a push at the end of a move, so that no voltage stays on the pixels.
    pub rest: u16,
    /// In °C, for when nobody knows the temperature. The numbers without a band are tuned for it.
    pub usual: f32,
    /// From cold to warm.
    pub bands: [Band; 14],
    /// How far outside its band the temperature has to be for another one, in °C.
    pub margin: f32,
    pub steps: Steps,
    pub still: Still,
}

/// Temperatures that need the same pushes, up to the next band.
#[derive(Clone, Copy)]
pub struct Band {
    /// In °C.
    pub from: f32,
    pub pushes: Pushes,
}

/// The ED103TC2 of the E1003.
///
/// The bands and their full pushes are those of the fast black and white mode in the flash of the
/// display chip, waveform `3M29T`. Going away for a third of that was judged by eye at 22 °C, and so
/// were 2 and 6 pushes for grays (docs/07). In other bands those are the same part of `full`.
pub const PANEL: Panel = Panel {
    width: 1872,
    height: 1404,
    scan_us: 11_750,
    rest: 2,
    usual: 22.0,
    bands: [
        band(0.0, 72, 24),
        band(3.0, 64, 21),
        band(6.0, 56, 18),
        band(9.0, 49, 16),
        band(12.0, 42, 14),
        band(15.0, 36, 12),
        band(18.0, 30, 10),
        band(21.0, 24, 8),
        band(24.0, 21, 7),
        band(27.0, 18, 6),
        band(30.0, 16, 5),
        band(33.0, 14, 4),
        band(38.0, 12, 4),
        band(43.0, 11, 3),
    ],
    margin: 0.5,
    steps: Steps {
        full: 24,
        half: 3,
        cleaning: 2,
    },
    still: Still {
        full: 24,
        to_gray: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 21],
    },
};

const fn band(from: f32, full: u8, away: u8) -> Band {
    Band {
        from,
        pushes: Pushes {
            full,
            away,
            gray: (full + 6) / 12,
        },
    }
}

impl Panel {
    /// * `celsius` - nothing if it cannot be measured
    /// * `in_use` - pushes that stay until the temperature is clearly outside their band
    pub fn pushes(&self, celsius: Option<f32>, in_use: Option<Pushes>) -> Pushes {
        let celsius = celsius.unwrap_or(self.usual);
        let is_near = |pushes: &Pushes| {
            [celsius - self.margin, celsius + self.margin]
                .map(|near| self.pushes_at(near))
                .contains(pushes)
        };
        in_use
            .filter(is_near)
            .unwrap_or_else(|| self.pushes_at(celsius))
    }

    /// Returns how long an engine has to run.
    ///
    /// * `count` - of the pushes
    pub fn scans(&self, count: u8) -> Scans {
        Scans::new(self.length(count)).expect("fewer than 256 pushes")
    }

    /// Returns nearly the time an engine needs.
    pub fn time_us(&self, count: u8) -> u32 {
        u32::from(self.length(count)) * self.scan_us
    }

    /// Returns the number of scans with their rest.
    pub fn length(&self, count: u8) -> u16 {
        u16::from(count) + self.rest
    }

    fn pushes_at(&self, celsius: f32) -> Pushes {
        let [coldest, ..] = self.bands;
        self.bands
            .into_iter()
            .rfind(|band| band.from <= celsius)
            .unwrap_or(coldest)
            .pushes
    }

    /// Returns whole °C for the display chip, which would take far too long when told less than
    /// the coldest band.
    pub fn told(&self, celsius: Option<f32>) -> u16 {
        let [coldest, .., warmest] = self.bands;
        celsius
            .unwrap_or(self.usual)
            .clamp(coldest.from, warmest.from) as u16
    }
}
