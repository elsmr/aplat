#![no_std]

#[cfg(feature = "screen")]
extern crate alloc as heap;

#[cfg(feature = "screen")]
pub mod alone;
pub mod board;
pub mod buzzer;
#[cfg(feature = "screen")]
pub mod cable;
pub mod canvas;
pub mod care;
pub mod charger;
pub mod digits;
pub mod display;
pub mod frames;
#[cfg(feature = "screen")]
pub mod knock;
#[cfg(feature = "screen")]
pub mod microphone;
#[cfg(feature = "screen")]
pub mod notice;
#[cfg(feature = "screen")]
pub mod page;
pub mod panel;
#[cfg(feature = "screen")]
pub mod session;
#[cfg(feature = "screen")]
pub mod speaker;
pub mod stepped;
pub mod touch;
pub mod trace;
#[cfg(feature = "screen")]
pub mod trial;
#[cfg(feature = "screen")]
pub mod update;
#[cfg(feature = "screen")]
pub mod wifi;
