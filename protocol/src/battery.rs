use crate::charger::Limit;

const POWER_IS_GOOD: u8 = 1 << 2;
const COLD: u8 = 0b101;

/// What a screen runs on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Power {
    /// USB, without a battery.
    NoBattery,
    Battery,
    /// USB, but the battery does not charge.
    Usb,
    Charging,
    Full,
}

impl Power {
    /// Reads the registers 8 and 9 of the charger SY6974B, which has them like the BQ25601:
    /// <https://www.ti.com/lit/ds/symlink/bq25601.pdf>, tables 9-13 and 9-14.
    ///
    /// The sensor in a battery that is not there reads as very cold.
    pub const fn of_charger(status: u8, faults: u8) -> Self {
        if status & POWER_IS_GOOD == 0 {
            return Self::Battery;
        }
        match (faults & 0b111, status >> 3 & 0b11) {
            (COLD, _) => Self::NoBattery,
            (_, 0) => Self::Usb,
            (_, 3) => Self::Full,
            _ => Self::Charging,
        }
    }

    /// With a battery that is fuller than its limit the charger still says that it charges, while the
    /// voltage falls (seen for 30 minutes from 4.11 V with a limit of 3.856 V). While it does charge,
    /// we measure less than the limit: at most 4.175 V with 4.208 V.
    pub const fn within(self, limit: Limit, millivolts: u16) -> Self {
        match self {
            Self::Charging if millivolts > limit.millivolts() => Self::Usb,
            _ => self,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Battery {
    pub power: Power,
    /// 0 without a battery.
    pub millivolts: u16,
}

/// How much is left of a battery that nothing charges.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Level {
    #[default]
    Fine,
    /// Time to say so.
    Low,
    /// Time to stop.
    Empty,
}

/// About 17% on the curve that Seeed measured for this device, see `server/src/battery.ts`: some
/// hours before it is empty.
const LOW_MV: u16 = 3560;
/// A cell is damaged below 2.75 to 3.0 V, and the charger (SY6974B) only cuts it off at 2.3 V. The
/// supply of the panel (TPS651851) works from 3.0 V on, and moving ink takes some of the voltage.
/// The firmware of Seeed stops at 3%, which is 3.32 V.
const EMPTY_MV: u16 = 3300;
/// Without a load the voltage rises again, and that is no reason to start.
const START_AGAIN_MV: u16 = 3400;
const SURELY_LOWER_MV: u16 = 50;
/// So many measurements in a row count.
const SURE: u8 = 3;

/// Follows the voltage of the battery at rest.
#[derive(Default)]
pub struct Gauge {
    level: Level,
    below: u8,
}

impl Gauge {
    pub fn hear(&mut self, Battery { power, millivolts }: Battery) -> Level {
        let is_alone = power == Power::Battery;
        self.below = match is_alone && millivolts < EMPTY_MV {
            true => self.below.saturating_add(1),
            false => 0,
        };
        let low = match self.level {
            Level::Fine => LOW_MV,
            _ => LOW_MV + SURELY_LOWER_MV,
        };
        self.level = match is_alone && millivolts < low {
            true if self.below >= SURE => Level::Empty,
            true => Level::Low,
            false => Level::Fine,
        };
        self.level
    }
}

/// * `has_slept` - because the battery was empty
///
/// Returns whether there is enough power to use the panel.
pub fn may_start(Battery { power, millivolts }: Battery, has_slept: bool) -> bool {
    let least = if has_slept { START_AGAIN_MV } else { EMPTY_MV };
    power != Power::Battery || millivolts >= least
}

/// Whether pins outside of the low-power domain can be held in deep sleep.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Holding {
    Unknown,
    /// It sleeps with that now, and nobody knows yet whether it wakes.
    Trying,
    Impossible,
}

/// What a screen with an empty battery knows of its sleep. It fits in one register, because nothing
/// else keeps its power.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Nap {
    pub holding: Holding,
    /// Looks for USB since the battery was found empty.
    pub looks: u16,
}

/// In the upper half, so that whatever is in there after all power was gone means nothing.
const OURS: u32 = 0x5EE9 << 16;
const MOST_LOOKS: u16 = 0x3FFF;

impl Nap {
    pub const NONE: Self = Self {
        holding: Holding::Unknown,
        looks: 0,
    };

    pub const fn from_bits(bits: u32) -> Self {
        if bits & 0xFFFF_0000 != OURS {
            return Self::NONE;
        }
        Self {
            holding: match bits & 0b11 {
                1 => Holding::Trying,
                2 => Holding::Impossible,
                _ => Holding::Unknown,
            },
            looks: (bits as u16) >> 2,
        }
    }

    pub const fn to_bits(self) -> u32 {
        OURS | (self.looks as u32) << 2 | self.holding as u32
    }

    pub const fn looked(self) -> Self {
        let looks = if self.looks < MOST_LOOKS {
            self.looks + 1
        } else {
            MOST_LOOKS
        };
        Self { looks, ..self }
    }

