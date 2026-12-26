#![cfg_attr(not(test), no_std)]
#![forbid(unsafe_code)]

mod command;
mod controller;
mod engine;
mod link;
mod screen;
mod spi;
mod steps;
mod still;
mod waveform;

pub use command::Command;
pub use controller::{Controller, DeviceInfo, Register, pack};
pub use engine::{Engine, Scans};
pub use link::Link;
pub use screen::{Area, Gray, Mode};
pub use spi::{Error, Observer, SpiLink};
pub use steps::{Cell, Levels, Progress, Steps, quick_step, step};
pub use still::{Still, still};
pub use waveform::{Push, Pushes, REFRESHED, plain, plain_or_refresh, refresh, table};
