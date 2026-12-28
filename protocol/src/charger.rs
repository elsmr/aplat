//! How full the charger may make the battery, and the only bits of it that we ever change.
//!
//! The charger is a SY6974B (<https://www.silergy.com/download/downloadFile?ftype=note&id=4013&type=product>).
//! It keeps what is written when this device restarts or gets another version, so both limits are
//! always written whole.

/// Below this the register does not go. On the curve of this battery it is about half.
const LOWEST_MV: u16 = 3856;
const STEP_MV: u16 = 32;
/// The chip can do 4.624 V, which is dangerous. Its own setting, 4.208 V, is the most that we write.
const MOST_STEPS: u8 = 11;

/// Voltage at which charging ends, from 3.856 to 4.208 V.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limit(u8);

impl Limit {
    pub const HALF: Self = Self(0);
    /// What the chip does by itself.
    pub const USUAL: Self = Self(MOST_STEPS);

    pub const fn millivolts(self) -> u16 {
        LOWEST_MV + self.0 as u16 * STEP_MV
    }

    /// Returns the lowest limit that is at least a whole step above this voltage, if there is one.
    pub fn above(millivolts: u16) -> Option<Self> {
        (0..=MOST_STEPS)
            .map(Self)
            .find(|limit| limit.millivolts() >= millivolts.saturating_add(STEP_MV))
    }
}

/// Registers of the charger that say how it does, in the order in which the server gets them.
pub const TOLD: [u8; 6] = [CHARGING, CURRENT, VOLTAGE, TIMERS, 0x08, 0x09];
const CHARGING: u8 = 0x01;
const CURRENT: u8 = 0x02;
const VOLTAGE: u8 = 0x04;
const TIMERS: u8 = 0x05;
/// Gives 5 V to the cable. Something is wrong when that is on, and then nothing is written.
const FEEDS_USB: u8 = 1 << 5;

/// Bits of one register. All others stay.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Bits {
    register: u8,
    mask: u8,
    value: u8,
}

const ON: Bits = Bits {
    register: CHARGING,
    mask: 1 << 4,
    value: 1 << 4,
};
const OFF: Bits = Bits { value: 0, ..ON };
/// The end of charging stays on. Without the watchdog the chip keeps what we write.
const KEEPS: Bits = Bits {
    register: TIMERS,
    mask: 0b1011_0000,
    value: 1 << 7,
};
/// With its watchdog the chip goes back to its own settings after 40 s, which are the same.
const FORGETS: Bits = Bits {
    value: 1 << 7 | 1 << 4,
    ..KEEPS
};

/// The voltage at which charging ends, and how far below that it starts again: 200 mV for a battery
/// that rests, else 100 as the chip does by itself.
const fn voltage(limit: Limit) -> Bits {
    let rests = limit.0 != MOST_STEPS;
    Bits {
        register: VOLTAGE,
        mask: 0b1111_1001,
        value: limit.0 << 3 | rests as u8,
    }
}

/// In steps of 60 mA: 480 for a battery that rests, else the 2040 of the chip itself.
const fn current(limit: Limit) -> Bits {
    Bits {
        register: CURRENT,
        mask: 0b0011_1111,
        value: if limit.0 == MOST_STEPS { 34 } else { 8 },
    }
}

const fn timers(limit: Limit) -> Bits {
    match limit.0 {
        MOST_STEPS => FORGETS,
        _ => KEEPS,
    }
}

/// The charger, or one that a test makes up.
pub trait Registers {
    type Error;

    fn read(&mut self, register: u8) -> Result<u8, Self::Error>;
    fn write(&mut self, register: u8, value: u8) -> Result<(), Self::Error>;
}

/// What the server hears of it: how the registers of `TOLD` were found, and how they are now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Kept {
    pub limit: Limit,
    pub outcome: Outcome,
    pub found: [u8; TOLD.len()],
    pub now: [u8; TOLD.len()],
}

impl Kept {
    pub(crate) fn to_bytes(self) -> [u8; 3 + 2 * TOLD.len()] {
        let mut bytes = [0; _];
        let [low, high] = self.limit.millivolts().to_le_bytes();
        bytes[..3].copy_from_slice(&[self.outcome as u8, low, high]);
        bytes[3..3 + TOLD.len()].copy_from_slice(&self.found);
        bytes[3 + TOLD.len()..].copy_from_slice(&self.now);
        bytes
    }
}

