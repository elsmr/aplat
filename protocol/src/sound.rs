//! What the buzzer plays. It is a coil without a tone of its own: every push of current moves its
//! plate once. It is loudest near 2700 Hz, and softer the shorter the pushes are.
//! <https://datasheet.lcsc.com/datasheet/pdf/429a3f1176f34fa8b02d5f08c113d47d.pdf>

/// `count` pushes of `on_us`, one every `period_us`. Silence if `on_us` is 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Note {
    pub on_us: u16,
    pub period_us: u16,
    pub count: u16,
}

impl Note {
    /// * `on_percent` - 50 is loudest
    const fn tone(hz: u32, on_percent: u32, ms: u32) -> Self {
        let period_us = 1_000_000 / hz;
        Self {
            on_us: (period_us * on_percent / 100) as u16,
            period_us: period_us as u16,
            count: (ms * 1000 / period_us) as u16,
        }
    }

    const fn silence(ms: u16) -> Self {
        Self {
            on_us: 0,
            period_us: 1000,
            count: ms,
        }
    }

    const fn pushes(count: u16, on_us: u16, period_us: u16) -> Self {
        Self {
            on_us,
            period_us,
            count,
        }
    }

    pub const fn lasts_us(self) -> u32 {
        self.period_us as u32 * self.count as u32
    }
}

/// What a tap can sound like, for a person to choose from.
const CLICKS: [Note; 6] = [
    Note::pushes(1, 100, 1000),
    Note::pushes(1, 300, 1000),
    Note::pushes(4, 40, 370),
    Note::pushes(8, 90, 370),
    Note::pushes(10, 60, 250),
    Note::pushes(4, 150, 740),
];

/// Returns nothing for 0, which means no click, and for one that this version does not know.
pub fn click(number: u8) -> Option<&'static [Note]> {
    let index = usize::from(number).checked_sub(1)?;
    CLICKS.get(index).map(core::slice::from_ref)
}

/// Most ticks in one message, so that all their pushes fit in the part of the ESP32 that plays them.
const MOST_TICKS: usize = 10;
/// A tick is at most the third click: no push is longer, and there are not more.
const TICK: Note = CLICKS[2];
pub const MOST_PUSHES: usize = MOST_TICKS * TICK.count as usize;
/// With less between them ticks become a tone, and that whistles.
const LEAST_REST_US: u16 = 2000;
/// What that part can count to, with what is left of the last push.
const MOST_REST_US: u16 = 32_000;
const LONGEST_US: u32 = 80_000;

/// Some pushes like those of the third click, and the rest after them.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Tick {
    on_us: u8,
    count: u8,
    rest_us: u16,
}

impl Tick {
    fn is_soft(&self) -> bool {
        (1..=TICK.on_us).contains(&self.on_us.into())
            && (1..=TICK.count).contains(&self.count.into())
            && (LEAST_REST_US..=MOST_REST_US).contains(&self.rest_us)
    }

    fn lasts_us(&self) -> u32 {
        u32::from(self.count) * u32::from(TICK.period_us) + u32::from(self.rest_us)
    }

    /// Returns for each push how long it is, and how long the coil rests after it.
    fn pushes(self) -> impl Iterator<Item = [u16; 2]> {
        let rest = TICK.period_us - u16::from(self.on_us);
        (1..=self.count).map(move |push| {
            let more = if push == self.count { self.rest_us } else { 0 };
            [self.on_us.into(), rest + more]
        })
    }
}

/// Soft ticks that the server made up, for what a gesture did. Whatever comes over the network, the
/// coil has current for less than a twentieth of the time, and all is over soon.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ticks {
    all: [Tick; MOST_TICKS],
    count: usize,
}

impl Ticks {
    /// * `bytes` - for each tick how long its pushes are in microseconds, how many, and the rest
    ///   after it in two bytes
    ///
    /// Returns nothing if that is too much for the buzzer or too long for a person.
    pub(crate) fn parse(bytes: &[u8]) -> Option<Self> {
        let (each, []) = bytes.as_chunks::<4>() else {
            return None;
        };
        let mut all = [Tick::default(); MOST_TICKS];
        all.get_mut(..each.len())?.iter_mut().zip(each).for_each(
            |(tick, &[on_us, count, low, high])| {
                *tick = Tick {
                    on_us,
                    count,
                    rest_us: u16::from_le_bytes([low, high]),
                };
            },
        );
        let ticks = Self {
            all,
            count: each.len(),
        };
        let is_right = ticks.count > 0
            && ticks.all[..ticks.count].iter().all(Tick::is_soft)
            && ticks.lasts_us() <= LONGEST_US;
        is_right.then_some(ticks)
    }

    /// Returns for each push how long it is, and how long the coil rests after it, in microseconds.
    pub fn pushes(&self) -> impl Iterator<Item = [u16; 2]> {
        self.all[..self.count]
            .iter()
            .copied()
            .flat_map(Tick::pushes)
    }

    pub fn lasts_us(&self) -> u32 {
        self.all[..self.count].iter().map(Tick::lasts_us).sum()
    }
}

/// What the server can ask for. Each is short, so nothing can make the device noisy for long.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sound {
    /// High, then low, each fading.
    Bell,
    /// Three beeps.
    Timer,
}

impl Sound {
    pub const fn from_number(number: u8) -> Option<Self> {
        match number {
            1 => Some(Self::Bell),
            2 => Some(Self::Timer),
            _ => None,
        }
    }