    /// Returns after how many seconds to look for USB, because nothing that comes with it is on a pin
    /// that wakes the ESP32.
    ///
    /// Often in the first ten minutes, when somebody who saw the sign gets a cable, then for three
    /// hours less often. One look takes about 4 uAh (calculated), so all of these take 2 mAh, and
    /// from then on it is 1.1 mAh a day, a quarter of what the sleep itself takes.
    pub const fn pause_s(self) -> u32 {
        match self.looks {
            0..60 => 10,
            60..420 => 30,
            _ => 300,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// On USB.
    fn status(charging: u8) -> u8 {
        0b0110_0100 | charging << 3
    }

    #[test]
    fn the_charger_tells_what_the_screen_runs_on() {
        let on_usb = [0, 1, 2, 3].map(|charging| Power::of_charger(status(charging), 0));
        assert_eq!(
            on_usb,
            [Power::Usb, Power::Charging, Power::Charging, Power::Full]
        );
        assert_eq!(Power::of_charger(0, 0), Power::Battery);
    }

    #[test]
    fn a_battery_above_its_limit_does_not_charge() {
        assert_eq!(Power::of_charger(0xa4, 0x08), Power::Usb);
        let charging = Power::of_charger(0xb4, 0x80);
        assert_eq!(charging, Power::Charging);
        let half = [4109, 4080, 4068, 3857, 3856, 3700].map(|mv| charging.within(Limit::HALF, mv));
        assert_eq!(half[..4], [Power::Usb; 4]);
        assert_eq!(half[4..], [Power::Charging; 2]);
        assert_eq!(charging.within(Limit::USUAL, 4175), Power::Charging);
        for other in [Power::Battery, Power::NoBattery, Power::Usb, Power::Full] {
            assert_eq!(other.within(Limit::HALF, 4080), other);
        }
    }

    fn on_battery(millivolts: u16) -> Battery {
        Battery {
            power: Power::Battery,
            millivolts,
        }
    }

    #[test]
    fn a_battery_is_low_long_before_it_is_empty() {
        use Level::{Empty, Fine, Low};
        let mut gauge = Gauge::default();
        let mut hear = |millivolts| gauge.hear(on_battery(millivolts));
        assert_eq!(
            [3700, 3560, 3559, 3600, 3611].map(&mut hear),
            [Fine, Fine, Low, Low, Fine]
        );
        let sags = [3299, 3299, 3300, 3299, 3000, 2900, 2900];
        assert_eq!(sags.map(hear), [Low, Low, Low, Low, Low, Empty, Empty]);
        let on_usb = Battery {
            power: Power::Charging,
            millivolts: 3000,
        };
        assert_eq!(gauge.hear(on_usb), Fine);
    }

    #[test]
    fn an_empty_battery_starts_nothing_until_it_gets_power() {
        assert!(may_start(on_battery(3300), false) && !may_start(on_battery(3299), false));
        assert!(may_start(on_battery(3400), true) && !may_start(on_battery(3399), true));
        let on_usb = Battery {
            power: Power::Usb,
            millivolts: 2500,
        };
        assert!(may_start(on_usb, true));
    }

    #[test]
    fn a_nap_fits_in_a_register_that_can_have_anything_in_it() {
        for holding in [Holding::Unknown, Holding::Trying, Holding::Impossible] {
            for looks in 0..=MOST_LOOKS {
                let nap = Nap { holding, looks };
                assert_eq!(Nap::from_bits(nap.to_bits()), nap);
                assert!(nap.looked().looks == looks + 1 || looks == MOST_LOOKS);
            }
        }
        for bits in [0, u32::MAX, 0x5EE8_0001, 0x1234_5678] {
            assert_eq!(Nap::from_bits(bits), Nap::NONE);
        }
    }

    #[test]
    fn it_looks_often_at_first_and_seldom_in_the_long_run() {
        const DAY_S: u32 = 86_400;
        let looks_until = |end_s: u32| {
            let (mut nap, mut now_s) = (Nap::NONE, 0);
            while now_s < end_s {
                now_s += nap.pause_s();
                nap = nap.looked();
            }
            (u32::from(nap.looks), nap)
        };
        assert_eq!(looks_until(600).0, 60);
        assert_eq!(looks_until(600 + 3 * 3600).0, 420);
        let (first_day, nap) = looks_until(DAY_S);
        assert!(first_day < 700, "{first_day}");
        let worst_uah = 12;
        assert!(DAY_S / nap.pause_s() * worst_uah < 5000);
        let forever = Nap {
            looks: MOST_LOOKS,
            ..nap
        };
        assert_eq!(forever.looked().pause_s(), 300);
    }

    #[test]
    fn only_on_usb_a_missing_sensor_means_no_battery() {
        assert_eq!(Power::of_charger(status(0), 0b101), Power::NoBattery);
        assert_eq!(Power::of_charger(0, 0b101), Power::Battery);
        let hot = 0b110;
        assert_eq!(Power::of_charger(status(0), hot), Power::Usb);
    }
}
