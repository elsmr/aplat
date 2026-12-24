use core::iter;

use crate::{Area, Command, Gray, Link, Mode};

const BURST_WORDS: usize = 512;
const FOUR_BITS_BIG_ENDIAN: u16 = 0x0120;
const EIGHT_BITS_BIG_ENDIAN: u16 = 0x0130;
const LOAD_ADDRESS: Register = Register(0x0208);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Register(pub u16);

impl Register {
    pub const BUSY_ENGINES: Self = Self(0x1224);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DeviceInfo {
    pub width: u16,
    pub height: u16,
    pub image_buffer: u32,
    pub firmware: [u8; 16],
    pub waveform: [u8; 16],
}

impl From<[u16; 20]> for DeviceInfo {
    fn from(words: [u16; 20]) -> Self {
        let text = |from: usize| core::array::from_fn(|i| words[from + i / 2].to_be_bytes()[i % 2]);
        Self {
            width: words[0],
            height: words[1],
            image_buffer: join([words[2], words[3]]),
            firmware: text(4),
            waveform: text(12),
        }
    }
}

pub struct Controller<L> {
    link: L,
}

impl<L: Link> Controller<L> {
    /// * `link` - connection to a chip that is powered and out of reset
    pub fn start(mut link: L) -> Result<Self, L::Error> {
        link.send(Command::Run, &[])?;
        Ok(Self { link })
    }

    pub fn link(&mut self) -> &mut L {
        &mut self.link
    }

    pub fn device_info(&mut self) -> Result<DeviceInfo, L::Error> {
        self.ask::<20>(Command::DeviceInfo, &[])
            .map(DeviceInfo::from)
    }

    /// Returns the size of the negative common voltage, in millivolts.
    pub fn vcom(&mut self) -> Result<u16, L::Error> {
        self.ask(Command::Vcom, &[0]).map(|[millivolts]| millivolts)
    }

    pub fn set_temperature(&mut self, celsius: u16) -> Result<(), L::Error> {
        self.link.send(Command::Temperature, &[1, celsius])
    }

    /// * `on` - whether the panel's high voltage stays on between updates
    pub fn hold_panel_power(&mut self, on: bool) -> Result<(), L::Error> {
        self.link.send(Command::PanelPower, &[on.into()])
    }

    /// Returns one bit per update engine, set while it runs.
    pub fn busy_engines(&mut self) -> Result<u16, L::Error> {
        self.register(Register::BUSY_ENGINES)
    }

    /// Changes the image buffer only, not the panel.
    ///
    /// * `area` - width must be a multiple of 4
    pub fn fill(&mut self, area: Area, gray: Gray) -> Result<(), L::Error> {
        let words = usize::from(area.width) / 4 * usize::from(area.height);
        self.load(area, iter::repeat_n(pack([gray; 4]), words))
    }

    /// Changes the image buffer only, not the panel.
    ///
    /// * `area` - width must be a multiple of 4
    /// * `words` - rows of four packed pixels each
    pub fn load(&mut self, area: Area, words: impl Iterator<Item = u16>) -> Result<(), L::Error> {
        let [x, y, width, height] = area.words();
        self.link.send(
            Command::LoadArea,
            &[FOUR_BITS_BIG_ENDIAN, x, y, width, height],
        )?;
        self.link.stream(words)?;
        self.link.send(Command::EndLoad, &[])
    }

    /// Changes the image buffer only, for updates that read one bit per pixel.
    ///
    /// * `area` - x and width must be multiples of 16
    /// * `words` - rows of 16 pixels each, 1 for white, the leftmost of every 8 in the low bit
    pub fn load_bits(
        &mut self,
        area: Area,
        words: impl Iterator<Item = u16>,
    ) -> Result<(), L::Error> {
        let [x, y, width, height] = area.words();
        self.link.send(
            Command::LoadArea,
            &[EIGHT_BITS_BIG_ENDIAN, x / 8, y, width / 8, height],
        )?;
        self.link.stream(words)?;
        self.link.send(Command::EndLoad, &[])
    }

    /// * `buffer` - address in the chip's memory where the next images are loaded
    pub fn load_into(&mut self, buffer: u32) -> Result<(), L::Error> {
        self.set_registers(LOAD_ADDRESS, &split(buffer))
    }

    /// Starts an update; the chip answers nothing else until all updates have ended.
    pub fn display_and_wait(&mut self, area: Area, mode: Mode) -> Result<(), L::Error> {
        let [x, y, width, height] = area.words();
        self.link
            .send(Command::DisplayAndWait, &[x, y, width, height, mode as u16])
    }

    /// Starts an update next to those already running.
    ///
    /// * `area` - must not touch an area that is still being updated
    /// * `buffer` - address of the image to show
    pub fn display_from(&mut self, buffer: u32, area: Area, mode: Mode) -> Result<(), L::Error> {
        let [x, y, width, height] = area.words();
        let [low, high] = split(buffer);
        self.link.send(
            Command::DisplayFrom,
            &[x, y, width, height, mode as u16, low, high],
        )
    }

    pub fn register(&mut self, Register(address): Register) -> Result<u16, L::Error> {
        self.ask(Command::ReadRegister, &[address])
            .map(|[value]| value)
    }

    /// * `first` - register that takes the first value; the next ones take the rest
    pub fn set_registers(
        &mut self,
        Register(first): Register,
        values: &[u16],
    ) -> Result<(), L::Error> {
        (first..)
            .step_by(2)
            .zip(values)
            .try_for_each(|(address, &value)| {
                self.link.send(Command::WriteRegister, &[address, value])
            })
    }

