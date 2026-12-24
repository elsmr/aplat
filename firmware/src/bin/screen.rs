#![no_std]
#![no_main]

use core::{array, future::pending};

use e1003::{
    board::{Board, COMMAND_CLOCK, Controls, Result, still_alive},
    notice,
    page::{Frame, Page},
    session::{Buffers, Event, Events, Frames, Session},
    touch::Finger,
    wifi,
};
use embassy_executor::Spawner;
use embassy_futures::select::{Either, select, select3};
use embassy_sync::{
    blocking_mutex::raw::CriticalSectionRawMutex,
    zerocopy_channel::{Channel, Receiver},
};
use embassy_time::{Duration, Instant, Timer};
use esp_backtrace as _;
use esp_hal::{
    Config,
    clock::CpuClock,
    flash::Flash,
    peripherals::{FLASH, TIMG0},
    system::Stack,
    timer::timg::{MwdtStage, TimerGroup, Wdt},
};
use esp_rtos::embassy::Executor;
use log::{info, warn};
use protocol::{Contact, MAX_SETTINGS, Settings, ToServer, pause_after, touch_between};
use static_cell::{ConstStaticCell, StaticCell};

esp_bootloader_esp_idf::esp_app_desc!();

const SETTINGS_OFFSET: u32 = 0x9000;
/// Next to the memory that the bootloader leaves behind.
const HEAP_BYTES: usize = 36 * 1024;
const DISPLAY_STACK_BYTES: usize = 8 * 1024;
/// How often to tell the watchdogs that all is well while nothing happens.
const SIGN_OF_LIFE: Duration = Duration::from_secs(3);
/// One per engine and one that waits.
const MOST_AREAS: usize = 17;
/// Between looks at a finger, for at most 60 moves per second.
const TOUCH_PAUSE: Duration = Duration::from_micros(16_700);
/// Then the device restarts, because the network part hangs.
const PATIENCE: esp_hal::time::Duration = esp_hal::time::Duration::from_secs(30);

static EVENTS: Events = Events::new();

#[esp_hal::main]
async fn main(spawner: Spawner) -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let (board, controls, radio) = Board::with_radio(peripherals, COMMAND_CLOCK);
    info!("BOOT screen");
    esp_alloc::heap_allocator!(
        #[esp_hal::ram(reclaimed)]
        size: esp_bootloader_esp_idf::RECLAIMED_MEMORY_SIZE
    );
    esp_alloc::heap_allocator!(size: HEAP_BYTES);
    let stored = read_settings(radio.flash);
    let timers = TimerGroup::new(radio.timers);
    esp_rtos::start(timers.timer0);

    static FRAME: ConstStaticCell<[Frame; 1]> = ConstStaticCell::new([Frame::EMPTY]);
    static FRAMES: StaticCell<Channel<'static, CriticalSectionRawMutex, Frame>> = StaticCell::new();
    static STACK: StaticCell<Stack<DISPLAY_STACK_BYTES>> = StaticCell::new();
    static EXECUTOR: StaticCell<Executor> = StaticCell::new();
    let (mut frames, to_show) = FRAMES.init(Channel::new(FRAME.take())).split();
    esp_rtos::start_second_core(radio.second_core, STACK.init(Stack::new()), move || {
        EXECUTOR
            .init(Executor::new())
            .run(|spawner| spawner.spawn(show_frames(board, to_show).expect("started once")))
    });
    spawner.spawn(watch_input(controls, timers.wdt).expect("started once"));

    match Settings::parse(stored) {
        Ok(settings) => {
            tell(&mut frames, "Connecting").await;
            let stack = wifi::join(spawner, radio.wifi, &settings);
            stay_connected(stack, &settings, frames).await
        }
        Err(name) => {
            warn!("setting {name} is missing or wrong");
            let text = match name {
                "wifi" => "Setting missing or wrong: wifi",
                "password" => "Setting missing or wrong: password",
                "server" => "Setting missing or wrong: server",
                "id" => "Setting missing or wrong: id",
                _ => "Setting missing or wrong: key",
            };
            tell(&mut frames, text).await;
            forget_events().await
        }
    }
}

