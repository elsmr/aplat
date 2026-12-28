use heapless::Deque;

pub const MOST_FINGERS: usize = 5;
/// More landings and liftings than a hand makes before a silent connection is given up.
const MOST_WAITING: usize = 64;

/// Finger on the screen, with its position on the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Contact {
    /// Stays the same until the finger lifts.
    pub id: u8,
    pub x: u16,
    pub y: u16,
    pub size: u8,
}

/// All fingers that are on the screen at one moment.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hand([Option<Contact>; MOST_FINGERS]);

impl Hand {
    pub const NONE: Self = Self([None; MOST_FINGERS]);

    /// * `contacts` - those after the fifth are left out
    pub fn new(contacts: impl IntoIterator<Item = Contact>) -> Self {
        let mut contacts = contacts.into_iter().fuse();
        Self(core::array::from_fn(|_| contacts.next()))
    }

    pub fn contacts(&self) -> impl Iterator<Item = &Contact> {
        self.0.iter().flatten()
    }

    pub fn count(&self) -> usize {
        self.contacts().count()
    }

    pub(crate) fn shares_finger_with(&self, other: &Self) -> bool {
        self.contacts()
            .any(|contact| other.find(contact.id).is_some())
    }

    pub(crate) fn has_same_fingers(&self, other: &Self) -> bool {
        self.count() == other.count()
            && self
                .contacts()
                .all(|contact| other.find(contact.id).is_some())
    }

    fn is_at_same_place(&self, other: &Self) -> bool {
        let place = |contact: &Contact| (contact.x, contact.y);
        self.has_same_fingers(other)
            && self
                .contacts()
                .all(|contact| other.find(contact.id).map(place) == Some(place(contact)))
    }

    fn find(&self, id: u8) -> Option<&Contact> {
        self.contacts().find(|contact| contact.id == id)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Change {
    /// A finger landed or lifted.
    Fingers(Hand),
    Move(Hand),
}

/// Pictures of the hand that wait to be sent.
///
/// Every landing and lifting stays, of the moves in between only the newest.
#[derive(Debug)]
pub struct Touches {
    waiting: Deque<Change, MOST_WAITING>,
    last: Hand,
}

impl Touches {
    pub const fn new() -> Self {
        Self {
            waiting: Deque::new(),
            last: Hand::NONE,
        }
    }

    /// Takes what is on the screen now.
    pub fn push(&mut self, hand: Hand) {
        if hand.is_at_same_place(&self.last) {
            return;
        }
        let change = if hand.has_same_fingers(&self.last) {
            Change::Move(hand)
        } else {
            Change::Fingers(hand)
        };
        self.last = hand;
        let replaces = matches!(
            (self.waiting.back(), change),
            (Some(Change::Move(_)), Change::Move(_))
        );
        if replaces || self.waiting.is_full() {
            self.waiting.pop_back();
        }
        self.waiting.push_back(change).unwrap_or(());
    }

    /// * `may_move` - whether it is time for another move
    ///
    /// Returns the next picture to send. A move with something behind it does not wait.
    pub fn next(&mut self, may_move: bool) -> Option<Hand> {
        let is_due = may_move
            || self.waiting.len() > 1
            || matches!(self.waiting.front(), Some(Change::Fingers(_)));
        let (Change::Fingers(hand) | Change::Move(hand)) =
            is_due.then(|| self.waiting.pop_front()).flatten()?;
        Some(hand)
    }

    pub fn is_empty(&self) -> bool {
        self.waiting.is_empty()
    }

    /// Forgets what was not sent; the next change still tells about all fingers.
    pub fn clear(&mut self) {
        self.waiting.clear();
    }
}

impl Default for Touches {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hand(fingers: &[(u8, u16)]) -> Hand {
        Hand::new(fingers.iter().map(|&(id, x)| Contact {
            id,
            x,
            y: 6,
            size: 20,
        }))
    }

    fn sent(touches: &mut Touches) -> Vec<Hand> {
        core::iter::from_fn(|| touches.next(true)).collect()
    }

    #[test]
    fn a_tap_that_had_to_wait_arrives_whole() {
        let mut touches = Touches::new();
        let path = [
            hand(&[(0, 5)]),
            hand(&[(0, 7)]),
            hand(&[(0, 9)]),
            Hand::NONE,
            hand(&[(0, 50)]),
            Hand::NONE,
        ];
        path.into_iter().for_each(|hand| touches.push(hand));
        let without_first_move = [path[0], path[2], path[3], path[4], path[5]];
        assert_eq!(sent(&mut touches), without_first_move);
        assert!(touches.is_empty());
    }

    #[test]
    fn another_finger_is_never_taken_for_a_move() {
        let mut touches = Touches::new();
        let path = [
            hand(&[(0, 5)]),
            hand(&[(0, 5), (1, 90)]),
            hand(&[(1, 90)]),
            hand(&[(2, 90)]),
        ];
        path.into_iter().for_each(|hand| touches.push(hand));
        assert_eq!(sent(&mut touches), path);
    }

    #[test]
    fn a_hand_that_rests_says_nothing() {
        let mut touches = Touches::new();
        touches.push(Hand::NONE);
        touches.push(hand(&[(0, 5), (1, 9)]));
        touches.push(hand(&[(1, 9), (0, 5)]));
        assert_eq!(sent(&mut touches), [hand(&[(0, 5), (1, 9)])]);
    }

    #[test]
    fn only_moves_wait_for_their_time() {
        let mut touches = Touches::new();
        touches.push(hand(&[(0, 5)]));
        assert_eq!(touches.next(false), Some(hand(&[(0, 5)])));
        touches.push(hand(&[(0, 6)]));
        assert_eq!(touches.next(false), None);
        assert!(!touches.is_empty());
        touches.push(Hand::NONE);
        assert_eq!(touches.next(false), Some(hand(&[(0, 6)])));
        assert_eq!(touches.next(false), Some(Hand::NONE));
    }

    #[test]
    fn a_full_queue_still_ends_with_the_truth() {
        let mut touches = Touches::new();
        (0..200).for_each(|round| match round % 2 {
            0 => touches.push(hand(&[(0, round)])),
            _ => touches.push(Hand::NONE),
        });
        let sent = sent(&mut touches);
        assert_eq!((sent.len(), sent.last()), (MOST_WAITING, Some(&Hand::NONE)));
    }

    #[test]
    fn after_a_new_connection_the_next_change_tells_everything() {
        let mut touches = Touches::new();
        touches.push(hand(&[(0, 5), (1, 9)]));
        touches.clear();
        touches.push(hand(&[(0, 5), (1, 10)]));
        assert_eq!(sent(&mut touches), [hand(&[(0, 5), (1, 10)])]);
    }
}
