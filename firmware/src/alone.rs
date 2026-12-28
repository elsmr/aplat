//! Lets the screen go on by itself while there is no connection. What it shows then is up to
//! `protocol::alone`.

use core::{cell::Cell, pin::pin};

use embassy_futures::select::{Either, Either4, select, select4};
use embassy_sync::{
    blocking_mutex::{Mutex, raw::CriticalSectionRawMutex},
    signal::Signal,
};
use embassy_time::{Duration, Instant, Timer, with_timeout};
use esp_bootloader_esp_idf::partitions::{
    DataPartitionSubType, PARTITION_TABLE_MAX_LEN, PartitionEntry, PartitionType,
    read_partition_table,
};
use esp_hal::{flash::Flash as Chip, peripherals::FLASH};
use log::{info, warn};
use protocol::{
    FromServer, Level, ToServer, Trouble,
    alone::{
        Action, Alone, Flash, Glass, Moment, Now, Order as Next, Owner, SECTOR, Shelf, Ticking,
    },
};
use static_cell::StaticCell;

use crate::{
    board::Clock,
    page::Order,
    session::{Event, Events, Fingers, Frames},
    wifi,
};

/// Between looks at how well the clock chip counts.
const LOOK_AT_CLOCK: Duration = Duration::from_secs(3600);
/// Between looks for the moment at which the clock chip turns to another second.
const LOOK_FOR_TURN: Duration = Duration::from_millis(5);
const LONGEST_SECOND: Duration = Duration::from_millis(1100);
const MOST_LOOKS: usize = 5;

/// The time that the screen shows. The clock chip leads: the ESP32 only counts on between two looks
/// at it, and the server only sets it when it is wrong.
pub struct Time {
    ticking: Mutex<CriticalSectionRawMutex, Ticking>,
    /// Next to the clock chip.
    celsius: Mutex<CriticalSectionRawMutex, Option<f32>>,
    is_wrong: Signal<CriticalSectionRawMutex, ()>,
}

impl Time {
    pub const fn new() -> Self {
        Self {
            ticking: Mutex::new(Ticking::UNSURE),
            celsius: Mutex::new(None),
            is_wrong: Signal::new(),
        }
    }

    pub fn set_celsius(&self, celsius: Option<f32>) {
        self.celsius.lock(|before| *before = celsius);
    }

    /// Returns what the server has to know about it, if there is a time.
    pub fn tell(&self) -> Option<ToServer<'static>> {
        let celsius = self.celsius.lock(|celsius| *celsius);
        self.get().tell(celsius, Instant::now().as_millis())
    }

    /// Follows the chip and sets it when it is wrong.
    ///
    /// * `report` - gets what the server has to know about it, now and then
    pub async fn follow(&self, chip: Clock, report: impl Fn(ToServer<'static>)) -> ! {
        loop {
            let look = async {
                for _ in 0..MOST_LOOKS {
                    let turn = with_timeout(LONGEST_SECOND, next_turn(&chip)).await;
                    if let Ok(Some((looks, moment))) = turn
                        && self.ticking.lock(|ticking| ticking.turn(moment, looks))
                    {
                        break;
                    }
                }
                if let Some(told) = self.tell() {
                    info!("{told:?}");
                    report(told);
                }
                Timer::after(LOOK_AT_CLOCK).await;
            };
            if let Either::First(()) = select(self.is_wrong.wait(), look).await {
                self.set(&chip).await;
            }
        }
    }

    async fn set(&self, chip: &Clock) {
        if let Some((moment, at)) = self.get().start(Instant::now().as_millis()) {
            chip.hold(moment);
            Timer::at(Instant::from_millis(at)).await;
            chip.let_go();
        }
    }

    fn get(&self) -> Ticking {
        self.ticking.lock(|ticking| *ticking)
    }
}

impl Default for Time {
    fn default() -> Self {
        Self::new()
    }
}

