use crate::{Command, Link};

const BURST_WORDS: usize = 512;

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
        let text = |from: usize| core::array::from_fn(|i| words[from + i / 2].to_le_bytes()[i % 2]);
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

    pub fn device_info(&mut self) -> Result<DeviceInfo, L::Error> {
        self.ask::<20>(Command::DeviceInfo, &[])
            .map(DeviceInfo::from)
    }

    /// Returns the size of the negative common voltage, in millivolts.
    pub fn vcom(&mut self) -> Result<u16, L::Error> {
        self.ask(Command::Vcom, &[0]).map(|[millivolts]| millivolts)
    }

    pub fn register(&mut self, Register(address): Register) -> Result<u16, L::Error> {
        self.ask(Command::ReadRegister, &[address])
            .map(|[value]| value)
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
    fn device_info_joins_the_address_and_unswaps_text() {
        let mut words = [0; 20];
        words[..5].copy_from_slice(&[1872, 1404, 0xBE78, 0x3D, u16::from_le_bytes(*b"Se")]);
        let info = DeviceInfo::from(words);
        assert_eq!((info.width, info.image_buffer), (1872, 0x3D_BE78));
        assert_eq!(&info.firmware[..2], b"Se");
    }
}
