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
    fn only_on_usb_a_missing_sensor_means_no_battery() {
        assert_eq!(Power::of_charger(status(0), 0b101), Power::NoBattery);
        assert_eq!(Power::of_charger(0, 0b101), Power::Battery);
        let hot = 0b110;
        assert_eq!(Power::of_charger(status(0), hot), Power::Usb);
    }
}
