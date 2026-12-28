//! Listening through the microphone of a screen. What goes over the network is in docs/12.

use aes_gcm::{AeadInOut, Aes256Gcm, KeyInit};

use crate::{Key, Nonce};

/// In one piece of sound: a tenth of a second.
pub const SAMPLES: usize = 1600;
const HEAD: usize = 9;
const TAG: usize = 16;
pub const MOST_PIECE: usize = HEAD + 2 * SAMPLES + TAG;
/// So long after a finger was on the glass the server may ask to listen.
const JUST_NOW_MS: u64 = 2000;
/// So long after each time that the server asks the microphone is on.
const GOES_ON_MS: u64 = 2000;

/// The server asks to listen, or to go on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Listen {
    pub listening: u32,
    /// Counts these on a connection, so that nobody else can say an old one again.
    pub turn: u32,
    pub proof: [u8; TAG],
}

/// One connection, as far as it is about the microphone. All times are in milliseconds since the start.
pub struct Ear {
    key: Key,
    /// Of the next piece of sound. It never starts again: the same one twice would give the sound away.
    count: u32,
    last_turn: Option<u32>,
    last: u32,
    now: Option<Listening>,
    /// The server does not know yet that this one is over, or will be.
    untold: Option<u32>,
}

#[derive(Clone, Copy)]
struct Listening {
    number: u32,
    until: u64,
}

impl Listen {
    fn head(&self) -> [u8; HEAD] {
        head(26, self.listening, self.turn)
    }
}

impl Ear {
    pub fn new(key: &Key, server: &Nonce, screen: &Nonce) -> Self {
        Self {
            key: key.voice(server, screen),
            count: 0,
            last_turn: None,
            last: 0,
            now: None,
            untold: None,
        }
    }

    /// Begins or goes on, if it is really the server that asks, and for something new only if someone
    /// just touched the glass.
    pub fn hear(&mut self, asked: &Listen, touched: Option<u64>, now: u64) {
        let is_old = self.last_turn.is_some_and(|last| asked.turn <= last);
        if is_old || !self.key.is_asked(&asked.head(), &asked.proof) {
            return;
        }
        self.last_turn = Some(asked.turn);
        let goes_on = self.listening(now) == Some(asked.listening);
        let is_touched = touched.is_some_and(|at| now.saturating_sub(at) <= JUST_NOW_MS);
        if goes_on || (is_touched && asked.listening > self.last) {
            self.last = asked.listening;
            self.untold = Some(asked.listening);
            self.now = Some(Listening {
                number: asked.listening,
                until: now + GOES_ON_MS,
            });
        }
    }

    /// The server has heard enough.
    pub fn stop(&mut self, listening: u32) {
        self.now = self.now.filter(|now| now.number != listening);
        self.untold = self.untold.filter(|&untold| untold != listening);
    }

    /// The microphone does not work.
    pub fn give_up(&mut self) {
        self.now = None;
    }

    /// Returns which listening is over without the server knowing. It gets a piece without samples,
    /// and then `has_told` is to be called.
    pub fn over(&self, now: u64) -> Option<u32> {
        self.untold.filter(|_| self.listening(now).is_none())
    }

    pub fn has_told(&mut self) {
        self.untold = None;
    }

    /// Returns which listening goes on. One that is over never begins again.
    pub fn listening(&self, now: u64) -> Option<u32> {
        self.now
            .filter(|listening| now < listening.until)
            .map(|listening| listening.number)
    }

    /// Writes a piece of sound that only the server can read. Without samples it says that no more
    /// will come.
    pub fn seal<'r>(
        &mut self,
        listening: u32,
        samples: &[i16],
        room: &'r mut [u8; MOST_PIECE],
    ) -> Option<&'r [u8]> {
        let head = head(23, listening, self.count);
        let mut nonce = [0; 12];
        nonce[..4].copy_from_slice(&self.count.to_le_bytes());
        self.count = self.count.checked_add(1)?;

        let end = HEAD + 2 * samples.len();
        room[..HEAD].copy_from_slice(&head);
        let sound = room.get_mut(HEAD..end)?;
        for (bytes, sample) in sound.as_chunks_mut::<2>().0.iter_mut().zip(samples) {
            *bytes = sample.to_le_bytes();
        }
        let tag = Aes256Gcm::new(&self.key.bytes().into())
            .encrypt_inout_detached(&nonce.into(), &head, sound.into())
            .ok()?;
        room.get_mut(end..end + TAG)?.copy_from_slice(&tag);
        room.get(..end + TAG)
    }
}

