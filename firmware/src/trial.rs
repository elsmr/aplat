//! Lets a new version prove itself.
//!
//! The bootloader starts a new version once. If the device restarts before the version has passed
//! its trial, the bootloader goes back to the version before.

use esp_bootloader_esp_idf::{
    ota::OtaImageState,
    ota_updater::OtaUpdater,
    partitions::{Error, FlashStorage, PARTITION_TABLE_MAX_LEN},
};
use esp_hal::{
    flash::Flash,
    peripherals::{FLASH, TIMG1},
    time::Duration,
    timer::timg::{MwdtStage, TimerGroup, Wdt},
};

/// Enough for a router that starts at the same time.
const PATIENCE: Duration = Duration::from_secs(300);

/// A new version that has not proved itself yet. The device restarts if that takes too long.
pub struct Trial(Wdt<TIMG1<'static>>);

impl Trial {
    /// Returns nothing if this version is not new.
    pub fn start(flash: FLASH<'_>) -> Option<Self> {
        let state = with_updater(flash, |updater| updater.current_ota_state());
        (state == Ok(OtaImageState::PendingVerify)).then(|| {
            let mut watchdog = TimerGroup::new(unsafe { TIMG1::steal() }).wdt;
            watchdog.set_timeout(MwdtStage::Stage0, PATIENCE);
            watchdog.enable();
            Self(watchdog)
        })
    }

    /// Makes the bootloader keep this version. If that fails, the device still goes back.
    pub fn pass(&mut self, flash: FLASH<'_>) -> Result<(), Error> {
        with_updater(flash, |updater| {
            updater.set_current_ota_state(OtaImageState::Valid)
        })?;
        self.0.disable();
        Ok(())
    }
}

fn with_updater<T>(
    flash: FLASH<'_>,
    act: impl FnOnce(&mut OtaUpdater) -> Result<T, Error>,
) -> Result<T, Error> {
    let mut flash: FlashStorage =
        Flash::new(flash, Default::default()).map_err(|_| Error::StorageError)?;
    act(&mut OtaUpdater::new(
        &mut flash,
        &mut [0; PARTITION_TABLE_MAX_LEN],
    )?)
}
