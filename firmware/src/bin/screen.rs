#![no_std]
#![no_main]

use core::{
    array,
    cell::{Cell, RefCell},
    future::pending,
    sync::atomic::{AtomicBool, Ordering},
};

use e1003::{
    alone::{Keeper, Left, Time},
    board::{self, Board, COMMAND_CLOCK, Clock, Controls, Result, Thermometer, bus, still_alive},
    buzzer::Buzzer,
    cable::{self, SETTINGS_OFFSET, WANTS_RADIO},
    charger::{self, Meter},
    knock::knock,
    microphone::{MICROPHONE, Microphone, Speed},
    page::{Frame, Order, Page},
    session::{Buffers, Copied, Event, Events, Fingers, Lost, Session},
    speaker::SPEAKER,
    touch::Touch,
    trial::Trial,
    update::{self, Updates},
    wifi,
};
use embassy_executor::Spawner;
use embassy_futures::select::{Either, Either3, select, select_array, select3};
use embassy_sync::{
    blocking_mutex::Mutex,
    blocking_mutex::raw::CriticalSectionRawMutex,
    channel,
    signal::Signal,
    zerocopy_channel::{Channel, Receiver},
};
use embassy_time::{Duration, Instant, Ticker, Timer, with_timeout};
use esp_backtrace as _;
use esp_hal::{
    Blocking, Config,
    clock::CpuClock,
    flash::Flash,
    gpio::Input,
    peripherals::{FLASH, TIMG0},
    system::Stack,
    timer::timg::{MwdtStage, TimerGroup, Wdt},
    uart::UartRx,
};
use esp_rtos::embassy::Executor;
use it8951::Area;
use log::{info, warn};
use protocol::{
    Air, Battery, Gauge, Hand, Level, MAX_SETTINGS, MOST_PIECE, Next, Power, Search, Settings,
    Taps, ToServer, Trouble, Troubles,
    charger::{Limit, Outcome},
    may_start,
};
use static_cell::{ConstStaticCell, StaticCell};

esp_bootloader_esp_idf::esp_app_desc!();

/// Next to the memory that the bootloader leaves behind.
const HEAP_BYTES: usize = 36 * 1024;
const DISPLAY_STACK_BYTES: usize = 12 * 1024;
/// How often to tell the watchdogs that all is well while nothing happens.
const SIGN_OF_LIFE: Duration = Duration::from_secs(3);
/// One per engine and one that waits.
const MOST_AREAS: usize = 17;
/// The touch controller has its report ready up to 10 ms after its signal.
const TOUCH_TRIES: usize = 10;
const TOUCH_TRY_AGAIN: Duration = Duration::from_millis(1);
/// While something touches the screen, the controller reports every 7 to 10 ms.
const LONGEST_TOUCH_SILENCE: Duration = Duration::from_millis(300);
/// Between looks at a finger or button that is down, if there is no signal.
const TOUCH_PAUSE: Duration = Duration::from_micros(16_700);
/// Then the device restarts, because the network part hangs.
const PATIENCE: esp_hal::time::Duration = esp_hal::time::Duration::from_secs(30);

/// Longer than the network needs for a few hundred bytes.
const COPY_WITHIN: Duration = Duration::from_secs(2);

/// Between looks at the charger. What it says counts when it says it twice.
const POWER_PAUSE: Duration = Duration::from_secs(3);
const BATTERY_EVERY: Duration = Duration::from_secs(60);
/// After the charger did not take its limit, and so does not charge.
const CHARGER_TRY_AGAIN: Duration = Duration::from_secs(60);
const TEMPERATURE_EVERY: Duration = Duration::from_secs(60);

/// To be found with `bin/mic.rs`.
const SPEED: Speed = Speed::Slow;

/// Moving ink takes so much current that the voltage of the battery drops.
static IS_CHANGING: AtomicBool = AtomicBool::new(true);
static HAS_CABLE: AtomicBool = AtomicBool::new(true);
static EVENTS: Events = Events::new();
static FINGERS: Fingers = Fingers::new();
static COPIED: Copied = Copied::new();
static TIME: Time = Time::new();
static LEFT: Left = Mutex::new(Cell::new(Level::Fine));
static HAS_SERVER: Signal<CriticalSectionRawMutex, ()> = Signal::new();
/// The server does not know yet how full the battery may get.
static KNOWS_NO_LIMIT: Signal<CriticalSectionRawMutex, ()> = Signal::new();
static IS_EMPTY: Signal<CriticalSectionRawMutex, ()> = Signal::new();
/// The panel has no voltage any more.
static IS_OFF: Signal<CriticalSectionRawMutex, ()> = Signal::new();
static NEWS: channel::Channel<CriticalSectionRawMutex, News, 4> = channel::Channel::new();

