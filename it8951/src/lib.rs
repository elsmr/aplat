#![cfg_attr(not(test), no_std)]
#![forbid(unsafe_code)]

mod command;
mod controller;
mod link;
mod spi;

pub use command::Command;
pub use controller::{Controller, DeviceInfo, Register};
pub use link::Link;
pub use spi::{Error, Observer, SpiLink};
