use esp_hal::{
    Blocking,
    analog::adc::{self, Adc, AdcCalCurve, AdcConfig, AdcPin, Attenuation},
    delay::Delay,
    gpio::Output,
    i2c::master::{Error, I2c},
    peripherals::{ADC1, GPIO1},
};

use protocol::{
    Battery, Power,
    charger::{Kept, Limit, Registers, keep_to, told},
};

use crate::board::Bus;

const ADDRESS: u8 = 0x6B;
const INPUT_LIMIT: u8 = 0x00;
const CHARGING: u8 = 0x01;
const TIMERS: u8 = 0x05;
const STATUS: u8 = 0x08;
const FAULTS: u8 = 0x09;
const CHARGES: u8 = 1 << 4;
const WATCHDOG: u8 = 0b11 << 4;
const LIMIT_BITS: u8 = 0b1_1111;
/// 100 mA, and 100 mA more for every step.
const LIMIT_1000_MA: u8 = 9;
const TRIES: usize = 3;
const PAUSE_MS: u32 = 50;
const SAMPLES: u16 = 16;

/// Registers of the SY6974B, as they are after a change.
#[derive(Clone, Copy, Debug)]
#[allow(dead_code)]
pub struct State {
    input_limit: u8,
    charging: u8,
    timers: u8,
    status: u8,
    faults: u8,
}

impl State {
    /// Returns whether the charger is off, stays off and lets enough current in.
    pub const fn is_right(self) -> bool {
        self.charging & CHARGES == 0
            && self.timers & WATCHDOG == 0
            && self.input_limit & LIMIT_BITS == LIMIT_1000_MA
    }
}

/// Only asks whether there is USB, which takes less than a millisecond.
pub fn has_usb(bus: &mut I2c<'_, Blocking>) -> Result<bool, Error> {
    read(bus, STATUS).map(|status| Power::of_charger(status, 0) != Power::Battery)
}

/// Tells how the battery does.
pub struct Meter {
    bus: &'static Bus,
    adc: Adc<'static, ADC1<'static>, Blocking>,
    pin: AdcPin<GPIO1<'static>, ADC1<'static>, AdcCalCurve<ADC1<'static>>>,
    _switch: Output<'static>,
}

impl Meter {
    /// * `pin` - gets half the voltage of the battery
    /// * `switch` - high, to connect the battery to the pin. It stays on, as in the firmware of
    ///   Seeed: <https://github.com/Seeed-Projects/OSHW-reTerminal-Series-E-D/blob/8c8cd7ed3df6bc451c52f62aae5ced0b46cdf4a8/examples/official/SenseCraft_HMI/src/boards/common/battery_gauge.cpp>
    pub fn new(
        bus: &'static Bus,
        adc: ADC1<'static>,
        pin: GPIO1<'static>,
        switch: Output<'static>,
    ) -> Result<Self, adc::Error> {
        let mut config = AdcConfig::new();
        let pin = config.enable_pin_with_cal(pin, Attenuation::_11dB)?;
        Ok(Self {
            bus,
            adc: Adc::new(adc, config)?,
            pin,
            _switch: switch,
        })
    }

    /// Returns what the device runs on, or nothing if that cannot be measured.
    pub fn battery(&mut self) -> Option<Battery> {
        let [status, faults] = self.charger().ok()?;
        Some(Battery {
            power: Power::of_charger(status, faults),
            millivolts: self.millivolts().ok()?,
        })
    }

    /// Returns the registers with the status and the faults of the charger.
    pub fn charger(&self) -> Result<[u8; 2], Error> {
        let mut bus = self.bus.borrow_mut();
        Ok([read(&mut bus, STATUS)?, read(&mut bus, FAULTS)?])
    }

    /// Makes the charger keep to a limit. Returns nothing if it does not answer.
    pub fn keep_to(&self, limit: Limit) -> Option<Kept> {
        let mut bus = self.bus.borrow_mut();
        let charger = &mut Charger(&mut bus);
        let found = told(charger).ok()?;
        let outcome = (1..TRIES)
            .fold(keep_to(charger, limit), |result, _| {
                result.or_else(|_| keep_to(charger, limit))
            })
            .ok()?;
        Some(Kept {
            limit,
            outcome,
            found,
            now: told(charger).ok()?,
        })
    }

    pub fn millivolts(&mut self) -> Result<u16, adc::Error> {
        let sum = (0..SAMPLES).try_fold(0, |sum, _| {
            Ok(sum + u32::from(self.adc.read_blocking(&mut self.pin)?))
        })?;
        Ok((sum * 2 / u32::from(SAMPLES)) as u16)
    }
}

struct Charger<'a, 'b>(&'a mut I2c<'b, Blocking>);

impl Registers for Charger<'_, '_> {
    type Error = Error;

    fn read(&mut self, register: u8) -> Result<u8, Error> {
        read(self.0, register)
    }

    fn write(&mut self, register: u8, value: u8) -> Result<(), Error> {
        self.0.write(ADDRESS, &[register, value])
    }
}

/// Makes the device run from USB alone, until it loses its power.
///
/// Without a battery the charger would start and stop all the time, and nothing helps out when the
/// panel needs much current. Its watchdog would undo all this after 40 seconds, so that goes off
/// first.
pub fn run_without_battery(mut bus: I2c<'_, Blocking>) -> Result<State, Error> {
    let mut attempt = || {
        replace(&mut bus, TIMERS, WATCHDOG, 0)?;
        replace(&mut bus, INPUT_LIMIT, LIMIT_BITS, LIMIT_1000_MA)?;
        replace(&mut bus, CHARGING, CHARGES, 0)?;
        Ok(State {
            input_limit: read(&mut bus, INPUT_LIMIT)?,
            charging: read(&mut bus, CHARGING)?,
            timers: read(&mut bus, TIMERS)?,
            status: read(&mut bus, STATUS)?,
            faults: read(&mut bus, FAULTS)?,
        })
    };
    (1..TRIES).fold(attempt(), |result, _| {
        result.or_else(|_| {
            Delay::new().delay_millis(PAUSE_MS);
            attempt()
        })
    })
}

/// * `bits` - to replace; the others stay
fn replace(bus: &mut I2c<'_, Blocking>, register: u8, bits: u8, value: u8) -> Result<(), Error> {
    let others = read(bus, register)? & !bits;
    bus.write(ADDRESS, &[register, others | value])
}

fn read(bus: &mut I2c<'_, Blocking>, register: u8) -> Result<u8, Error> {
    let mut value = [0];
    bus.write_read(ADDRESS, &[register], &mut value)?;
    Ok(value[0])
}