/// What the display has to know apart from pictures.
#[derive(Clone, Copy)]
enum News {
    /// Something may change soon.
    Touched,
    Connected,
    Lost(Trouble),
    /// Of the room in °C, missing if it cannot be measured.
    Temperature(Option<f32>),
    /// The device sleeps once the ink rests.
    Sleep,
}

#[esp_hal::main]
async fn main(spawner: Spawner) -> ! {
    let mut peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    board::sleep_on_without_usb(&mut bus(
        peripherals.I2C0.reborrow(),
        peripherals.GPIO19.reborrow(),
        peripherals.GPIO20.reborrow(),
    ));
    let trial = Trial::start(peripherals.FLASH.reborrow());
    let kept = read_settings(peripherals.FLASH.reborrow());
    let settings = Settings::parse(kept);
    let charger = settings
        .is_ok_and(|settings| !settings.has_battery)
        .then(|| {
            charger::run_without_battery(bus(
                peripherals.I2C0.reborrow(),
                peripherals.GPIO19.reborrow(),
                peripherals.GPIO20.reborrow(),
            ))
        });
    let has_battery = settings.map_or(true, |settings| settings.has_battery);
    let (board, controls, mut radio) = Board::with_radio(peripherals, COMMAND_CLOCK);
    info!("BOOT screen, version {}", update::VERSION);
    let battery = radio
        .meter
        .as_mut()
        .filter(|_| has_battery)
        .and_then(Meter::battery);
    if let Some(battery) = battery.filter(|&battery| !may_start(battery, board::has_slept())) {
        warn!("{battery:?} is empty");
        board::sleep(radio.bus);
    }
    match charger {
        None => {}
        Some(Ok(state)) if state.is_right() => info!("charger off, 1000 mA from USB: {state:02x?}"),
        Some(other) => warn!("charger not set: {other:02x?}"),
    }
    esp_alloc::heap_allocator!(
        #[esp_hal::ram(reclaimed)]
        size: esp_bootloader_esp_idf::RECLAIMED_MEMORY_SIZE
    );
    esp_alloc::heap_allocator!(size: HEAP_BYTES);
    let timers = TimerGroup::new(radio.timers);
    esp_rtos::start(timers.timer0);

    static FRAME: ConstStaticCell<[Frame; 1]> = ConstStaticCell::new([Frame::EMPTY]);
    static FRAMES: StaticCell<Channel<'static, CriticalSectionRawMutex, Frame>> = StaticCell::new();
    static STACK: StaticCell<Stack<DISPLAY_STACK_BYTES>> = StaticCell::new();
    static EXECUTOR: StaticCell<Executor> = StaticCell::new();
    let (frames, to_show) = FRAMES.init(Channel::new(FRAME.take())).split();
    esp_rtos::start_second_core(radio.second_core, STACK.init(Stack::new()), move || {
        EXECUTOR
            .init(Executor::new())
            .run(|spawner| spawner.spawn(show_frames(board, to_show).expect("started once")))
    });
    let Controls {
        left,
        right,
        green,
        touch,
    } = controls;
    spawner.spawn(watch_buttons([left, right, green], timers.wdt).expect("started once"));
    spawner.spawn(watch_air(radio.thermometer).expect("started once"));
    spawner.spawn(play(radio.buzzer).expect("started once"));
    spawner.spawn(listen(radio.microphone).expect("started once"));
    if let Some(touch) = touch {
        spawner.spawn(watch_touch(touch).expect("started once"));
    }

    let meter = radio.meter.filter(|_| has_battery);
    let limit = settings.map_or(Limit::USUAL, |settings| settings.charges_to);
    if meter.is_some() || !has_battery {
        spawner.spawn(watch_battery(meter, limit).expect("started once"));
    }
    let mut keeper = Keeper::new(
        settings.ok().map(|settings| settings.key.owner()),
        frames,
        &radio.clock,
        &TIME,
        &EVENTS,
        &FINGERS,
        &LEFT,
    );
    spawner.spawn(watch_clock(radio.clock).expect("started once"));
    spawner.spawn(hear_cable(radio.cable, kept, settings.is_ok()).expect("started once"));
    let work = async {
        match settings {
            Ok(settings) => {
                let stack = wifi::start(spawner, radio.wifi, Some(&settings));
                let updates = Updates::new(trial, radio.flash);
                stay_connected(stack, &settings, &mut keeper, updates).await
            }
            Err(name) => {
                warn!("setting {name} is missing or wrong");
                NEWS.send(News::Lost(Trouble::NoSettings)).await;
                select(forget_events(), WANTS_RADIO.wait()).await;
                wifi::start(spawner, radio.wifi, None);
                forget_events().await
            }
        }
    };
    select(work, IS_EMPTY.wait()).await;
    warn!("the battery is empty");
    keeper.lose();
    keeper.draw().await;
    NEWS.send(News::Sleep).await;
    IS_OFF.wait().await;
    board::sleep(radio.bus)
}

