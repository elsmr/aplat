use crate::ToServer;

/// Seconds since 1970 in UTC.
pub type Moment = u32;

const DAY: u32 = 86_400;
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/// How many minutes the clocks here are ahead of UTC.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Zone {
    pub minutes: i16,
    /// The next change to or from summer time, 0 if there is none.
    pub changes_at: Moment,
    pub minutes_after: i16,
}

/// What the clocks here show.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Local {
    /// Counted from 1970.
    pub day: u32,
    pub date: u8,
    pub month: &'static str,
    pub hour: u8,
    pub minute: u8,
}

impl Zone {
    pub const BYTES: usize = 8;

    pub fn local(self, moment: Moment) -> Local {
        let is_after = self.changes_at != 0 && moment >= self.changes_at;
        let minutes = if is_after {
            self.minutes_after
        } else {
            self.minutes
        };
        let here = moment.saturating_add_signed(i32::from(minutes) * 60);
        let day = here / DAY;
        let (_, month, date) = date_of(day);
        Local {
            day,
            date: date as u8,
            month: MONTHS[month as usize - 1],
            hour: (here % DAY / 3600) as u8,
            minute: (here % 3600 / 60) as u8,
        }
    }

    pub fn to_bytes(self) -> [u8; Self::BYTES] {
        let ([a, b], [c, d, e, f], [g, h]) = (
            self.minutes.to_le_bytes(),
            self.changes_at.to_le_bytes(),
            self.minutes_after.to_le_bytes(),
        );
        [a, b, c, d, e, f, g, h]
    }

    pub fn from_bytes([a, b, c, d, e, f, g, h]: [u8; Self::BYTES]) -> Self {
        Self {
            minutes: i16::from_le_bytes([a, b]),
            changes_at: u32::from_le_bytes([c, d, e, f]),
            minutes_after: i16::from_le_bytes([g, h]),
        }
    }
}

/// The clock chip only tells whole seconds, so this remembers when it turned to one of them, and
/// counts on from there. `up` is always in milliseconds since the start.
#[derive(Clone, Copy, Debug)]
pub struct Ticking {
    turned: Option<(u64, Moment)>,
    /// Missing if that was before the start.
    set: Option<u64>,
}

impl Ticking {
    pub const UNSURE: Self = Self {
        turned: None,
        set: None,
    };
    /// Half a second, like a person who sets a clock by hand.
    const MOST_OFF_MS: u64 = 500;
    const MOST_BETWEEN_LOOKS_MS: u64 = 20;
    /// So long after it was let go, the PCF8563 counts its first second.
    /// <https://www.nxp.com/docs/en/data-sheet/PCF8563.pdf>, chapter 8.10
    const FIRST_SECOND_MS: u64 = 508;

    /// Begins with a time that is right to the second.
    pub fn from(moment: Option<Moment>, up: u64) -> Self {
        Self {
            turned: moment.map(|moment| (up, moment)),
            set: None,
        }
    }

    /// Returns the second that it is, and how many milliseconds of it are over.
    pub fn now(&self, up: u64) -> Option<(Moment, u16)> {
        let (turned, moment) = self.turned?;
        let since = up.saturating_sub(turned);
        Some((moment + (since / 1000) as u32, (since % 1000) as u16))
    }

    /// Notes that the chip turned to a second between two looks. A chip that nobody trusts does not
    /// count.
    ///
    /// Returns whether that says when. While the Wi-Fi starts, nobody looks for half a second.
    pub fn turn(&mut self, moment: Moment, [before, after]: [u64; 2]) -> bool {
        let is_sure = after.saturating_sub(before) <= Self::MOST_BETWEEN_LOOKS_MS;
        if is_sure {
            self.turned = self.turned.map(|_| (after, moment));
        }
        is_sure
    }

    /// Hears the right time. Returns whether the chip has to be set to it, see `start`.
    pub fn hear(&mut self, moment: Moment, ms: u16, up: u64) -> bool {
        let since_1970 = |(moment, ms): (Moment, u16)| u64::from(moment) * 1000 + u64::from(ms);
        let is_right = self.now(up).is_some_and(|ours| {
            since_1970(ours).abs_diff(since_1970((moment, ms))) <= Self::MOST_OFF_MS
        });
        if !is_right {
            self.turned = Some((up.saturating_sub(ms.into()), moment));
            self.set = Some(up);
        }
        !is_right
    }

