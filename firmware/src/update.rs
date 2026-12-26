//! Takes a new version from the server and starts it on trial.
//!
//! The version that runs stays whole, and the bootloader hears of the new one last, in one write.

use esp_bootloader_esp_idf::{
    ota::OtaImageState,
    partitions::{
        AppPartitionSubType, DataPartitionSubType, Error, FlashStorage, PARTITION_TABLE_MAX_LEN,
        PartitionEntry, PartitionType, read_partition_table,
    },
};
use esp_hal::{flash::Flash, peripherals::FLASH, rom::crc::crc32_le};
use log::{info, warn};
use protocol::{PART_BYTES, Release, SEALED_BYTES, ToServer, Verdict};

use crate::trial::Trial;

/// The commit and when it was built.
pub const VERSION: &str = match option_env!("APLAT_VERSION") {
    Some(version) => version,
    None => "by hand",
};
/// In seconds since 1970, or 0 so that every signed version is newer.
const BUILT: u32 = match option_env!("APLAT_TIME") {
    Some(time) => match u32::from_str_radix(time, 10) {
        Ok(time) => time,
        Err(_) => panic!("APLAT_TIME is not a number"),
    },
    None => 0,
};
/// Its private half stays with the owner, see `sign.ts`.
const OWNER: &[u8; 32] = include_bytes!("../owner.pub");
/// The one that goes back to the version before.
const BOOTLOADER: &[u8] = include_bytes!("../bootloader.bin");
/// Each entry for the bootloader has one of its own.
const SECTOR: u32 = 4096;

/// Keeps the running version, or changes it.
pub struct Updates {
    flash: FLASH<'static>,
    /// Missing once this version has proved itself.
    trial: Option<Trial>,
    has_drawn: bool,
    coming: Option<Coming>,
}

/// A new version that the owner signed.
#[derive(Clone, Copy)]
struct Coming {
    release: Release,
    places: Places,
    /// How much of it is written.
    at: u32,
}

#[derive(Clone, Copy)]
struct Places {
    /// 0 or 1.
    running: u32,
    /// Where the other version is.
    free: PartitionEntry,
    /// Tells the bootloader which version to start: two entries, of which the highest number counts.
    choice: PartitionEntry,
}

impl Updates {
    pub fn new(trial: Option<Trial>, flash: FLASH<'static>) -> Self {
        Self {
            flash,
            trial,
            has_drawn: false,
            coming: None,
        }
    }

    /// Notes that the display works.
    pub fn has_drawn(&mut self) {
        self.has_drawn = true;
    }

    /// Keeps this version for good if it is new and has drawn something.
    pub fn pass(&mut self) -> Option<ToServer<'static>> {
        let trial = self.trial.as_mut().filter(|_| self.has_drawn)?;
        let passed = trial.pass(self.flash.reborrow());
        info!("new version passed: {passed:?}");
        passed.ok()?;
        self.trial = None;
        Some(ToServer::Update(Verdict::Passed))
    }

    /// Forgets a version that is not complete.
    pub fn stop(&mut self) {
        self.coming = None;
    }

    /// Returns whether a new version starts after a restart.
    pub fn is_ready(&self) -> bool {
        self.coming
            .is_some_and(|coming| coming.at == coming.release.size)
    }

    /// Looks at a version of the server, and returns the answer.
    pub fn offer(&mut self, sealed: &[u8; SEALED_BYTES]) -> ToServer<'static> {
        let coming = self.accept(sealed);
        self.follow(coming)
    }

    /// Writes a part of it. Returns the answer, or nothing if it did not ask for this part.
    pub fn take(&mut self, at: u32, part: &[u8]) -> Option<ToServer<'static>> {
        let coming = self.coming.take_if(|coming| coming.at == at)?;
        let coming = self.write(coming, part);
        Some(self.follow(coming))
    }

    fn follow(&mut self, coming: Result<Coming, Verdict>) -> ToServer<'static> {
        self.coming = coming.ok();
        match coming {
            Ok(Coming { at, .. }) => ToServer::Wants(at),
            Err(verdict) => {
                warn!("no new version: {verdict:?}");
                ToServer::Update(verdict)
            }
        }
    }

    fn accept(&mut self, sealed: &[u8; SEALED_BYTES]) -> Result<Coming, Verdict> {
        if self.trial.is_some() {
            return Err(Verdict::OnTrial);
        }
        let mut flash = self.flash()?;
        let places = Places::find(&mut flash)
            .and_then(|places| places.next_choice(&mut flash).map(|_| places))
            .map_err(|_| Verdict::CannotGoBack)?;
        if !has_right_bootloader(&mut flash) {
            return Err(Verdict::CannotGoBack);
        }
        let release = Release::open(sealed, OWNER, BUILT, places.free.len())?;
        Ok(Coming {
            release,
            places,
            at: 0,
        })
    }

    fn write(&mut self, coming: Coming, part: &[u8]) -> Result<Coming, Verdict> {
        let Coming {
            release,
            places,
            at,
        } = coming;
        if part.len() as u32 != PART_BYTES.min(release.size - at) {
            return Err(Verdict::Damaged);
        }
        let mut flash = self.flash()?;
        let mut place = places.free.as_auto_flash_region(&mut flash);
        place
            .erase(at, at + PART_BYTES)
            .and_then(|()| place.write(at, part))
            .map_err(|_| Verdict::NotWritten)?;
        let at = at + part.len() as u32;
        if at == release.size {
            if places.free.sha256(&mut flash) != Ok(release.hash) {
                return Err(Verdict::Damaged);
            }
            places.choose(&mut flash).map_err(|_| Verdict::NotWritten)?;
        }
        Ok(Coming { at, ..coming })
    }

    fn flash(&mut self) -> Result<FlashStorage<'_>, Verdict> {
        Flash::new(self.flash.reborrow(), Default::default()).map_err(|_| Verdict::NotWritten)
    }
}