fn head(kind: u8, listening: u32, count: u32) -> [u8; HEAD] {
    let mut head = [kind; HEAD];
    head[1..5].copy_from_slice(&listening.to_le_bytes());
    head[5..].copy_from_slice(&count.to_le_bytes());
    head
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::FromServer;

    /// What the server makes of the same, in `server/test/voice.test.ts`.
    const PIECE: &str = "1705000000070000008da6dbd773aaff77eddf3abc432d8349004a7fce9d1f";
    const ASKS: &str = "1a0500000007000000f79baab5d7017df75f2ea40f989e33bb";

    fn ear() -> Ear {
        let key = Key::from_hex(&"01".repeat(32)).unwrap();
        Ear::new(&key, &[2; 32], &[3; 32])
    }

    fn from_hex(hex: &str) -> Vec<u8> {
        let digits = hex.as_bytes().as_chunks::<2>().0;
        let byte = |two: &[u8; 2]| u8::from_str_radix(str::from_utf8(two).unwrap(), 16).unwrap();
        digits.iter().map(byte).collect()
    }

    fn asks(listening: u32, turn: u32) -> Listen {
        let asked = Listen {
            listening,
            turn,
            proof: [0; 16],
        };
        let proof = ear().key.asked(&asked.head());
        Listen { proof, ..asked }
    }

    #[test]
    fn sound_is_sealed_as_the_server_expects() {
        let mut ear = ear();
        ear.count = 7;
        let mut room = [0; MOST_PIECE];
        assert_eq!(
            ear.seal(5, &[1, -2, 3], &mut room),
            Some(&from_hex(PIECE)[..])
        );
        let next = ear.seal(5, &[1, -2, 3], &mut room).unwrap();
        assert_eq!(next[5], 8);
        assert_ne!(next[9..], from_hex(PIECE)[9..]);
        assert_eq!(
            ear.seal(5, &[0; SAMPLES], &mut room).unwrap().len(),
            MOST_PIECE
        );
        assert_eq!(ear.seal(5, &[], &mut room).unwrap().len(), 25);
        assert_eq!(ear.seal(5, &[0; SAMPLES + 1], &mut room), None);
        ear.count = u32::MAX;
        assert_eq!(ear.seal(5, &[1], &mut room), None);
    }

    #[test]
    fn asking_is_read_and_proven_as_the_server_does() {
        let message = from_hex(ASKS);
        assert_eq!(
            FromServer::parse(&message),
            Ok(FromServer::Listen(asks(5, 7)))
        );
        assert_eq!(
            FromServer::parse(&[27, 5, 0, 0, 0]),
            Ok(FromServer::Enough(5))
        );
    }

    #[test]
    fn begins_only_after_a_touch_and_goes_on_only_while_it_is_asked() {
        let mut ear = ear();
        ear.hear(&asks(1, 0), None, 5000);
        ear.hear(&asks(1, 1), Some(2999), 5000);
        assert_eq!(ear.listening(5000), None);
        ear.hear(&asks(1, 2), Some(3000), 5000);
        assert_eq!(
            [5000, 6999, 7000].map(|now| ear.listening(now)),
            [Some(1), Some(1), None]
        );
        ear.hear(&asks(1, 3), Some(0), 6900);
        assert_eq!([8899, 8900].map(|now| ear.listening(now)), [Some(1), None]);
        ear.hear(&asks(1, 4), Some(9000), 9000);
        assert_eq!(ear.listening(9000), None, "it was over");
        ear.hear(&asks(2, 5), Some(9000), 9000);
        ear.stop(1);
        assert_eq!(ear.listening(9000), Some(2));
        ear.stop(2);
        assert_eq!(ear.listening(9000), None);
        ear.hear(&asks(2, 6), Some(9000), 9000);
        assert_eq!(ear.listening(9000), None, "it was stopped");
    }

    #[test]
    fn the_server_hears_once_that_the_screen_stopped_by_itself() {
        let mut ear = ear();
        assert_eq!(ear.over(0), None);
        ear.hear(&asks(1, 0), Some(0), 0);
        assert_eq!([1999, 2000].map(|now| ear.over(now)), [None, Some(1)]);
        ear.has_told();
        assert_eq!(ear.over(2000), None);
        ear.hear(&asks(2, 1), Some(3000), 3000);
        ear.give_up();
        assert_eq!((ear.listening(3000), ear.over(3000)), (None, Some(2)));
        ear.hear(&asks(3, 2), Some(3000), 3000);
        assert_eq!(ear.over(3000), None, "the server is further already");
        ear.stop(3);
        assert_eq!(ear.over(9000), None, "the server said it");
    }

    #[test]
    fn only_the_server_can_ask_and_only_once() {
        let mut ear = ear();
        let asked = asks(1, 3);
        let mut proof = asked.proof;
        proof[15] ^= 1;
        ear.hear(&Listen { proof, ..asked }, Some(0), 0);
        ear.hear(
            &Listen {
                listening: 2,
                ..asked
            },
            Some(0),
            0,
        );
        assert_eq!(ear.listening(0), None);
        ear.hear(&asked, Some(0), 0);
        ear.hear(&asked, Some(1500), 1500);
        assert_eq!(ear.listening(2000), None, "an old one does not keep it on");
        ear.hear(&asks(2, 2), Some(2000), 2000);
        assert_eq!(ear.listening(2000), None);
    }
}
