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

/// Most pushes in one message.
pub const MOST_PUSHES: usize = 12;
/// That of the softest click: a longer push is louder, and takes more current.
const LONGEST_PUSH_US: u16 = 100;
/// With less between them pushes become a tone, and that whistles.
const LEAST_REST_US: u16 = 2000;
/// What the part of the ESP32 that plays them can count to.
const MOST_REST_US: u16 = 32767;
const LONGEST_US: u32 = 80_000;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Push {
    pub on_us: u16,
    pub rest_us: u16,
}

/// Single soft pushes that the server made up, for what a gesture did. Whatever comes over the
/// network, the coil has current for at most a twentieth of the time and all is over soon.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pushes {
    all: [Push; MOST_PUSHES],
    count: usize,
}

impl Pushes {
    /// * `bytes` - for each push its length in microseconds, then the rest after it in two bytes
    ///
    /// Returns nothing if that is too much for the buzzer or too long for a person.
    pub(crate) fn parse(bytes: &[u8]) -> Option<Self> {
        let (each, []) = bytes.as_chunks::<3>() else {
            return None;
        };
        let mut all = [Push::default(); MOST_PUSHES];
        all.get_mut(..each.len())?
            .iter_mut()
            .zip(each)
            .for_each(|(push, &[on, low, high])| {
                *push = Push {
                    on_us: on.into(),
                    rest_us: u16::from_le_bytes([low, high]),
                };
            });
        let pushes = Self {
            all,
            count: each.len(),
        };
        let is_gentle = |push: &Push| {
            (1..=LONGEST_PUSH_US).contains(&push.on_us)
                && (LEAST_REST_US..=MOST_REST_US).contains(&push.rest_us)
        };
        let is_right = pushes.count > 0
            && pushes.as_slice().iter().all(is_gentle)
            && pushes.lasts_us() <= LONGEST_US;
        is_right.then_some(pushes)
    }

    pub fn as_slice(&self) -> &[Push] {
        &self.all[..self.count]
    }

    pub fn lasts_us(&self) -> u32 {
        self.as_slice()
            .iter()
            .map(|push| u32::from(push.on_us) + u32::from(push.rest_us))
            .sum()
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

    #[test]
    fn what_comes_over_the_network_is_soft_and_short_or_nothing() {
        let bytes = |pushes: &[(u8, u16)]| -> Vec<u8> {
            pushes
                .iter()
                .flat_map(|&(on, rest)| [on, rest.to_le_bytes()[0], rest.to_le_bytes()[1]])
                .collect()
        };
        let parse = |pushes: &[(u8, u16)]| Pushes::parse(&bytes(pushes));
        let two = parse(&[(100, 2000), (1, 32767)]).unwrap();
        assert_eq!((two.as_slice().len(), two.lasts_us()), (2, 34868));
        assert!(parse(&[(100, 6000); 12]).is_some());
        let wrong: [&[(u8, u16)]; 7] = [
            &[],
            &[(0, 5000)],
            &[(101, 5000)],
            &[(100, 1999)],
            &[(100, 32768)],
            &[(100, 20_000); 4],
            &[(100, 2000); 13],
        ];
        assert!(wrong.iter().all(|pushes| parse(pushes).is_none()));
        assert_eq!(Pushes::parse(&[100, 0]), None);
    }

    #[test]
    fn whatever_is_played_the_coil_rests_nineteen_of_twenty_parts() {
        let mut state = 7_u32;
        let mut noise = || {
            state = state.wrapping_mul(0x0019_660D).wrapping_add(0x3C6E_F35F);
            (state >> 24) as u8
        };
        let mut played = 0;
        for round in 0..200_000 {
            let bytes: Vec<u8> = (0..round % 13 * 3)
                .map(|i| if i % 3 == 0 { noise() / 2 } else { noise() / 8 })
                .collect();
            let Some(pushes) = Pushes::parse(&bytes) else {
                continue;
            };
            played += 1;
            let on: u32 = pushes
                .as_slice()
                .iter()
                .map(|push| u32::from(push.on_us))
                .sum();
            assert!(on * 20 <= pushes.lasts_us() && pushes.lasts_us() <= 80_000);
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
