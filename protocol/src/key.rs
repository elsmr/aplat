use core::{array, fmt};

use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;

use crate::alone::Owner;

pub type Nonce = [u8; 32];
pub type Proof = [u8; 32];

/// Secret that a screen shares with its server. It is never sent.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Key([u8; 32]);

impl fmt::Debug for Key {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Key")
    }
}

impl Key {
    /// * `hex` - 64 digits
    pub fn from_hex(hex: &str) -> Option<Self> {
        let digits: &[u8; 64] = hex.as_bytes().try_into().ok()?;
        let digit = |i: usize| char::from(digits[i]).to_digit(16);
        let is_hex = (0..digits.len()).all(|i| digit(i).is_some());
        is_hex.then(|| {
            Self(array::from_fn(|i| {
                let [high, low] = [2 * i, 2 * i + 1].map(|i| digit(i).unwrap_or(0));
                (high << 4 | low) as u8
            }))
        })
    }

    /// Returns what a screen sends to show that it has the key.
    pub fn screen_proof(&self, server: &Nonce, screen: &Nonce) -> Proof {
        self.sign([b"screen", server, screen])
            .finalize()
            .into_bytes()
            .into()
    }

    /// Returns whether the other side has the key too.
    pub fn is_server(&self, server: &Nonce, screen: &Nonce, proof: &Proof) -> bool {
        self.sign([b"server", screen, server])
            .verify_slice(proof)
            .is_ok()
    }

    /// Returns what marks the pages that a screen keeps, short because it stays there when the screen
    /// gets another key.
    pub fn owner(&self) -> Owner {
        let [a, b, c, d, ..]: [u8; 32] = self
            .sign([b"pages", &[], &[]])
            .finalize()
            .into_bytes()
            .into();
        [a, b, c, d]
    }

    /// Returns the key for the sound of one connection.
    pub(crate) fn voice(&self, server: &Nonce, screen: &Nonce) -> Self {
        Self(
            self.sign([b"voice", server, screen])
                .finalize()
                .into_bytes()
                .into(),
        )
    }

    /// Returns whether the server asks to listen, for the key of a connection.
    pub(crate) fn is_asked(&self, head: &[u8], proof: &[u8; 16]) -> bool {
        self.sign([b"listen", head, &[]])
            .verify_truncated_left(proof)
            .is_ok()
    }

    #[cfg(test)]
    pub(crate) fn asked(&self, head: &[u8]) -> [u8; 16] {
        let proof: Proof = self
            .sign([b"listen", head, &[]])
            .finalize()
            .into_bytes()
            .into();
        array::from_fn(|i| proof[i])
    }

    pub(crate) fn bytes(&self) -> [u8; 32] {
        self.0
    }

    fn sign(&self, parts: [&[u8]; 3]) -> Hmac<Sha256> {
        let padded: [u8; 64] = array::from_fn(|i| self.0.get(i).copied().unwrap_or(0));
        parts
            .into_iter()
            .fold(Hmac::new(&padded.into()), |mac, part| {
                mac.chain_update(part)
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEX: &str = "000102030405060708090a0b0c0d0e0f101112131415161718191A1B1C1D1E1F";

    #[test]
    fn reads_only_64_hex_digits() {
        let key = Key::from_hex(HEX).unwrap();
        assert_eq!(key, Key(array::from_fn(|i| i as u8)));
        assert_eq!(Key::from_hex(&HEX[1..]), None);
        assert_eq!(Key::from_hex(&HEX.replace('A', "g")), None);
        assert_eq!(Key::from_hex(&"é".repeat(32)), None);
    }

    #[test]
    fn is_not_shown_in_a_log() {
        assert_eq!(format!("{:?}", Key::from_hex(HEX)), "Some(Key)");
    }

    /// Expected value: `printf ... | openssl dgst -sha256 -mac HMAC -macopt hexkey:0001...1f`.
    #[test]
    fn proves_like_openssl() {
        let proof = Key::from_hex(HEX).unwrap().screen_proof(&[1; 32], &[2; 32]);
        let hex: String = proof.iter().map(|byte| format!("{byte:02x}")).collect();
        assert_eq!(
            hex,
            "bb5551de826f2eb3c13d24852982a489b59b5966e93f08a77fb1c676888f80ca"
        );
    }

    #[test]
    fn another_key_is_another_owner() {
        let owner = |key: [u8; 32]| Key(key).owner();
        assert_eq!(owner([1; 32]), owner([1; 32]));
        assert_ne!(owner([1; 32]), owner([2; 32]));
        assert_ne!(owner([1; 32]), [1; 4]);
    }

    #[test]
    fn accepts_only_the_server_with_the_key() {
        let key = Key::from_hex(HEX).unwrap();
        let (server, screen) = ([1; 32], [2; 32]);
        let proof: Proof = key
            .sign([b"server", &screen, &server])
            .finalize()
            .into_bytes()
            .into();
        assert!(key.is_server(&server, &screen, &proof));
        assert!(!key.is_server(&[3; 32], &screen, &proof));
        assert!(!key.is_server(&server, &screen, &key.screen_proof(&server, &screen)));
        assert!(!Key([0; 32]).is_server(&server, &screen, &proof));
    }
}
