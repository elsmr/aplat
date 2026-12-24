/// What a finger did, with its position on the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Touch {
    Down(u16, u16),
    Move(u16, u16),
    Up(u16, u16),
}

/// * `before`, `now` - where the finger is, if it touches the screen
///
/// Returns what happened in between, if anything did.
pub fn touch_between(before: Option<(u16, u16)>, now: Option<(u16, u16)>) -> Option<Touch> {
    match (before, now) {
        (None, Some((x, y))) => Some(Touch::Down(x, y)),
        (Some(before), Some((x, y))) if before != (x, y) => Some(Touch::Move(x, y)),
        (Some((x, y)), None) => Some(Touch::Up(x, y)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_finger_that_rests_says_nothing() {
        let path = [None, Some((5, 6)), Some((5, 6)), Some((7, 6)), None, None];
        let touches: Vec<_> = path
            .windows(2)
            .filter_map(|pair| touch_between(pair[0], pair[1]))
            .collect();
        assert_eq!(
            touches,
            [Touch::Down(5, 6), Touch::Move(7, 6), Touch::Up(7, 6)]
        );
    }
}
