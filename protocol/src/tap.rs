use crate::{Contact, Hand};

/// 3 mm: from there on it is a drag. The server decides what a finger does on the page, in
/// `server/src/touch.ts`. These have to be the same there.
const DRAG: u32 = 27;
const PALM_SIZE: u8 = 70;
const QUIET_MS: u64 = 150;

#[derive(Clone, Copy, Debug)]
struct Seen {
    first: Contact,
    last: Hand,
    may_be_tap: bool,
    /// It landed right after something else, and counts as a part of that.
    is_ignored: bool,
}

/// Finds the taps, so that the screen can answer them without waiting for the server.
#[derive(Debug, Default)]
pub struct Taps {
    seen: Option<Seen>,
    quiet_until: u64,
}

impl Taps {
    /// * `up` - milliseconds since the start
    ///
    /// Returns whether a finger just lifted that did nothing else than tap.
    pub fn hear(&mut self, hand: Hand, up: u64) -> bool {
        let before = self.seen;
        let goes_on = before.filter(|seen| hand.shares_finger_with(&seen.last));
        let is_tap = goes_on.is_none() && before.is_some_and(|seen| self.lift(seen, up));
        self.seen = hand.contacts().next().map(|&first| {
            let is_ignored = up < self.quiet_until;
            let seen = goes_on.unwrap_or(Seen {
                first,
                last: hand,
                may_be_tap: !is_ignored,
                is_ignored,
            });
            Seen {
                last: hand,
                may_be_tap: seen.may_be_tap && is_still_tap(seen.first, &hand),
                ..seen
            }
        });
        is_tap
    }

    fn lift(&mut self, seen: Seen, up: u64) -> bool {
        self.quiet_until = match seen.may_be_tap || seen.is_ignored {
            true => 0,
            false => up + QUIET_MS,
        };
        seen.may_be_tap
    }
}

fn is_still_tap(first: Contact, hand: &Hand) -> bool {
    let distance = |now: &Contact| {
        let [x, y] = [now.x.abs_diff(first.x), now.y.abs_diff(first.y)].map(u32::from);
        x * x + y * y
    };
    hand.count() == 1
        && hand
            .contacts()
            .all(|now| now.size < PALM_SIZE && distance(now) < DRAG * DRAG)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn finger(id: u8, x: u16) -> Contact {
        Contact {
            id,
            x,
            y: 500,
            size: 20,
        }
    }

    /// * `steps` - when, and the fingers that are there from then on
    ///
    /// Returns when a tap was heard.
    fn taps(steps: &[(u64, &[Contact])]) -> Vec<u64> {
        let mut taps = Taps::default();
        steps
            .iter()
            .filter(|(up, fingers)| taps.hear(Hand::new(fingers.iter().copied()), *up))
            .map(|&(up, _)| up)
            .collect()
    }

    #[test]
    fn a_tap_is_sure_when_the_finger_lifts_also_after_a_long_time() {
        let steps: &[(u64, &[Contact])] = &[
            (0, &[finger(0, 100)]),
            (20, &[finger(0, 110)]),
            (60, &[]),
            (90, &[finger(0, 900)]),
            (2000, &[]),
            (2100, &[]),
        ];
        assert_eq!(taps(steps), [60, 2000]);
    }

    #[test]
    fn a_drag_is_no_tap_also_when_it_comes_back() {
        let steps: &[(u64, &[Contact])] = &[
            (0, &[finger(0, 100)]),
            (80, &[finger(0, 127)]),
            (160, &[finger(0, 100)]),
            (200, &[]),
        ];
        assert_eq!(taps(steps), []);
    }

    #[test]
    fn a_gesture_or_a_palm_is_no_tap_whatever_lifts_first() {
        let two: &[(u64, &[Contact])] = &[
            (0, &[finger(0, 100)]),
            (30, &[finger(0, 100), finger(1, 400)]),
            (90, &[finger(1, 400)]),
            (100, &[]),
        ];
        assert_eq!(taps(two), []);
        let palm = Contact {
            size: 99,
            ..finger(0, 100)
        };
        assert_eq!(
            taps(&[(0, &[finger(0, 100)]), (10, &[palm]), (90, &[])]),
            []
        );
    }

    #[test]
    fn what_lands_right_after_a_gesture_still_belongs_to_it() {
        let gesture: &[(u64, &[Contact])] = &[(0, &[finger(0, 100), finger(1, 400)]), (100, &[])];
        let after = |lands: u64| {
            let tap = [finger(0, 100)];
            let steps: Vec<(u64, &[Contact])> = gesture
                .iter()
                .copied()
                .chain([(lands, &tap[..]), (lands + 50, &[])])
                .collect();
            taps(&steps)
        };
        assert_eq!(after(249), []);
        assert_eq!(after(250), [300]);
    }

    #[test]
    fn a_finger_that_takes_the_place_of_another_makes_two_taps() {
        let steps: &[(u64, &[Contact])] =
            &[(0, &[finger(0, 100)]), (50, &[finger(1, 900)]), (90, &[])];
        assert_eq!(taps(steps), [50, 90]);
    }
}
