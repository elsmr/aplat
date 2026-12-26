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
    fn only_on_usb_a_missing_sensor_means_no_battery() {
        assert_eq!(Power::of_charger(status(0), 0b101), Power::NoBattery);
        assert_eq!(Power::of_charger(0, 0b101), Power::Battery);
        let hot = 0b110;
        assert_eq!(Power::of_charger(status(0), hot), Power::Usb);
    }
}
