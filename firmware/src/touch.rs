use esp_hal::{
    Blocking,
    delay::Delay,
    gpio::{Input, Output},
    i2c::master::{Error, I2c},
};

use crate::display::{HEIGHT, WIDTH};

const ADDRESSES: [u8; 2] = [0x5D, 0x14];
const RANGE: u16 = 0x8048;
const STATUS: u16 = 0x814E;
const FIRST_FINGER: u16 = 0x814F;
const IS_NEW: u8 = 0x80;
const FINGERS: u8 = 0x0F;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Finger {
    /// Position on the display, from the top left.
    At(u16, u16),
    Lifted,
}

/// GT911 touch controller.
pub struct Touch {
    bus: I2c<'static, Blocking>,
    address: u8,
    range: [u16; 2],
    _reset: Output<'static>,
    _interrupt: Input<'static>,
}

impl Touch {
    /// * `reset` - low
    pub fn start(
        mut bus: I2c<'static, Blocking>,
        mut reset: Output<'static>,
        interrupt: Input<'static>,
    ) -> Result<Self, Error> {
        let delay = Delay::new();
        delay.delay_millis(20);
        reset.set_high();
        delay.delay_millis(120);
        let mut range = [0; 4];
        let mut probe = |address| {
            bus.write_read(address, &RANGE.to_be_bytes(), &mut range)
                .map(|()| address)
        };
        let [usual, other] = ADDRESSES;
        let address = probe(usual).or_else(|_| probe(other))?;
        let [x_low, x_high, y_low, y_high] = range;
        Ok(Self {
            bus,
            address,
            range: [[x_low, x_high], [y_low, y_high]].map(u16::from_le_bytes),
            _reset: reset,
            _interrupt: interrupt,
        })
    }

    /// Returns what changed since the last call.
    pub fn poll(&mut self) -> Result<Option<Finger>, Error> {
        let [status] = self.read(STATUS)?;
        if status & IS_NEW == 0 {
            return Ok(None);
        }
        let finger = match status & FINGERS {
            0 => Finger::Lifted,
            _ => {
                let [_, x_low, x_high, y_low, y_high] = self.read(FIRST_FINGER)?;
                let scale = |raw: [u8; 2], range: u16, size: u16| {
                    let raw = u32::from(u16::from_le_bytes(raw));
                    let scaled = raw * u32::from(size) / u32::from(range.max(1));
                    scaled.min(u32::from(size) - 1) as u16
                };
                Finger::At(
                    scale([x_low, x_high], self.range[0], WIDTH),
                    scale([y_low, y_high], self.range[1], HEIGHT),
                )
            }
        };
        let [high, low] = STATUS.to_be_bytes();
        self.bus.write(self.address, &[high, low, 0])?;
        Ok(Some(finger))
    }

    fn read<const N: usize>(&mut self, register: u16) -> Result<[u8; N], Error> {
        let mut bytes = [0; N];
        self.bus
            .write_read(self.address, &register.to_be_bytes(), &mut bytes)?;
        Ok(bytes)
    }
}