    /// * `address` - byte address in the chip's own memory
    /// * `words` - filled from that address on
    pub fn read_memory(&mut self, address: u32, words: &mut [u16]) -> Result<(), L::Error> {
        words
            .chunks_mut(BURST_WORDS)
            .zip((address..).step_by(BURST_WORDS * 2))
            .try_for_each(|(chunk, address)| {
                let [address_low, address_high] = split(address);
                let [count_low, count_high] = split(chunk.len() as u32);
                self.link.send(
                    Command::TriggerMemoryRead,
                    &[address_low, address_high, count_low, count_high],
                )?;
                self.link.send(Command::StartMemoryRead, &[])?;
                self.link.receive(chunk)?;
                self.link.send(Command::EndMemoryBurst, &[])
            })
    }

    /// Changes the chip's memory until it loses power.
    ///
    /// * `address` - even byte address
    pub fn write_memory(
        &mut self,
        address: u32,
        words: impl ExactSizeIterator<Item = u16>,
    ) -> Result<(), L::Error> {
        let [address_low, address_high] = split(address);
        let [count_low, count_high] = split(words.len() as u32);
        self.link.send(
            Command::WriteMemory,
            &[address_low, address_high, count_low, count_high],
        )?;
        self.link.stream(words)?;
        self.link.send(Command::EndMemoryBurst, &[])
    }

    /// Copies a part of the chip's own flash to a buffer in its memory, where `read_memory` can
    /// reach it.
    ///
    /// * `address` - multiple of 4
    /// * `bytes` - multiple of 4
    pub fn copy_flash_to_memory(&mut self, address: u32, bytes: u16) -> Result<(), L::Error> {
        const CHIPS_OWN_FLASH: u16 = 0;
        let [address_low, address_high] = split(address);
        self.link.send(
            Command::ReadFlash,
            &[CHIPS_OWN_FLASH, address_high, address_low, 0, bytes],
        )?;
        self.link.skip(bytes.into())
    }

    fn ask<const N: usize>(
        &mut self,
        command: Command,
        arguments: &[u16],
    ) -> Result<[u16; N], L::Error> {
        let mut words = [0; N];
        self.link.send(command, arguments)?;
        self.link.receive(&mut words)?;
        Ok(words)
    }
}

/// * `pixels` - from left to right
pub fn pack(pixels: [Gray; 4]) -> u16 {
    pixels
        .into_iter()
        .fold(0, |word, Gray(level)| word << 4 | u16::from(level))
}

/// Returns the low half, then the high half.
const fn split(value: u32) -> [u16; 2] {
    [value as u16, (value >> 16) as u16]
}

const fn join([low, high]: [u16; 2]) -> u32 {
    (high as u32) << 16 | low as u32
}

#[cfg(test)]
mod tests {
    use core::convert::Infallible;

    use super::*;

    #[derive(Default)]
    struct FakeLink {
        sent: Vec<(Command, Vec<u16>)>,
        streamed: Vec<u16>,
    }

    impl Link for FakeLink {
        type Error = Infallible;

        fn send(&mut self, command: Command, arguments: &[u16]) -> Result<(), Infallible> {
            self.sent.push((command, arguments.to_vec()));
            Ok(())
        }

        fn receive(&mut self, words: &mut [u16]) -> Result<(), Infallible> {
            (0..).zip(words).for_each(|(i, word)| *word = i);
            Ok(())
        }

        fn skip(&mut self, _words: usize) -> Result<(), Infallible> {
            Ok(())
        }

        fn stream(&mut self, words: impl Iterator<Item = u16>) -> Result<(), Infallible> {
            self.streamed.extend(words);
            Ok(())
        }
    }

    #[test]
    fn long_memory_reads_are_split_into_bursts() {
        let mut controller = Controller::start(FakeLink::default()).unwrap();
        controller.read_memory(0x1_FF00, &mut [0; 600]).unwrap();
        let triggers: Vec<_> = controller
            .link
            .sent
            .into_iter()
            .filter(|(command, _)| *command == Command::TriggerMemoryRead)
            .map(|(_, arguments)| arguments)
            .collect();
        assert_eq!(triggers, [[0xFF00, 1, 512, 0], [0x0300, 2, 88, 0]]);
    }

    #[test]
    fn flash_reads_address_the_chips_own_flash() {
        let mut controller = Controller::start(FakeLink::default()).unwrap();
        controller.copy_flash_to_memory(0x20_0400, 512).unwrap();
        assert_eq!(
            controller.link.sent[1..],
            [(Command::ReadFlash, vec![0, 0x20, 0x0400, 0, 512])]
        );
    }

    #[test]
    fn fill_sends_exactly_the_pixels_of_the_area() {
        let mut controller = Controller::start(FakeLink::default()).unwrap();
        let area = Area {
            x: 4,
            y: 8,
            width: 100,
            height: 11,
        };
        controller.fill(area, Gray::WHITE).unwrap();
        assert_eq!(controller.link.streamed, [0xFFFF; 275]);
    }

    #[test]
    fn packs_the_left_pixel_first() {
        assert_eq!(pack([Gray::BLACK, Gray::WHITE, Gray(1), Gray(2)]), 0x0F12);
    }

    #[test]
    fn device_info_joins_the_address_and_reads_text() {
        let mut words = [0; 20];
        words[..5].copy_from_slice(&[1872, 1404, 0xBE78, 0x3D, u16::from_be_bytes(*b"Se")]);
        let info = DeviceInfo::from(words);
        assert_eq!((info.width, info.image_buffer), (1872, 0x3D_BE78));
        assert_eq!(&info.firmware[..2], b"Se");
    }
}
