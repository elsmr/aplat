const ACCURACY_CELSIUS: u16 = 10;
const ACCURACY_PERCENT: u16 = 100;

/// The air at the sensor, in hundredths of °C and percent. The sensor is in the case, so the device
/// warms it. The server corrects that, because only a person can measure how much it is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Air {
    pub centi_celsius: i16,
    pub centi_percent: u16,
}

impl Air {
    /// Reads what an SHT40 measured: <https://sensirion.com/resource/datasheet/sht4x>, chapter 4.
    ///
    /// Returns nothing if a checksum is wrong.
    pub fn of_sensor([t0, t1, t_check, h0, h1, h_check]: [u8; 6]) -> Option<Self> {
        let is_whole = checksum([t0, t1]) == t_check && checksum([h0, h1]) == h_check;
        let share = |raw: [u8; 2], range: i32| {
            (i64::from(u16::from_be_bytes(raw)) * i64::from(range) / 65535) as i32
        };
        is_whole.then(|| Self {
            centi_celsius: (share([t0, t1], 17_500) - 4500) as i16,
            centi_percent: (share([h0, h1], 12_500) - 600).clamp(0, 10_000) as u16,
        })
    }

    pub fn celsius(self) -> f32 {
        f32::from(self.centi_celsius) / 100.0
    }

    /// Returns whether it is clearly different from what the server knows.
    pub fn is_news(self, told: Option<Self>) -> bool {
        told.is_none_or(|told| {
            self.centi_celsius.abs_diff(told.centi_celsius) >= ACCURACY_CELSIUS
                || self.centi_percent.abs_diff(told.centi_percent) >= ACCURACY_PERCENT
        })
    }
}

fn checksum([high, low]: [u8; 2]) -> u8 {
    let start = u16::from_be_bytes([high ^ 0xFF, low]);
    let rest = (0..u16::BITS).fold(start, |rest, _| {
        rest << 1 ^ if rest >> 15 == 1 { 0x3100 } else { 0 }
    });
    (rest >> 8) as u8
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer([t0, t1]: [u8; 2], [h0, h1]: [u8; 2]) -> [u8; 6] {
        [t0, t1, checksum([t0, t1]), h0, h1, checksum([h0, h1])]
    }

    #[test]
    fn the_checksum_is_that_of_the_datasheet() {
        assert_eq!(checksum([0xBE, 0xEF]), 0x92);
    }

    #[test]
    fn reads_temperature_and_humidity() {
        let air = |t: u16, h: u16| {
            let air = Air::of_sensor(answer(t.to_be_bytes(), h.to_be_bytes())).unwrap();
            (air.centi_celsius, air.centi_percent)
        };
        assert_eq!(air(0x6666, 0x72B0), (2500, 5000));
        assert_eq!(air(0, 0), (-4500, 0));
        assert_eq!(air(u16::MAX, u16::MAX), (13_000, 10_000));
        let mut broken = answer([0x66, 0x66], [0x72, 0xB0]);
        broken[4] ^= 1;
        assert_eq!(Air::of_sensor(broken), None);
    }

    #[test]
    fn noise_is_no_news() {
        let air = |centi_celsius, centi_percent| Air {
            centi_celsius,
            centi_percent,
        };
        let told = Some(air(2140, 4500));
        assert!(air(2140, 4500).is_news(None));
        assert!(!air(2149, 4599).is_news(told));
        assert!(air(2130, 4500).is_news(told) && air(2140, 4600).is_news(told));
    }
}