pub fn told<R: Registers>(charger: &mut R) -> Result<[u8; TOLD.len()], R::Error> {
    let mut values = [0; TOLD.len()];
    for (value, register) in values.iter_mut().zip(TOLD) {
        *value = charger.read(register)?;
    }
    Ok(values)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Outcome {
    /// It had this limit already, and nothing was written.
    Right,
    Written,
    /// It did not take the limit, so it must not charge.
    Off,
}

/// Makes the charger keep to a limit. Charging is off while anything else changes, and stays off when
/// what it says afterwards is not what was written.
pub fn keep_to<R: Registers>(charger: &mut R, limit: Limit) -> Result<Outcome, R::Error> {
    if is_right(charger, limit)? {
        return Ok(Outcome::Right);
    }
    let is_kept = write_all(charger, limit);
    if let Ok(true) = is_kept {
        return Ok(Outcome::Written);
    }
    replace(charger, OFF)?;
    is_kept.map(|_| Outcome::Off)
}

fn write_all<R: Registers>(charger: &mut R, limit: Limit) -> Result<bool, R::Error> {
    for bits in [KEEPS, OFF, voltage(limit), current(limit)] {
        if !replace(charger, bits)? {
            return Ok(false);
        }
    }
    Ok(replace(charger, ON)? && replace(charger, timers(limit))? && is_right(charger, limit)?)
}

fn is_right<R: Registers>(charger: &mut R, limit: Limit) -> Result<bool, R::Error> {
    [voltage(limit), current(limit), timers(limit), ON]
        .into_iter()
        .try_fold(true, |is_right, bits| Ok(is_right && has(charger, bits)?))
}

fn has<R: Registers>(charger: &mut R, bits: Bits) -> Result<bool, R::Error> {
    Ok(charger.read(bits.register)? & bits.mask == bits.value)
}

/// Returns whether the charger has these bits now.
fn replace<R: Registers>(charger: &mut R, bits: Bits) -> Result<bool, R::Error> {
    let before = charger.read(bits.register)?;
    if bits.register == CHARGING && before & FEEDS_USB != 0 {
        return Ok(false);
    }
    charger.write(bits.register, before & !bits.mask | bits.value)?;
    has(charger, bits)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What the data sheet gives for registers 0 to 11 after a start.
    const FRESH: [u8; 12] = [
        0x04, 0x1A, 0xA2, 0x22, 0x58, 0x9F, 0x66, 0x4C, 0x24, 0x00, 0x80, 0x40,
    ];
    /// The bits that may ever change, by register. Written out here a second time on purpose: this is
    /// what keeps the battery from being overcharged, cut off, or feeding the cable.
    const MAY_CHANGE: [u8; 12] = [0, 0x10, 0x3F, 0, 0xF9, 0xB0, 0, 0, 0, 0, 0, 0];

    #[derive(Clone)]
    struct Chip {
        registers: [u8; 12],
        written: Vec<(u8, u8)>,
        /// Bits that it does not take, by register.
        stuck: [u8; 12],
        /// After so many reads and writes it does not answer any more.
        dies_after: usize,
        fails_once_at: Option<usize>,
        asked: usize,
    }

    impl Chip {
        fn new(registers: [u8; 12]) -> Self {
            Self {
                registers,
                written: Vec::new(),
                stuck: [0; 12],
                dies_after: usize::MAX,
                fails_once_at: None,
                asked: 0,
            }
        }

        fn answers(&mut self) -> Result<(), ()> {
            self.asked += 1;
            let fails = self.asked > self.dies_after || Some(self.asked) == self.fails_once_at;
            if fails { Err(()) } else { Ok(()) }
        }

        fn charges(&self) -> bool {
            self.registers[1] & 0x10 != 0
        }
    }

    impl Registers for Chip {
        type Error = ();

        fn read(&mut self, register: u8) -> Result<u8, ()> {
            self.answers()?;
            Ok(self.registers[usize::from(register)])
        }

        fn write(&mut self, register: u8, value: u8) -> Result<(), ()> {
            self.answers()?;
            let i = usize::from(register);
            let before = self.registers[i];
            assert_eq!((before ^ value) & !MAY_CHANGE[i], 0, "register {i}");
            if i == 4 {
                assert!(value >> 3 <= 11, "more than 4.208 V");
                assert!(!self.charges(), "while it charges");
            }
            self.registers[i] = before & self.stuck[i] | value & !self.stuck[i];
            self.written.push((register, value));
            Ok(())
        }
    }

    fn limits() -> impl Iterator<Item = Limit> + Clone {
        (0..=MOST_STEPS).map(Limit)
    }

    /// The same in every run.
    fn noise() -> impl Iterator<Item = [u8; 12]> {
        let mut state = 1_u32;
        core::iter::from_fn(move || {
            Some(core::array::from_fn(|_| {
                state = state.wrapping_mul(0x0019_660D).wrapping_add(0x3C6E_F35F);
                (state >> 24) as u8
            }))
        })
    }

    #[test]
    fn a_battery_that_rests_gets_exactly_these_bytes_in_this_order() {
        let mut chip = Chip::new(FRESH);
        assert_eq!(keep_to(&mut chip, Limit::HALF), Ok(Outcome::Written));
        let written = [
            (5, 0x8F),
            (1, 0x0A),
            (4, 0x01),
            (2, 0x88),
            (1, 0x1A),
            (5, 0x8F),
        ];
        assert_eq!(chip.written, written);
        assert_eq!(keep_to(&mut chip, Limit::HALF), Ok(Outcome::Right));
        assert_eq!(chip.written.len(), written.len(), "nothing to do");
    }

    #[test]
    fn each_mask_is_the_one_that_is_written_down_here() {
        for limit in limits() {
            for bits in [
                ON,
                OFF,
                voltage(limit),
                current(limit),
                timers(limit),
                KEEPS,
            ] {
                assert_eq!(
                    bits.mask,
                    MAY_CHANGE[usize::from(bits.register)],
                    "{bits:?}"
                );
                assert_eq!(bits.value & !bits.mask, 0, "{bits:?}");
            }
        }
    }

    #[test]
    fn the_usual_limit_is_what_the_chip_has_by_itself() {
        let mut chip = Chip::new(FRESH);
        assert_eq!(keep_to(&mut chip, Limit::USUAL), Ok(Outcome::Right));
        assert!(chip.written.is_empty());
        for limit in limits() {
            keep_to(&mut chip, limit).unwrap();
            keep_to(&mut chip, Limit::USUAL).unwrap();
            assert_eq!(chip.registers, FRESH, "{limit:?}");
        }
    }

    #[test]
    fn a_limit_is_from_3856_to_4208_and_nothing_else() {
        assert_eq!(
            [Limit::HALF, Limit::USUAL].map(Limit::millivolts),
            [3856, 4208]
        );
        let known: Vec<u16> = (0..12).map(|step| 3856 + 32 * step).collect();
        assert_eq!(limits().map(Limit::millivolts).collect::<Vec<_>>(), known);
        for millivolts in 0..=u16::MAX {
            match Limit::above(millivolts) {
                Some(limit) => {
                    assert!(known.contains(&limit.millivolts()));
                    assert!(limit.millivolts() >= millivolts + 32);
                    assert!(limit == Limit::HALF || limit.millivolts() < millivolts + 64);
                }
                None => assert!(millivolts > 4176),
            }
        }
    }

    #[test]
    fn whatever_the_chip_had_no_other_bit_changes_and_the_limit_is_right() {
        for (registers, limit) in noise().take(20_000).zip(limits().cycle()) {
            let mut chip = Chip::new(registers);
            let outcome = keep_to(&mut chip, limit).unwrap();
            if registers[1] & 0x20 != 0 {
                assert!(outcome != Outcome::Written, "it feeds the cable");
                continue;
            }
            assert!(outcome != Outcome::Off && chip.charges());
            assert_eq!(
                3856 + 32 * u16::from(chip.registers[4] >> 3),
                limit.millivolts()
            );
            let keeps_or_forgets = if limit == Limit::USUAL { 0x90 } else { 0x80 };
            assert_eq!(chip.registers[5] & 0xB0, keeps_or_forgets, "charging ends");
        }
    }

    #[test]
    fn it_does_not_charge_when_it_did_not_take_something() {
        for limit in limits() {
            for (register, bit) in [2, 4, 5]
                .into_iter()
                .flat_map(|i| (0..8).map(move |b| (i, b)))
            {
                let mut chip = Chip::new(FRESH);
                chip.registers[4] = 0xC0;
                chip.registers[2] ^= 0x3F;
                chip.registers[5] ^= 0xB0;
                chip.stuck[register] = 1 << bit;
                let outcome = keep_to(&mut chip, limit).unwrap();
                assert_eq!(outcome == Outcome::Off, !chip.charges());
                if chip.charges() {
                    assert_eq!(
                        3856 + 32 * u16::from(chip.registers[4] >> 3),
                        limit.millivolts()
                    );
                    assert_eq!(chip.registers[5] & 0x80, 0x80);
                }
            }
        }
    }

    #[test]
    fn when_it_stops_answering_it_never_charges_with_half_a_change() {
        for limit in limits() {
            for asked in 0..40 {
                let mut chip = Chip::new(FRESH);
                chip.registers[4] = 0xC0;
                let mut once = chip.clone();
                once.fails_once_at = Some(asked + 1);
                let is_done = keep_to(&mut once, limit) == Ok(Outcome::Written);
                let is_untouched = once.written.is_empty();
                assert!(is_done || is_untouched || !once.charges(), "{asked}");

                chip.dies_after = asked;
                let _ = keep_to(&mut chip, limit);
                let has_limit =
                    chip.registers[4] == once.registers[4] && chip.registers[4] >> 3 <= 11;
                let has_not_begun = chip.registers[4] == 0xC0;
                assert!(!chip.charges() || has_limit || has_not_begun, "{asked}");
            }
        }
    }
}
