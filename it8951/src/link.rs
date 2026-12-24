use core::fmt::Debug;

use crate::Command;

pub trait Link {
    type Error: Debug;

    /// * `arguments` - words the command takes, in the chip's order
    fn send(&mut self, command: Command, arguments: &[u16]) -> Result<(), Self::Error>;

    /// * `words` - filled with the chip's answer to the last command
    fn receive(&mut self, words: &mut [u16]) -> Result<(), Self::Error>;

    /// * `chunks` - packed pixels, sent back to back
    fn stream<'a>(&mut self, chunks: impl Iterator<Item = &'a [u8]>) -> Result<(), Self::Error>;
}
