use esp_hal::{
    delay::Delay,
    gpio::{Input, Output},
    i2c::master::Error,
};

use protocol::{Contact, Hand, MOST_FINGERS};

use crate::{
    board::Bus,
    display::{HEIGHT, WIDTH},
};

const ADDRESSES: [u8; 2] = [0x5D, 0x14];
const COMMAND: u16 = 0x8040;
const SLEEP: u8 = 5;
const RANGE: u16 = 0x8048;
const MOST_CONTACTS: u16 = 0x804C;
const REPORT_PERIOD: u16 = 0x8056;
const SHORTEST_PERIOD_MS: u8 = 5;
const STATUS: u16 = 0x814E;
const IS_NEW: u8 = 0x80;
const LOW_HALF: u8 = 0x0F;
const CONTACT_BYTES: usize = 8;
const REPORT_BYTES: usize = 1 + MOST_FINGERS * CONTACT_BYTES;

/// Makes the controller sleep until its next reset; else it takes 5 mA. Its interrupt line has to be
/// low before that and stay so.
pub fn sleep(bus: &Bus) {
    let [high, low] = COMMAND.to_be_bytes();
    let is_asleep = ADDRESSES
        .iter()
        .any(|&address| bus.borrow_mut().write(address, &[high, low, SLEEP]).is_ok());
    if !is_asleep {
        log::warn!("the touch controller does not sleep");
    }
}

/// GT911 touch controller.
pub struct Touch {
    bus: &'static Bus,
    address: u8,
    range: [u16; 2],
    _reset: Output<'static>,
    interrupt: Input<'static>,
}

impl Touch {
    /// * `reset` - low
    pub fn start(
        bus: &'static Bus,
        mut reset: Output<'static>,
        interrupt: Input<'static>,
    ) -> Result<Self, Error> {
        let delay = Delay::new();
        delay.delay_millis(20);
        reset.set_high();
        delay.delay_millis(120);
        let mut range = [0; 4];
        let mut probe = |address| {
            bus.borrow_mut()
                .write_read(address, &RANGE.to_be_bytes(), &mut range)
                .map(|()| address)
        };
        let [usual, other] = ADDRESSES;
        let address = probe(usual).or_else(|_| probe(other))?;
        let [x_low, x_high, y_low, y_high] = range;
        let touch = Self {
            bus,
            address,
            range: [[x_low, x_high], [y_low, y_high]].map(u16::from_le_bytes),
            _reset: reset,
            interrupt,
        };
        let [most] = touch.read(MOST_CONTACTS)?;
        let [period] = touch.read(REPORT_PERIOD)?;
        log::info!(
            "touch: at most {} fingers, a report every {} ms",
            most & LOW_HALF,
            SHORTEST_PERIOD_MS + (period & LOW_HALF)
        );
        Ok(touch)
    }

    /// Waits for a sign of the controller. What it has to tell can be ready a little later.
    pub async fn wait(&mut self) {
        self.interrupt.wait_for_any_edge().await;
    }

    /// Returns all fingers, if the controller has something new.
    ///
    /// A finger that lifted is no longer in the list; the others keep their id.
    pub fn poll(&mut self) -> Result<Option<Hand>, Error> {
        let [status] = self.read(STATUS)?;
        if status & IS_NEW == 0 {
            return Ok(None);
        }
        let [status, contacts @ ..] = self.read::<REPORT_BYTES>(STATUS)?;
        let [x_range, y_range] = self.range;
        let hand = Hand::new(
            contacts
                .as_chunks::<CONTACT_BYTES>()
                .0
                .iter()
                .take(usize::from(status & LOW_HALF))
                .map(
                    |&[id, x_low, x_high, y_low, y_high, size_low, size_high, _]| Contact {
                        id,
                        x: scale([x_low, x_high], x_range, WIDTH),
                        y: scale([y_low, y_high], y_range, HEIGHT),
                        size: u16::from_le_bytes([size_low, size_high]).min(u8::MAX.into()) as u8,
                    },
                ),
        );
        let [high, low] = STATUS.to_be_bytes();
        self.bus.borrow_mut().write(self.address, &[high, low, 0])?;
        Ok(Some(hand))
    }

    fn read<const N: usize>(&self, register: u16) -> Result<[u8; N], Error> {
        let mut bytes = [0; N];
        self.bus
            .borrow_mut()
            .write_read(self.address, &register.to_be_bytes(), &mut bytes)?;
        Ok(bytes)
    }
}

/// * `range` - of the controller, for the whole width or height
/// * `size` - of the page in the same direction
fn scale(raw: [u8; 2], range: u16, size: u16) -> u16 {
    let scaled = u32::from(u16::from_le_bytes(raw)) * u32::from(size) / u32::from(range.max(1));
    scaled.min(u32::from(size) - 1) as u16
}
