#![cfg_attr(not(test), no_std)]
#![forbid(unsafe_code)]

mod command;
mod controller;
mod engine;
mod link;
mod patch;
mod screen;
mod spi;

pub use command::Command;
pub use controller::{Controller, DeviceInfo, Register};
pub use engine::{Engine, Scans};
pub use link::Link;
pub use patch::{NO_DEBUG_TEXT, Patch, PatchError};
pub use screen::{Area, Gray, Mode};
pub use spi::{Error, Observer, SpiLink};