fn read_settings(flash: FLASH<'static>) -> &'static [u8] {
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
    mut frames: Frames,
) -> ! {
    static BUFFERS: ConstStaticCell<Buffers> = ConstStaticCell::new(Buffers::EMPTY);
    let buffers = BUFFERS.take();
    let (mut failures, mut has_page, mut told) = (0, false, None);
    for number in 0.. {
        let mut is_welcome = false;
        let session = Session {
            number,
            stack,
            settings,
            frames: &mut frames,
            events: &EVENTS,
        };
        let lost = session.run(buffers, || is_welcome = true).await;
        warn!("no connection: {lost:?}");
        if is_welcome {
            (failures, has_page, told) = (0, true, None);
        }
        if told != Some(lost) {
            match has_page {
                true => show(&mut frames, notice::write_sign).await,
                false => tell(&mut frames, lost.text()).await,
            }
            told = Some(lost);
        }
        let pause = Timer::after_secs(pause_after(failures));
        select(pause, forget_events()).await;
        failures += 1;
    }
    unreachable!()
}

async fn tell(frames: &mut Frames, text: &str) {
    show(frames, |frame| notice::write(frame, text)).await
}

async fn show(frames: &mut Frames, write: impl FnOnce(&mut Frame)) {
    let mut frame = frames.send().await;
    write(&mut frame);
    frame.send_done();
}

/// Nobody has to know what happens while there is no connection.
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
    loop {
        still_alive();
        for ticket in page.advance()?.into_iter().flatten() {
            EVENTS.send(Event::Done(ticket)).await;
        }
        let alive = Instant::now() + SIGN_OF_LIFE;
        let look = page.next_look().map_or(alive, |look| look.min(alive));
        match select(frames.receive(), Timer::at(look)).await {
            Either::First(frame) if page.has_room(frame.area) => {
                page.show(&frame)?;
                frame.receive_done();
            }
            Either::First(_) => Timer::at(look).await,
            Either::Second(()) => {}
        }
    }
}

#[embassy_executor::task]
async fn watch_input(controls: Controls, mut watchdog: Wdt<TIMG0<'static>>) {
    let Controls {
        mut left,
        mut right,
        mut green,
        mut touch,
    } = controls;
    watchdog.set_timeout(MwdtStage::Stage0, PATIENCE);
    watchdog.enable();
    let (mut finger, mut told) = (None, None);
    let (mut are_down, mut were_down) = ([false; 3], [false; 3]);
    loop {
        if finger.is_some() || told.is_some() || are_down.contains(&true) {
            Timer::after(TOUCH_PAUSE).await;
        } else {
            let touched = async {
                match &mut touch {
                    Some(touch) => touch.wait().await,
                    None => pending().await,
                }
            };
            let pressed = select3(
                left.wait_for_low(),
                right.wait_for_low(),
                green.wait_for_low(),
            );
            select3(touched, pressed, Timer::after(SIGN_OF_LIFE)).await;
        }
        watchdog.feed();
        finger = match touch.as_mut().and_then(|touch| touch.poll().ok().flatten()) {
            Some(Finger::At { x, y, fingers }) => Some(Contact { fingers, x, y }),
            Some(Finger::Lifted) => None,
            None => finger,
        };
        if touch_between(told, finger).is_none_or(|touch| report(ToServer::Touch(touch))) {
            told = finger;
        }
        are_down = [&left, &right, &green].map(|button| button.is_low());
        were_down = array::from_fn(|which| {
            are_down[which] && (were_down[which] || report(ToServer::Button(which as u8)))
        });
    }
}

/// Returns whether there was room for the message, next to the areas that may still get done.
fn report(message: ToServer<'static>) -> bool {
    EVENTS.free_capacity() > MOST_AREAS && EVENTS.try_send(Event::Input(message)).is_ok()
}
