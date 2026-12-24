use crate::{Gray, Push};

const FULL: usize = 24;

/// How a pixel gets its gray.
#[derive(Clone, Copy)]
enum Way {
    /// Pushes to black.
    FromWhite(usize),
    /// Pushes to white, after going all the way to black.
    FromBlack(usize),
}

const WAYS: [Way; 16] = [
    Way::FromBlack(0),
    Way::FromBlack(2),
    Way::FromBlack(3),
    Way::FromBlack(4),
    Way::FromBlack(5),
    Way::FromBlack(6),
    Way::FromBlack(8),
    Way::FromBlack(11),
    Way::FromWhite(9),
    Way::FromWhite(6),
    Way::FromWhite(5),
    Way::FromWhite(4),
    Way::FromWhite(3),
    Way::FromWhite(2),
    Way::FromWhite(1),
    Way::FromWhite(0),
];

/// Waveform rule for pictures that appear on white and go back to white.
///
/// Levels 1 to 7 are grays made from black, 8 to 14 grays made from white, both getting lighter.
pub fn still(old: Gray, new: Gray, scan: usize) -> Push {
    let way = |gray: Gray| WAYS[usize::from(gray.level())];
    match (old, new) {
        (Gray::WHITE, new) => match way(new) {
            Way::FromWhite(pushes) if scan < pushes => Push::Black,
            Way::FromBlack(_) if scan < FULL => Push::Black,
            Way::FromBlack(pushes) if scan < FULL + pushes => Push::White,
            _ => Push::Nothing,
        },
        (old, Gray::WHITE) => match way(old) {
            Way::FromWhite(pushes) if scan < pushes => Push::White,
            Way::FromBlack(pushes) if scan < FULL - pushes => Push::White,
            _ => Push::Nothing,
        },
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