    /// Returns the second to set the chip to, and when to let it go so that it turns in time.
    pub fn start(&self, up: u64) -> Option<(Moment, u64)> {
        let (moment, ms) = self.now(up + Self::FIRST_SECOND_MS)?;
        Some((moment, up + 1000 - u64::from(ms)))
    }

    /// Returns what the server has to know to see how well the chip counts.
    ///
    /// * `celsius` - next to the chip, because its crystal follows it
    pub fn tell(&self, celsius: Option<f32>, up: u64) -> Option<ToServer<'static>> {
        let (now, ms) = self.now(up)?;
        Some(ToServer::Clock {
            now,
            ms,
            set_s: self.set.map(|set| (up.saturating_sub(set) / 1000) as u32),
            centi_celsius: celsius.map(|celsius| (celsius * 100.0) as i16),
        })
    }
}

/// Returns the seven registers for the time of the PCF8563, from the seconds on.
///
/// <https://www.nxp.com/docs/en/data-sheet/PCF8563.pdf>, chapter 8.4
pub fn to_chip(moment: Moment) -> [u8; 7] {
    let (year, month, date) = date_of(moment / DAY);
    [
        moment % 60,
        moment % 3600 / 60,
        moment % DAY / 3600,
        date,
        (moment / DAY + 4) % 7,
        month,
        year % 100,
    ]
    .map(|number| (number / 10 * 16 + number % 10) as u8)
}

/// Returns nothing if the chip lost its power since it was set, or makes no sense.
pub fn from_chip(registers: [u8; 7]) -> Option<Moment> {
    const USED: [u8; 7] = [0x7F, 0x7F, 0x3F, 0x3F, 0x07, 0x1F, 0xFF];
    const LOST_POWER: u8 = 0x80;
    let mut numbers = [0; 7];
    for ((number, register), used) in numbers.iter_mut().zip(registers).zip(USED) {
        let (tens, ones) = ((register & used) / 16, register & used & 15);
        *number = u32::from((tens < 10 && ones < 10).then_some(tens * 10 + ones)?);
    }
    let [second, minute, hour, date, _, month, year] = numbers;
    let day = (month.wrapping_sub(1) < 12).then(|| day_of(2000 + year, month, date))?;
    let moment = day * DAY + hour * 3600 + minute * 60 + second;
    let is_sure = registers[0] & LOST_POWER == 0;
    let mut right = to_chip(moment);
    right[4] = registers[4] & USED[4];
    (is_sure
        && right
            .iter()
            .zip(registers)
            .zip(USED)
            .all(|((a, b), used)| *a == b & used))
    .then_some(moment)
}

/// Returns the year, the month and the day of the month, for days from 1970 on.
///
/// <https://howardhinnant.github.io/date_algorithms.html>
fn date_of(day: u32) -> (u32, u32, u32) {
    let days = day + 719_468;
    let (era, day) = (days / 146_097, days % 146_097);
    let year = (day - day / 1460 + day / 36_524 - day / 146_096) / 365;
    let rest = day - (365 * year + year / 4 - year / 100);
    let month = (5 * rest + 2) / 153;
    let date = rest - (153 * month + 2) / 5 + 1;
    let month = if month < 10 { month + 3 } else { month - 9 };
    (year + era * 400 + u32::from(month <= 2), month, date)
}

