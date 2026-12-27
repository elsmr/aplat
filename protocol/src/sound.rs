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