    pub const fn notes(self) -> &'static [Note] {
        match self {
            Self::Bell => &BELL,
            Self::Timer => &TIMER,
        }
    }
}

const HIGH: u32 = 2637;
const LOW: u32 = 2093;
const BELL: [Note; 6] = [
    Note::tone(HIGH, 50, 80),
    Note::tone(HIGH, 15, 100),
    Note::tone(HIGH, 5, 120),
    Note::tone(LOW, 50, 100),
    Note::tone(LOW, 15, 150),
    Note::tone(LOW, 5, 200),
];
const BEEP: Note = Note::tone(2700, 30, 90);
const PAUSE: Note = Note::silence(90);
const TIMER: [Note; 5] = [BEEP, PAUSE, BEEP, PAUSE, BEEP];

#[cfg(test)]
mod tests {
    use super::*;

    /// Of the part of the ESP32 that plays them.
    const MOST_REPEATS: u16 = 1023;

    fn lasts_us(notes: &[Note]) -> u32 {
        notes.iter().map(|note| note.lasts_us()).sum()
    }

    #[test]
    fn there_are_six_different_clicks_and_none_for_other_numbers() {
        let clicks: Vec<_> = (0..=u8::MAX).filter_map(click).collect();
        assert_eq!(clicks.len(), 6);
        assert!((1..6).all(|i| !clicks[..i].contains(&clicks[i])));
        assert_eq!(click(0), None);
    }

    fn parse(ticks: &[(u8, u8, u16)]) -> Option<Ticks> {
        let bytes: Vec<u8> = ticks
            .iter()
            .flat_map(|&(on, count, rest)| [on, count, rest as u8, (rest >> 8) as u8])
            .collect();
        Ticks::parse(&bytes)
    }

    #[test]
    fn a_tick_is_the_third_click_and_nothing_louder() {
        let click = click(3).unwrap();
        assert_eq!(click, [Note::pushes(4, 40, 370)]);
        let one = parse(&[(40, 4, 2000)]).unwrap();
        assert_eq!(
            one.pushes().collect::<Vec<_>>(),
            [[40, 330], [40, 330], [40, 330], [40, 2330]]
        );
        assert_eq!(one.lasts_us(), click[0].lasts_us() + 2000);
    }

    #[test]
    fn what_comes_over_the_network_is_soft_and_short_or_nothing() {
        let two = parse(&[(40, 1, 2000), (1, 4, 32_000)]).unwrap();
        assert_eq!((two.pushes().count(), two.lasts_us()), (5, 35_850));
        assert!(parse(&[(40, 4, 6520); 10]).is_some());
        let wrong: [&[(u8, u8, u16)]; 10] = [
            &[],
            &[(0, 4, 5000)],
            &[(41, 4, 5000)],
            &[(40, 0, 5000)],
            &[(40, 5, 5000)],
            &[(40, 4, 1999)],
            &[(40, 4, 32_001)],
            &[(40, 4, 6521); 10],
            &[(40, 4, 20_000); 4],
            &[(40, 1, 2000); 11],
        ];
        assert!(wrong.iter().all(|ticks| parse(ticks).is_none()));
        assert_eq!(Ticks::parse(&[40, 4, 0]), None);
    }

    #[test]
    fn whatever_is_played_the_coil_rests_nineteen_of_twenty_parts() {
        let mut state = 7_u32;
        let mut noise = |below: u16| {
            state = state.wrapping_mul(0x0019_660D).wrapping_add(0x3C6E_F35F);
            (state >> 16) as u16 % below
        };
        let mut played = 0;
        for round in 0..100_000 {
            let ticks: Vec<_> = (0..round % 12)
                .map(|_| (noise(43) as u8, noise(6) as u8, 1500 + noise(9000)))
                .collect();
            let Some(ticks) = parse(&ticks) else { continue };
            played += 1;
            let pushes: Vec<_> = ticks.pushes().collect();
            let [on, rest]: [u32; 2] =
                [0, 1].map(|i| pushes.iter().map(|push| u32::from(push[i])).sum());
            assert_eq!(on + rest, ticks.lasts_us());
            assert!(on * 20 <= ticks.lasts_us() && ticks.lasts_us() <= 80_000);
            assert!(pushes.len() <= MOST_PUSHES && MOST_PUSHES < 48);
            assert!(pushes.iter().all(|push| push[1] <= 32_767));
        }
        assert!(played > 1000, "{played}");
    }

    #[test]
    fn a_click_is_over_before_the_next_report_of_a_finger_and_a_sound_within_a_second() {
        assert!((1..=6).all(|number| lasts_us(click(number).unwrap()) <= 5000));
        let sounds = [Sound::Bell, Sound::Timer].map(Sound::notes);
        assert!(sounds.into_iter().all(|notes| lasts_us(notes) <= 1_000_000));
    }

    #[test]
    fn every_note_can_be_played_and_lets_the_coil_rest_half_of_the_time() {
        let sounds = [Sound::Bell, Sound::Timer].map(Sound::notes);
        let all = sounds.into_iter().chain((1..=6).filter_map(click));
        all.flatten().for_each(|note| {
            assert!(note.on_us <= note.period_us / 2, "{note:?}");
            assert!((1..=MOST_REPEATS).contains(&note.count), "{note:?}");
        });
    }
}
