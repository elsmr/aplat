use esp_hal::{
    Blocking,
    delay::Delay,
    i2c::master::{Error, I2c},
};

const ADDRESS: u8 = 0x6B;
const INPUT_LIMIT: u8 = 0x00;
const CHARGING: u8 = 0x01;
const TIMERS: u8 = 0x05;
const STATUS: u8 = 0x08;
const FAULTS: u8 = 0x09;
const CHARGES: u8 = 1 << 4;
const WATCHDOG: u8 = 0b11 << 4;
const TRIES: usize = 3;
const PAUSE_MS: u32 = 50;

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
    /// Returns whether the charger is off and stays off.
    pub const fn is_off(self) -> bool {
        self.charging & CHARGES == 0 && self.timers & WATCHDOG == 0
    }
}

/// Turns the charging of the battery off until the device loses its power.
///
/// Without a battery the charger would start and stop all the time. Its watchdog would turn
/// charging on again after 40 seconds, so that goes off first.
pub fn turn_off(mut bus: I2c<'_, Blocking>) -> Result<State, Error> {
    let mut attempt = || {
        clear(&mut bus, TIMERS, WATCHDOG)?;
        clear(&mut bus, CHARGING, CHARGES)?;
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

fn clear(bus: &mut I2c<'_, Blocking>, register: u8, bits: u8) -> Result<(), Error> {
    let value = read(bus, register)?;
    bus.write(ADDRESS, &[register, value & !bits])
}

fn read(bus: &mut I2c<'_, Blocking>, register: u8) -> Result<u8, Error> {
    let mut value = [0];
    bus.write_read(ADDRESS, &[register], &mut value)?;
    Ok(value[0])
}
