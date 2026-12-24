use core::fmt::Debug;

use crate::Command;

pub trait Link {
    type Error: Debug;

    /// * `arguments` - words the command takes, in the chip's order
    fn send(&mut self, command: Command, arguments: &[u16]) -> Result<(), Self::Error>;

    /// * `words` - filled with the chip's answer to the last command
    fn receive(&mut self, words: &mut [u16]) -> Result<(), Self::Error>;

    /// * `words` - sent back to back, high byte first
    fn stream(&mut self, words: impl Iterator<Item = u16>) -> Result<(), Self::Error>;
}
