//! Lets the screen go on by itself while there is no connection. What it shows then is up to
//! `protocol::alone`.

use core::{cell::Cell, pin::pin};

use embassy_futures::select::{Either4, select4};
use embassy_sync::blocking_mutex::{Mutex, raw::CriticalSectionRawMutex};
use embassy_time::{Duration, Instant, Timer};
use esp_bootloader_esp_idf::partitions::{
    DataPartitionSubType, PARTITION_TABLE_MAX_LEN, PartitionEntry, PartitionType,
    read_partition_table,
};
use esp_hal::{flash::Flash as Chip, peripherals::FLASH};
use log::{info, warn};
use protocol::{
    FromServer, Level, ToServer,
    alone::{Action, Alone, Flash, Glass, Moment, Now, Order as Next, SECTOR, Shelf},
};
use static_cell::StaticCell;

use crate::{
    board::Clock,
    page::Order,
    session::{Event, Events, Fingers, Frames},
};

/// How much is left of the battery.
pub type Left = Mutex<CriticalSectionRawMutex, Cell<Level>>;

/// The partition for pages.
struct Pages {
    flash: FLASH<'static>,
    place: PartitionEntry,
}

impl Pages {
    fn find() -> Option<Self> {
        // `Updates` has the other one. Both use it only within one call, on the same core.
        let mut flash = unsafe { FLASH::steal() };
        let mut room = [0; PARTITION_TABLE_MAX_LEN];
        let mut chip = Chip::new(flash.reborrow(), Default::default()).ok()?;
        let kind = PartitionType::Data(DataPartitionSubType::Spiffs);
        let place = read_partition_table(&mut chip, &mut room)
            .and_then(|table| table.find_partition(kind))
            .ok()??;
        Some(Self { flash, place })
    }
}

impl Flash for Pages {
    fn size(&self) -> u32 {
        self.place.len()
    }

    fn read(&mut self, at: u32, bytes: &mut [u8]) -> Option<()> {
        let mut chip = Chip::new(self.flash.reborrow(), Default::default()).ok()?;
        self.place
            .as_auto_flash_region(&mut chip)
            .read(at, bytes)
            .ok()
    }

    fn erase(&mut self, at: u32) -> Option<()> {
        let mut chip = Chip::new(self.flash.reborrow(), Default::default()).ok()?;
        let mut place = self.place.as_auto_flash_region(&mut chip);
        place.erase(at, at + SECTOR).ok()
    }

    fn write(&mut self, at: u32, bytes: &[u8]) -> Option<()> {
        let mut chip = Chip::new(self.flash.reborrow(), Default::default()).ok()?;
        self.place
            .as_auto_flash_region(&mut chip)
            .write(at, bytes)
            .ok()
    }
}

/// Has the way to the display, and draws by itself for as long as `until` runs.
pub struct Keeper {
    pub frames: Frames,
    alone: &'static mut Alone<Pages>,
    chip: Clock,
    /// A moment that was sure, and when that was.
    set: Option<(Instant, Moment)>,
    events: &'static Events,
    fingers: &'static Fingers,
    left: &'static Left,
}

impl Keeper {
    pub fn new(
        frames: Frames,
        chip: Clock,
        events: &'static Events,
        fingers: &'static Fingers,
        left: &'static Left,
    ) -> Self {
        static ALONE: StaticCell<Alone<Pages>> = StaticCell::new();
        let started = Instant::now();
        let alone = ALONE.init_with(|| Alone::new(Pages::find().map(Shelf::open)));
        let moment = alone.sure(chip.read());
        let took = started.elapsed().as_millis();
        info!(
            "kept pages: {:?}, looked for {took} ms, time {moment:?}",
            alone.glass()
        );
        Self {
            frames,
            alone,
            chip,
            set: moment.map(|moment| (Instant::now(), moment)),
            events,
            fingers,
            left,
        }
    }

    /// Goes on alone until something else is done.
    pub async fn until<T>(&mut self, end: impl Future<Output = T>) -> T {
        let mut end = pin!(end);
        loop {
            self.draw().await;
            let rest = Timer::at(self.next_look());
            let touch = self.fingers.next(Instant::MIN);
            match select4(&mut end, self.events.receive(), touch, rest).await {
                Either4::First(end) => return end,
                Either4::Second(Event::Input(ToServer::Button(which))) => {
                    self.alone.press(which, self.now());
                }
                Either4::Third(hand) if hand.count() > 0 => self.alone.touch(self.now()),
                _ => {}
            }
        }
    }

    pub fn session(&self, last: u32) -> u32 {
        self.alone.session(last)
    }

    pub fn glass(&self) -> Glass {
        self.alone.glass()
    }

    pub fn server_draws(&mut self) {
        self.alone.server_draws();
    }

    pub fn lose(&mut self) {
        self.alone.lose(self.now());
    }

    /// Returns the answer to a message about going on alone, if it needs one.
    pub fn hear(&mut self, message: FromServer<'_>) -> Option<ToServer<'static>> {
        if let FromServer::Time { now, .. } = message {
            self.chip.set(now);
            self.set = Some((Instant::now(), now));
        }
        let answer = self.alone.hear(message, self.now());
        match answer {
            Some(ToServer::WantsPage { at: u32::MAX, .. }) => warn!("a page was not kept"),
            Some(ToServer::WantsPage { at, count: 0 }) => info!("kept a page of {at} bytes"),
            _ => {}
        }
        answer
    }

    /// Gives the display all that is due.
    pub async fn draw(&mut self) {
        loop {
            let mut frame = self.frames.send().await;
            let now = now(self.set, self.left);
            let Some(Next { action, area }) = self.alone.next(now, &mut frame.bits) else {
                return;
            };
            frame.order = match action {
                Action::Change => Order::Change,
                Action::Wait => Order::Wait,
                Action::Show(look) => Order::Show(look),
            };
            frame.area = area;
            frame.ticket = None;
            frame.send_done();
        }
    }

    fn now(&self) -> Now {
        now(self.set, self.left)
    }

    /// Returns when the next second begins that changes something.
    fn next_look(&self) -> Instant {
        let since = self.set.map_or(Instant::MIN, |(since, _)| since);
        let now = self.now();
        let seconds = since.elapsed().as_secs() + u64::from(self.alone.rest(now));
        since + Duration::from_secs(seconds)
    }
}

fn now(set: Option<(Instant, Moment)>, left: &Left) -> Now {
    let up = Instant::now();
    Now {
        battery: left.lock(|level| level.get()),
        up: up.as_secs(),
        moment: set.map(|(since, moment)| moment + (up - since).as_secs() as u32),
    }
}