impl Places {
    fn find(flash: &mut FlashStorage) -> Result<Self, Error> {
        let mut room = [0; PARTITION_TABLE_MAX_LEN];
        let table = read_partition_table(flash, &mut room)?;
        let find = |kind| table.find_partition(kind)?.ok_or(Error::Invalid);
        let [first, second] =
            [AppPartitionSubType::Ota0, AppPartitionSubType::Ota1].map(PartitionType::App);
        let running = table
            .booted_partition()?
            .map(|entry| entry.partition_type());
        let (running, free) = match running {
            Some(kind) if kind == first => (0, second),
            Some(kind) if kind == second => (1, first),
            _ => return Err(Error::Invalid),
        };
        Ok(Self {
            running,
            free: find(free)?,
            choice: find(PartitionType::Data(DataPartitionSubType::Ota))?,
        })
    }

    /// Returns the entry that starts the other version, and where it goes: not over the entry of the
    /// running version, which is what the bootloader goes back to.
    fn next_choice(&self, flash: &mut FlashStorage) -> Result<(u32, [u8; 32]), Error> {
        let mut choice = self.choice.as_auto_flash_region(flash);
        for (at, other) in [(0, SECTOR), (SECTOR, 0)] {
            let mut entry = [0; 32];
            choice.read(at, &mut entry)?;
            let number = u32::from_le_bytes([entry[0], entry[1], entry[2], entry[3]]);
            let may_start = [OtaImageState::Valid, OtaImageState::Undefined]
                .iter()
                .any(|&state| entry[24..] == choice_of(number, state)[24..]);
            if may_start && number != u32::MAX && number.wrapping_sub(1) % 2 == self.running {
                return Ok((other, choice_of(number + 1, OtaImageState::New)));
            }
        }
        Err(Error::InvalidState)
    }

    fn choose(&self, flash: &mut FlashStorage) -> Result<(), Error> {
        let (at, entry) = self.next_choice(flash)?;
        let mut choice = self.choice.as_auto_flash_region(flash);
        choice.erase(at, at + SECTOR)?;
        choice.write(at, &entry)
    }
}

/// An entry as in `esp_ota_select_entry_t` of ESP-IDF. The crate for it writes the number and the
/// state one after the other, and a power cut in between would start a version without a trial.
fn choice_of(number: u32, state: OtaImageState) -> [u8; 32] {
    let mut entry = [0xFF; 32];
    entry[..4].copy_from_slice(&number.to_le_bytes());
    entry[24..28].copy_from_slice(&(state as u32).to_le_bytes());
    entry[28..].copy_from_slice(&crc32_le(u32::MAX, &number.to_le_bytes()).to_le_bytes());
    entry
}

/// Compares all but the size of the flash at the start, which espflash fills in, and the hash of it
/// all at the end.
fn has_right_bootloader(flash: &mut FlashStorage) -> bool {
    let words = BOOTLOADER.as_chunks::<4>().0;
    let mut room = [0; 64];
    words[1..words.len() - 8]
        .chunks(room.len())
        .zip((4..).step_by(size_of_val(&room)))
        .all(|(right, at)| {
            let found = &mut room[..right.len()];
            flash.read(at, found).is_ok()
                && found.iter().zip(right).all(|(a, b)| a.to_le_bytes() == *b)
        })
}