fn day_of(year: u32, month: u32, date: u32) -> u32 {
    let year = year - u32::from(month <= 2);
    let month = if month > 2 { month - 3 } else { month + 9 };
    let rest = (153 * month + 2) / 5 + date.saturating_sub(1);
    year / 400 * 146_097 + year % 400 * 365 + year % 400 / 4 - year % 400 / 100 + rest - 719_468
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 2026-12-27 13:45:26 in UTC.
    const NOW: Moment = 1_798_379_126;
    const BERLIN: Zone = Zone {
        minutes: 60,
        changes_at: 1_806_195_600,
        minutes_after: 120,
    };

    #[test]
    fn the_clocks_here_follow_the_zone_and_its_change() {
        let shown = |moment| {
            let Local {
                date,
                month,
                hour,
                minute,
                ..
            } = BERLIN.local(moment);
            (date, month, hour, minute)
        };
        assert_eq!(shown(NOW), (27, "Dec", 14, 45));
        assert_eq!(shown(NOW + 10 * 3600), (28, "Dec", 0, 45));
        assert_eq!(shown(BERLIN.changes_at - 1), (28, "Mar", 1, 59));
        assert_eq!(shown(BERLIN.changes_at), (28, "Mar", 3, 0));
        assert_eq!(Zone::from_bytes(BERLIN.to_bytes()), BERLIN);
    }

    #[test]
    fn a_clock_that_is_right_is_left_alone() {
        let mut clock = Ticking::UNSURE;
        assert_eq!((clock.now(9), clock.start(9)), (None, None));
        clock.turn(NOW, [4, 9]);
        assert_eq!(clock.now(9), None, "nobody trusts the chip yet");
        assert!(clock.hear(NOW, 300, 10_300));
        assert_eq!(clock.now(12_250), Some((NOW + 2, 250)));
        assert!(!clock.hear(NOW + 10, 400, 20_000), "400 ms slow");
        assert_eq!(clock.now(20_000), Some((NOW + 10, 0)));
        assert!(!clock.hear(NOW + 9, 500, 20_000), "500 ms fast");
        assert!(
            !clock.turn(NOW + 20, [29_600, 30_043]),
            "nobody looked in between"
        );
        assert_eq!(clock.now(30_100), Some((NOW + 20, 100)));
        assert!(clock.turn(NOW + 20, [30_094, 30_100]));
        assert_eq!(clock.now(30_100), Some((NOW + 20, 0)));
        assert!(clock.hear(NOW + 20, 501, 30_100));
        assert_eq!(clock.now(30_100), Some((NOW + 20, 501)));
        let before = Ticking::from(Some(NOW), 5).tell(None, 1005);
        let told = |now, ms, set_s, centi_celsius| ToServer::Clock {
            now,
            ms,
            set_s,
            centi_celsius,
        };
        assert_eq!(before, Some(told(NOW + 1, 0, None, None)));
        assert_eq!(
            clock.tell(Some(21.5), 33_599),
            Some(told(NOW + 24, 0, Some(3), Some(2150)))
        );
    }

    #[test]
    fn the_chip_is_let_go_so_that_it_turns_with_the_second() {
        let clock = Ticking::from(Some(NOW), 0);
        (0..5000).for_each(|up| {
            let (moment, at) = clock.start(up).unwrap();
            assert!((up..=up + 1000).contains(&at), "{up}: {at}");
            assert_eq!(clock.now(at + 508), Some((moment + 1, 0)), "{up}");
        });
    }

    #[test]
    fn the_chip_keeps_every_day_of_a_hundred_years() {
        assert_eq!(to_chip(NOW), [0x26, 0x45, 0x13, 0x27, 0x00, 0x12, 0x26]);
        (10_957..47_482)
            .map(|day| day * DAY + day % DAY)
            .for_each(|moment| assert_eq!(from_chip(to_chip(moment)), Some(moment)));
    }

    #[test]
    fn a_chip_without_power_or_sense_has_no_time() {
        let with = |at: usize, value| {
            let mut registers = to_chip(NOW);
            registers[at] = value;
            from_chip(registers)
        };
        assert_eq!(with(0, 0x26 | 0x80), None);
        let wrong = [
            (0, 0x60),
            (1, 0x7A),
            (2, 0x24),
            (3, 0x32),
            (3, 0),
            (5, 0x13),
            (5, 0),
        ];
        wrong
            .into_iter()
            .for_each(|(at, value)| assert_eq!(with(at, value), None, "{at} {value:x}"));
        assert_eq!(with(5, 0x92), Some(NOW), "bits that mean nothing here");
        assert_eq!(from_chip([0xFF; 7]), None);
    }
}
