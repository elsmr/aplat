use ed25519_dalek::{Signature, VerifyingKey};

const SIGNATURE_BYTES: usize = 64;
/// A signature, then what it is for: size, time and hash, and 32 bytes of text for people.
pub const SEALED_BYTES: usize = SIGNATURE_BYTES + 72;
/// Most bytes of a firmware in one message, and what the flash erases at once.
pub const PART_BYTES: u32 = 4096;
/// Signed too, so that a firmware for another kind of screen does not fit.
const KIND: &[u8; 16] = b"reterminal-e1003";

/// Firmware that the owner signed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Release {
    /// In bytes, a multiple of 4.
    pub size: u32,
    /// The hash that the image ends with, of all before it.
    pub hash: [u8; 32],
}

/// What a screen says about a new version.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    /// It still has to prove itself, so the place of the version before is not free.
    OnTrial,
    /// It proved itself and stays.
    Passed,
    WrongSignature,
    WrongSize,
    NotNewer,
    /// The bootloader would start a bad version again and again.
    CannotGoBack,
    Damaged,
    NotWritten,
}

impl Release {
    /// Returns why a screen must not take it otherwise.
    ///
    /// * `owner` - public key
    /// * `running` - when the version that runs now was built, in seconds since 1970
    /// * `room` - in bytes
    pub fn open(
        sealed: &[u8; SEALED_BYTES],
        owner: &[u8; 32],
        running: u32,
        room: u32,
    ) -> Result<Self, Verdict> {
        let (signature, signed) = sealed.split_first_chunk().ok_or(Verdict::WrongSignature)?;
        let mut message = [0; KIND.len() + SEALED_BYTES - SIGNATURE_BYTES];
        message[..KIND.len()].copy_from_slice(KIND);
        message[KIND.len()..].copy_from_slice(signed);
        VerifyingKey::from_bytes(owner)
            .and_then(|key| key.verify_strict(&message, &Signature::from_bytes(signature)))
            .map_err(|_| Verdict::WrongSignature)?;

        let &[s0, s1, s2, s3, t0, t1, t2, t3, ref rest @ ..] = signed else {
            return Err(Verdict::WrongSize);
        };
        let size = u32::from_le_bytes([s0, s1, s2, s3]);
        let hash = *rest.first_chunk().ok_or(Verdict::WrongSize)?;
        if size == 0 || size > room || !size.is_multiple_of(4) {
            return Err(Verdict::WrongSize);
        }
        if u32::from_le_bytes([t0, t1, t2, t3]) <= running {
            return Err(Verdict::NotNewer);
        }
        Ok(Self { size, hash })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// From `seal` in `firmware/sign.ts`, for an image of 40 bytes, built at 2000.
    const OWNER: &str = "ea4a6c63e29c520abef5507b132ec5f9954776aebebe7b92421eea691446d22c";
    const SEALED: &str = "8c8d98880837ec5256b29cabf63965b360a9186f7d59faac44f2c565190ddf9870807c9c751024198b52c166\
        79bc38f561326c7eaba2a8f60a4c908ddf02310528000000d0070000c3bf47ea1f4a4a605470313cacb3a44f\
        4a461f68c6faeab07e737610cb5ac8356162633132333420323032362d31322d32362031323a303000000000\
        00000000";

    fn bytes<const N: usize>(hex: &str) -> [u8; N] {
        core::array::from_fn(|i| u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).unwrap())
    }

    fn open(running: u32, room: u32) -> Result<Release, Verdict> {
        Release::open(&bytes(SEALED), &bytes(OWNER), running, room)
    }

    #[test]
    fn takes_what_the_owner_signed() {
        let release = open(1999, 40).unwrap();
        assert_eq!(release.size, 40);
        assert_eq!(release.hash[..4], [0xc3, 0xbf, 0x47, 0xea]);
    }

    #[test]
    fn refuses_what_does_not_fit_or_is_not_newer() {
        assert_eq!(open(1999, 39), Err(Verdict::WrongSize));
        assert_eq!(open(2000, 40), Err(Verdict::NotNewer));
        assert_eq!(open(u32::MAX, 40), Err(Verdict::NotNewer));
    }

    #[test]
    fn refuses_every_changed_byte_and_any_other_owner() {
        let sealed = bytes::<SEALED_BYTES>(SEALED);
        (0..SEALED_BYTES).for_each(|at| {
            let mut changed = sealed;
            changed[at] ^= 1;
            let opened = Release::open(&changed, &bytes(OWNER), 0, 40);
            assert_eq!(opened, Err(Verdict::WrongSignature), "{at}");
        });
        [[0; 32], [1; 32], [0xFF; 32]].iter().for_each(|other| {
            let opened = Release::open(&sealed, other, 0, 40);
            assert_eq!(opened, Err(Verdict::WrongSignature));
        });
    }
}
