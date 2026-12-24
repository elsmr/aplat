use crate::{Gray, Push};

const FULL: usize = 24;

/// Pushes to white that make each level, after going all the way to black.
const PUSHES: [usize; 15] = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 21];

/// Waveform rule for pictures that appear on white and go back to white.
///
/// Every gray is made from black, which gives less grain than coming from white.
pub fn still(old: Gray, new: Gray, scan: usize) -> Push {
    let pushes = |gray: Gray| PUSHES[usize::from(gray.level())];
    match (old, new) {
        (Gray::WHITE, Gray::WHITE) => Push::Nothing,
        (Gray::WHITE, _) if scan < FULL => Push::Black,
        (Gray::WHITE, new) if scan < FULL + pushes(new) => Push::White,
        (old, Gray::WHITE) if old != Gray::WHITE && scan < FULL - pushes(old) => Push::White,
        _ => Push::Nothing,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_gray_is_balanced_once_it_is_white_again() {
        let net = |old, new| -> i32 {
            (0..48)
                .map(|scan| match still(old, new, scan) {
                    Push::White => 1,
                    Push::Black => -1,
                    Push::Nothing => 0,
                })
                .sum()
        };
        for gray in (0..16).filter_map(Gray::new) {
            assert_eq!(net(Gray::WHITE, gray) + net(gray, Gray::WHITE), 0);
        }
    }
}
