/// Fingers on the screen, with the position of the first one on the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Contact {
    pub fingers: u8,
    pub x: u16,
    pub y: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Touch {
    Down(Contact),
    Move(Contact),
    /// With the last contact.
    Up(Contact),
}

/// * `before`, `now` - what touches the screen, if anything does
///
/// Returns what happened in between, if anything did.
pub fn touch_between(before: Option<Contact>, now: Option<Contact>) -> Option<Touch> {
    match (before, now) {
        (None, Some(now)) => Some(Touch::Down(now)),
        (Some(before), Some(now)) if before != now => Some(Touch::Move(now)),
        (Some(before), None) => Some(Touch::Up(before)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fingers_that_rest_say_nothing() {
        let at = |fingers, x| Contact { fingers, x, y: 6 };
        let path = [
            None,
            Some(at(1, 5)),
            Some(at(1, 5)),
            Some(at(1, 7)),
            Some(at(2, 7)),
            None,
            None,
        ];
        let touches: Vec<_> = path
            .windows(2)
            .filter_map(|pair| touch_between(pair[0], pair[1]))
            .collect();
        assert_eq!(
            touches,
            [
                Touch::Down(at(1, 5)),
                Touch::Move(at(1, 7)),
                Touch::Move(at(2, 7)),
                Touch::Up(at(2, 7)),
            ]
        );
    }
}