/// Waits until the chip turns to another second. Returns when it was looked at just before and
/// after that, in milliseconds since the start, and to which it turned.
async fn next_turn(chip: &Clock) -> Option<([u64; 2], Moment)> {
    let mut looked = Instant::now().as_millis();
    let before = chip.read()?;
    loop {
        Timer::after(LOOK_FOR_TURN).await;
        let now = Instant::now().as_millis();
        let moment = chip.read()?;
        if moment != before {
            return Some(([looked, now], moment));
        }
        looked = now;
    }
}

/// How much is left of the battery.
pub type Left = Mutex<CriticalSectionRawMutex, Cell<Level>>;

/// The partition for pages.
pub(crate) struct Pages {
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
    pub(crate) alone: &'static mut Alone<Pages>,
    time: &'static Time,
    events: &'static Events,
    fingers: &'static Fingers,
    left: &'static Left,
    /// Why there is no connection, apart from the Wi-Fi.
    pub trouble: Trouble,
}

impl Keeper {
    /// * `owner` - missing without settings, then no page is kept or shown
    pub fn new(
        owner: Option<Owner>,
        frames: Frames,
        chip: &Clock,
        time: &'static Time,
        events: &'static Events,
        fingers: &'static Fingers,
        left: &'static Left,
    ) -> Self {
        static ALONE: StaticCell<Alone<Pages>> = StaticCell::new();
        let started = Instant::now();
        let alone = ALONE.init_with(|| {
            let pages = owner.and_then(|owner| Some((Pages::find()?, owner)));
            Alone::new(pages.map(|(pages, owner)| Shelf::open(pages, owner)))
        });
        let moment = alone.sure(chip.read());
        let took = started.elapsed().as_millis();
        info!(
            "kept pages: {:?}, looked for {took} ms, time {moment:?}",
            alone.glass()
        );
        time.ticking
            .lock(|ticking| *ticking = Ticking::from(moment, Instant::now().as_millis()));
        Self {
            frames,
            alone,
            time,
            events,
            fingers,
            left,
            trouble: Trouble::NoServer,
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
                Either4::Third(hand) => self.alone.touch(&hand, self.now()),
                _ => {}
            }
        }
    }

    pub fn session(&self, last: u32) -> u32 {
        self.alone.session(last)
    }

    pub fn meet(&mut self) -> Glass {
        self.alone.meet()
    }

    pub fn lose(&mut self) {
        self.alone.lose(self.now());
    }

    /// Returns the answer to a message about going on alone, if it needs one.
    pub fn hear(&mut self, message: FromServer<'_>) -> Option<ToServer<'static>> {
        if let FromServer::Time { now, ms, .. } = message {
            let up = Instant::now().as_millis();
            if self.time.ticking.lock(|ticking| ticking.hear(now, ms, up)) {
                self.time.is_wrong.signal(());
            }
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
            let now = now_at(Instant::now(), self.time, self.left, self.trouble);
            let Some(Next { action, area }) = self.alone.next(now, &mut frame.bits) else {
                return;
            };
            frame.order = match action {
                Action::Change => Order::Change,
                Action::Wait => Order::Wait,
                Action::Over => Order::Over,
                Action::Show(look) => Order::Show(look),
            };
            frame.area = area;
            frame.ticket = None;
            frame.send_done();
        }
    }

    fn now(&self) -> Now {
        now_at(Instant::now(), self.time, self.left, self.trouble)
    }

    /// Returns when the next second begins that changes something.
    pub fn next_look(&self) -> Instant {
        let up = Instant::now();
        let over = self.time.get().now(up.as_millis()).map_or(0, |(_, ms)| ms);
        let now = now_at(up, self.time, self.left, self.trouble);
        let rest = self.alone.rest(now);
        up + Duration::from_secs(rest.into()) - Duration::from_millis(over.into())
    }
}

fn now_at(up: Instant, time: &Time, left: &Left, trouble: Trouble) -> Now {
    Now {
        battery: left.lock(|level| level.get()),
        trouble: trouble.unless(wifi::trouble()),
        up: up.as_secs(),
        moment: time.get().now(up.as_millis()).map(|(moment, _)| moment),
    }
}
