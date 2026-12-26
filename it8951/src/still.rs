use crate::{Gray, Push};

/// Pushes for still pictures, for one panel.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Still {
    /// From white to black.
    pub full: u8,
    /// To white that make each level but the last, after going all the way to black.
    pub to_gray: [u8; 15],
}

/// Waveform rule for pictures that appear on white and go back to white.
///
/// Every gray is made from black, which gives less grain than coming from white.
pub fn still(Still { full, to_gray }: Still) -> impl Fn(Gray, Gray, usize) -> Push + Copy {
    let full = usize::from(full);
    let pushes = move |gray: Gray| usize::from(to_gray[usize::from(gray.level())]);
    move |old, new, scan| match (old, new) {
        (Gray::WHITE, Gray::WHITE) => Push::Nothing,
        (Gray::WHITE, _) if scan < full => Push::Black,
        (Gray::WHITE, new) if scan < full + pushes(new) => Push::White,
        (old, Gray::WHITE) if scan < full - pushes(old) => Push::White,
        _ => Push::Nothing,
    }
}
