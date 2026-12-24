use crate::{Area, Command, Gray, Link, Mode};

const BURST_WORDS: usize = 512;
const FOUR_BITS_BIG_ENDIAN: u16 = 0x0120;
const FILL_BYTES: usize = 256;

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

    /// Goes to standby and back, which also makes the chip notice changed code.
    pub fn nap(&mut self) -> Result<(), L::Error> {
        self.link.send(Command::Standby, &[])?;
        self.link.send(Command::Run, &[])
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
        let bytes = usize::from(area.width) * usize::from(area.height) / 2;
        let chunk = [gray.pair(); FILL_BYTES];
        let sizes = (0..bytes)
            .step_by(FILL_BYTES)
            .map(|done| FILL_BYTES.min(bytes - done));
        self.load(area, sizes.map(|size| &chunk[..size]))
    }

    /// Changes the image buffer only, not the panel.
    ///
    /// * `area` - width must be a multiple of 4
    /// * `chunks` - rows of two pixels per byte, left pixel in the high half
    pub fn load<'a>(
        &mut self,
        area: Area,
        chunks: impl Iterator<Item = &'a [u8]>,
    ) -> Result<(), L::Error> {
        let [x, y, width, height] = area.words();
        self.link.send(
            Command::LoadArea,
            &[FOUR_BITS_BIG_ENDIAN, x, y, width, height],
        )?;
        self.link.stream(chunks)?;
        self.link.send(Command::EndLoad, &[])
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

    /// * `address` - byte address of firmware or its data
    pub fn read_code<const N: usize>(&mut self, address: u32) -> Result<[u32; N], L::Error> {
        let mut halves = [[0; 2]; N];
        self.read_memory(address, halves.as_flattened_mut())?;
        Ok(halves
            .map(|[high, low]| u32::from(high.swap_bytes()) << 16 | u32::from(low.swap_bytes())))
    }

    pub(crate) fn write_code<const N: usize>(
        &mut self,
        address: u32,
        code: [u32; N],
    ) -> Result<(), L::Error> {
        let bytes = code.map(|word| {
            let [a, b, c, d] = word.to_be_bytes();
            [b, a, d, c]
        });
        let [address_low, address_high] = split(address);
        let [count_low, count_high] = split(2 * N as u32);
        self.link.send(
            Command::WriteMemory,
            &[address_low, address_high, count_low, count_high],
        )?;
        self.link.stream(core::iter::once(bytes.as_flattened()))?;
        self.link.send(Command::EndMemoryBurst, &[])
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
        streamed: Vec<u8>,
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

        fn stream<'a>(&mut self, chunks: impl Iterator<Item = &'a [u8]>) -> Result<(), Infallible> {
            self.streamed.extend(chunks.flatten());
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
    fn fill_sends_exactly_the_pixels_of_the_area() {
        let mut controller = Controller::start(FakeLink::default()).unwrap();
        let area = Area {
            x: 4,
            y: 8,
            width: 100,
            height: 11,
        };
        controller.fill(area, Gray::WHITE).unwrap();
        assert_eq!(controller.link.streamed, [0xFF; 550]);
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