fn read_settings(flash: FLASH<'_>) -> &'static [u8] {
    static STORED: StaticCell<[[u8; 4]; MAX_SETTINGS / 4]> = StaticCell::new();
    let mut words = [u32::MAX; MAX_SETTINGS / 4];
    Flash::new(flash, Default::default())
        .expect("no flash")
        .read(SETTINGS_OFFSET, &mut words)
        .expect("flash not readable");
    STORED.init(words.map(u32::to_le_bytes)).as_flattened()
}

async fn stay_connected(
    stack: embassy_net::Stack<'static>,
    settings: &Settings<'_>,
    keeper: &mut Keeper,
    updates: Updates,
) -> ! {
    static BUFFERS: ConstStaticCell<Buffers> = ConstStaticCell::new(Buffers::EMPTY);
    let buffers = BUFFERS.take();
    let updates = RefCell::new(updates);
    let mut search = Search::new(settings.host);
    let (mut connection, mut session) = (0, 0);
    loop {
        let now = Instant::now().as_secs();
        let has_cable = HAS_CABLE.load(Ordering::Relaxed);
        let address = match search.next(now, wifi::network(stack), has_cable) {
            Next::Meet(address) => address,
            Next::Knock(addresses) => {
                info!("knocks at {addresses:?}");
                let room = &mut buffers.from_network;
                let knock = knock(stack, settings.port, &addresses, room);
                let open = keeper.until(knock).await;
                search.answered(open.into_iter().flatten().collect());
                continue;
            }
            Next::Wait(seconds) => {
                keeper.until(Timer::after_secs(seconds)).await;
                continue;
            }
        };
        let lost = Session {
            connection,
            session: &mut session,
            stack,
            settings,
            address,
            keeper,
            events: &EVENTS,
            fingers: &FINGERS,
            copied: &COPIED,
            updates: &updates,
            time: &TIME,
        }
        .run(buffers, async || {
            info!("has the key: {address:?}");
            search.proved();
            HAS_SERVER.signal(());
            KNOWS_NO_LIMIT.signal(());
            NEWS.send(News::Connected).await;
        })
        .await;
        SPEAKER.lose_server();
        MICROPHONE.lose_server();
        warn!("no connection: {lost:?}");
        if lost == Lost::Replaced {
            start_new_version();
        }
        keeper.trouble = search.lost(lost.trouble(), Instant::now().as_secs());
        NEWS.send(News::Lost(keeper.trouble)).await;
        connection += 1;
    }
}

/// By a panic, which takes the voltage off the panel first.
fn start_new_version() -> ! {
    panic!("on purpose, to start the new version");
}

/// Nobody has to know what happens on a screen without settings.
async fn forget_events() -> ! {
    loop {
        EVENTS.receive().await;
    }
}

/// Runs on the second core, so that waiting for the display does not hold up the radio.
#[embassy_executor::task]
async fn show_frames(board: Board, frames: Receiver<'static, CriticalSectionRawMutex, Frame>) {
    if let Err(failure) = try_to_show(board, frames).await {
        panic!("display failed: {failure:?}");
    }
}

async fn try_to_show(
    board: Board,
    mut frames: Receiver<'static, CriticalSectionRawMutex, Frame>,
) -> Result<()> {
    let mut page = Page::start(board)?;
    let mut trouble = Some(match NEWS.try_receive() {
        Ok(News::Lost(trouble)) => trouble,
        _ => Trouble::NoServer,
    });
    let mut troubles = Troubles::default();
    let mut must_sleep = false;
    loop {
        still_alive();
        if must_sleep && !page.is_changing() {
            page.stop()?;
            IS_OFF.signal(());
            return pending().await;
        }
        for ticket in page.advance()?.into_iter().flatten() {
            EVENTS.send(Event::Done(ticket)).await;
        }
        IS_CHANGING.store(page.is_changing(), Ordering::Relaxed);
        let now = Instant::now().as_secs();
        troubles.hear(trouble.map(|trouble| trouble.unless(wifi::trouble())), now);
        page.tell(troubles.notice(now, page.has_picture(), page.notice()))?;
        match select3(frames.receive(), NEWS.receive(), next_look(&page)).await {
            Either3::First(frame) if page.has_room(frame.order, frame.area)? => {
                match frame.order {
                    Order::ReadBack => copy(&mut page, &frame).await?,
                    _ => page.take(&frame)?,
                }
                frame.receive_done();
            }
            Either3::First(_) => next_look(&page).await,
            Either3::Second(News::Touched) => page.wake()?,
            Either3::Second(News::Temperature(celsius)) => page.set_temperature(celsius),
            Either3::Second(News::Sleep) => must_sleep = true,
            Either3::Second(News::Connected) => trouble = None,
            Either3::Second(News::Lost(now)) => trouble = Some(now),
            Either3::Third(()) => {}
        }
    }
}

fn next_look(page: &Page) -> Timer {
    let alive = Instant::now() + SIGN_OF_LIFE;
    Timer::at(page.next_look().map_or(alive, |look| look.min(alive)))
}

/// Reads an area from the display chip and passes it on row by row, to need no memory for it.
async fn copy(page: &mut Page, frame: &Frame) -> Result<()> {
    let Frame {
        area,
        ticket: Some(ticket),
        ..
    } = *frame
    else {
        return Ok(());
    };
    COPIED.clear();
    let event = Event::Read {
        connection: ticket.connection,
        area,
    };
    EVENTS.send(event).await;
    for y in area.y..area.y + area.height {
        still_alive();
        let row = Area {
            y,
            height: 1,
            ..area
        };
        let (bytes, count) = page.read_back(row)?;
        let written = COPIED.write_all(&bytes[..count]);
        if with_timeout(COPY_WITHIN, written).await.is_err() {
            return Ok(());
        }
    }
    Ok(())
}

#[embassy_executor::task]
async fn watch_touch(mut touch: Touch) {
    let (mut count, mut reported) = (0, Instant::now());
    let mut taps = Taps::default();
    let mut push = |hand| {
        if taps.hear(hand, Instant::now().as_millis()) {
            SPEAKER.tap();
        }
        MICROPHONE.touched();
        FINGERS.push(hand);
    };
    loop {
        let quiet = if count == 0 {
            SIGN_OF_LIFE
        } else {
            TOUCH_PAUSE
        };
        select(touch.wait(), Timer::after(quiet)).await;
        if let Some(hand) = next_report(&mut touch).await {
            if count == 0 && hand.count() > 0 {
                SPEAKER.land();
            }
            if hand.count() > count {
                NEWS.try_send(News::Touched).unwrap_or(());
            }
            (count, reported) = (hand.count(), Instant::now());
            push(hand);
        } else if count > 0 && reported.elapsed() >= LONGEST_TOUCH_SILENCE {
            warn!("touch: no report, so {count} fingers count as lifted");
            count = 0;
            push(Hand::NONE);
        }
    }
}

async fn next_report(touch: &mut Touch) -> Option<Hand> {
    for _ in 0..TOUCH_TRIES {
        if let Ok(Some(hand)) = touch.poll() {
            return Some(hand);
        }
        Timer::after(TOUCH_TRY_AGAIN).await;
    }
    None
}

/// * `buttons` - from left to right, low while pressed
#[embassy_executor::task]
async fn watch_buttons(mut buttons: [Input<'static>; 3], mut watchdog: Wdt<TIMG0<'static>>) {
    watchdog.set_timeout(MwdtStage::Stage0, PATIENCE);
    watchdog.enable();
    let (mut are_down, mut were_down) = ([false; 3], [false; 3]);
    loop {
        if are_down.contains(&true) {
            Timer::after(TOUCH_PAUSE).await;
        } else {
            let pressed = select_array(buttons.each_mut().map(|button| button.wait_for_low()));
            select(pressed, Timer::after(SIGN_OF_LIFE)).await;
        }
        watchdog.feed();
        are_down = buttons.each_ref().map(|button| button.is_low());
        were_down = array::from_fn(|which| {
            are_down[which] && (were_down[which] || report(ToServer::Button(which as u8)))
        });
    }
}

#[embassy_executor::task]
async fn watch_air(thermometer: Thermometer) {
    let mut told = None;
    loop {
        let pause = Timer::after(TEMPERATURE_EVERY);
        if let Either::First(()) = select(HAS_SERVER.wait(), pause).await {
            told = None;
        }
        thermometer.ask();
        Timer::after_millis(Thermometer::TAKES_MS.into()).await;
        let air = thermometer.answer();
        let celsius = air.map(Air::celsius);
        TIME.set_celsius(celsius);
        NEWS.send(News::Temperature(celsius)).await;
        if let Some(air) = air.filter(|air| air.is_news(told))
            && report(ToServer::Air(air))
        {
            told = Some(air);
        }
    }
}

#[embassy_executor::task]
async fn play(buzzer: Buzzer) {
    SPEAKER.play(buzzer).await
}

#[embassy_executor::task]
async fn listen(microphone: Microphone) {
    static ROOM: ConstStaticCell<[u8; MOST_PIECE]> = ConstStaticCell::new([0; MOST_PIECE]);
    let give =
        |size| EVENTS.free_capacity() > MOST_AREAS && EVENTS.try_send(Event::Sound(size)).is_ok();
    MICROPHONE.run(microphone, SPEED, ROOM.take(), give).await
}

#[embassy_executor::task]
async fn watch_clock(clock: Clock) {
    TIME.follow(clock, |told| {
        report(told);
    })
    .await
}

#[embassy_executor::task]
async fn hear_cable(cable: UartRx<'static, Blocking>, kept: &'static [u8], has_settings: bool) {
    cable::listen(cable, kept, has_settings).await
}

/// * `meter` - missing if there is no battery
#[embassy_executor::task]
async fn watch_battery(mut meter: Option<Meter>, limit: Limit) {
    let mut looks = Ticker::every(POWER_PAUSE);
    let (mut seen, mut told, mut millivolts) = (None, None, None);
    let mut gauge = Gauge::default();
    let (mut had_usb, mut next_try) = (false, Instant::MIN);
    let mut news = None;
    loop {
        looks.next().await;
        let registers = meter.as_ref().and_then(|meter| meter.charger().ok());
        let power = match (&meter, registers) {
            (None, _) => Some(Power::NoBattery),
            (_, Some([status, faults])) => Some(Power::of_charger(status, faults)),
            _ => None,
        };
        let has_usb = !matches!(power, None | Some(Power::Battery | Power::NoBattery));
        if has_usb && Instant::now() >= next_try && !IS_CHANGING.load(Ordering::Relaxed) {
            let kept = meter.as_ref().and_then(|meter| meter.keep_to(limit));
            let is_kept = kept.is_some_and(|kept| kept.outcome != Outcome::Off);
            if !is_kept {
                next_try = Instant::now() + CHARGER_TRY_AGAIN;
            }
            if !had_usb || kept.is_none_or(|kept| kept.outcome != Outcome::Right) {
                info!("charger: {kept:02x?}");
                news = kept.or(news);
                KNOWS_NO_LIMIT.signal(());
            }
            had_usb = true;
        }
        if let Some(kept) = news
            && KNOWS_NO_LIMIT.try_take().is_some()
            && !report(ToServer::Charger(kept))
        {
            KNOWS_NO_LIMIT.signal(());
        }
        had_usb &= has_usb;
        let is_sure = power == seen;
        seen = power;
        let Some(power) = power.filter(|_| is_sure) else {
            continue;
        };
        SPEAKER.set_cable(power != Power::Battery);
        HAS_CABLE.store(power != Power::Battery, Ordering::Relaxed);
        if told.is_some_and(|(last, at): (Power, Instant)| {
            last == power && at.elapsed() < BATTERY_EVERY
        }) {
            continue;
        }
        if !IS_CHANGING.load(Ordering::Relaxed) {
            let measured = meter.as_mut().and_then(|meter| meter.millivolts().ok());
            if !IS_CHANGING.load(Ordering::Relaxed) {
                millivolts = measured.or(millivolts);
            }
        }
        let battery = match (power, millivolts) {
            (Power::NoBattery, _) => Battery {
                power,
                millivolts: 0,
            },
            (_, Some(millivolts)) => Battery {
                power: power.within(limit, millivolts),
                millivolts,
            },
            _ => continue,
        };
        if report(ToServer::Battery(battery)) {
            info!("{battery:?}, charger {registers:02x?}");
            told = Some((power, Instant::now()));
            let left = gauge.hear(battery);
            LEFT.lock(|level| level.set(left));
            if left == Level::Empty {
                IS_EMPTY.signal(());
            }
        }
    }
}

/// Returns whether there was room for the message, next to the areas that may still get done.
fn report(message: ToServer<'static>) -> bool {
    EVENTS.free_capacity() > MOST_AREAS && EVENTS.try_send(Event::Input(message)).is_ok()
}
