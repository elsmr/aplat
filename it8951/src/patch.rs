use crate::{Controller, Link};

/// Change to the firmware the chip is running, gone after a power cycle.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Patch<const N: usize> {
    pub address: u32,
    pub original: [u32; N],
    pub replacement: [u32; N],
}

/// Makes the debug text function of firmware `Seeed_v.0.1` return at once.
pub const NO_DEBUG_TEXT: Patch<2> = Patch {
    address: 0xCC00,
    original: [0x9C21_FFF8, 0xD401_1004],
    replacement: [0x4400_4800, 0x1500_0000],
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PatchError<E> {
    Link(E),
    /// The firmware is not the one the patch was made for; nothing was changed.
    UnknownFirmware,
    /// The chip did not keep the change.
    NotWritten,
}

impl<const N: usize> Patch<N> {
    pub fn apply<L: Link>(
        &self,
        controller: &mut Controller<L>,
    ) -> Result<(), PatchError<L::Error>> {
        let found = controller
            .read_code(self.address)
            .map_err(PatchError::Link)?;
        if found != self.original {
            return Err(PatchError::UnknownFirmware);
        }
        controller
            .write_code(self.address, self.replacement)
            .and_then(|()| controller.read_code(self.address))
            .map_err(PatchError::Link)
            .and_then(|found| match found == self.replacement {
                true => Ok(()),
                false => Err(PatchError::NotWritten),
            })
    }
}

#[cfg(test)]
mod tests {
    use core::convert::Infallible;

    use super::*;
    use crate::Command;

    struct Memory([u16; 4]);

    impl Link for Memory {
        type Error = Infallible;

        fn send(&mut self, _: Command, _: &[u16]) -> Result<(), Infallible> {
            Ok(())
        }

        fn receive(&mut self, words: &mut [u16]) -> Result<(), Infallible> {
            words.copy_from_slice(&self.0);
            Ok(())
        }

        fn stream<'a>(&mut self, chunks: impl Iterator<Item = &'a [u8]>) -> Result<(), Infallible> {
            let bytes: Vec<u8> = chunks.flatten().copied().collect();
            self.0 = core::array::from_fn(|i| u16::from_be_bytes([bytes[2 * i], bytes[2 * i + 1]]));
            Ok(())
        }
    }

    #[test]
    fn replaces_known_code() {
        let mut chip = Controller::start(Memory([0x219C, 0xF8FF, 0x01D4, 0x0410])).unwrap();
        assert_eq!(NO_DEBUG_TEXT.apply(&mut chip), Ok(()));
        assert_eq!(chip.read_code(0), Ok(NO_DEBUG_TEXT.replacement));
    }

    #[test]
    fn leaves_unknown_code_alone() {
        let mut chip = Controller::start(Memory([1, 2, 3, 4])).unwrap();
        assert_eq!(
            NO_DEBUG_TEXT.apply(&mut chip),
            Err(PatchError::UnknownFirmware)
        );
        assert_eq!(chip.read_code(0), Ok([0x0100_0200, 0x0300_0400]));
    }
}
