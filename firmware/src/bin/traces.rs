//! Does in minutes what a day does to white, in twelve patches with another treatment each.
//!
//! All patches end white, on paper that nothing touched since the start: a good treatment is one
//! that nobody can see. Needs USB, so that a weak battery has no part in it.
#![no_std]
#![no_main]

use e1003::{
    board::{Board, COMMAND_CLOCK, Result, still_alive},
    care::{Care, rule},
    charger::Meter,
    digits::Digits,
    display::{Display, LAYER_BYTES, mirrored, mirrored_bits},
    panel::PANEL,
};
use esp_backtrace as _;
use esp_hal::{
    Config,
    clock::CpuClock,
    main,
    time::{Duration, Instant},
};
use it8951::{Area, Engine, Pushes, Scans};
use log::{error, info};
use protocol::Power;

esp_bootloader_esp_idf::esp_app_desc!();

const COLUMNS: u16 = 6;
const PITCH: [u16; 2] = [288, 560];
const FIRST: Area = Area {
    x: 80,
    y: 240,
    width: 224,
    height: 256,
};
const PATCH_BYTES: usize = FIRST.width as usize / 8 * FIRST.height as usize;
/// In °C. The table for a colder room is too long for the memory that we use.
const ROOM: core::ops::Range<f32> = 15.0..33.0;
/// An engine reads the levels of black and white during its first scan.
const LEVELS_FREE_AFTER: Duration = Duration::from_millis(12);
const REPORT_EVERY: Duration = Duration::from_secs(30);

/// In the order of the numbers on the glass, mixed so that nobody expects something of a place.
const PATCHES: [Patch; 12] = [
    patch(Care::Change, Some(Care::Refresh), 200),
    patch(Care::ShortTail, None, 600),
    patch(Care::Change, Some(Care::AllTheWay), 200),
    patch(Care::Change, None, 0),
    patch(Care::Change, Some(Care::Refresh), 600).then_flash(),
    patch(Care::Change, Some(Care::Refresh), 50),
    patch(Care::LongTail, None, 400),
    patch(Care::Change, Some(Care::Refresh), 600),
    patch(Care::Change, None, 600),
    patch(Care::Change, Some(Care::Refresh), 50).slowly(3500),
    patch(Care::Change, Some(Care::Gentle), 600),
    patch(Care::Change, Some(Care::Refresh), 200).then_flash(),
];

/// Pictures of one bit per pixel, next to each other in the memory.
#[derive(Clone, Copy)]
enum Layer {
    Letters,
    OtherLetters,
    Black,
    White,
}

/// Letters that change `rounds` times and then go away.
#[derive(Clone, Copy, Debug)]
struct Patch {
    change: Care,
    /// After each change.
    after: Option<Care>,
    rounds: u16,
    pause_ms: u64,
    flash: bool,
}

const fn patch(change: Care, after: Option<Care>, rounds: u16) -> Patch {
    Patch {
        change,
        after,
        rounds,
        pause_ms: 0,
        flash: false,
    }
}

impl Patch {
    const fn slowly(self, pause_ms: u64) -> Self {
        Self { pause_ms, ..self }
    }

    const fn then_flash(self) -> Self {
        Self {
            flash: true,
            ..self
        }
    }

    fn steps(self) -> impl Iterator<Item = (Layer, Care)> {
        let letters = [Layer::Letters, Layer::OtherLetters]
            .into_iter()
            .cycle()
            .take(self.rounds.into());
        let end = (self.rounds > 0).then_some(Layer::White);
        let flash = [Layer::Black, Layer::White]
            .into_iter()
            .filter(move |_| self.flash)
            .map(|layer| (layer, Care::Change));
        letters
            .chain(end)
            .flat_map(move |layer| {
                [Some(self.change), self.after]
                    .into_iter()
                    .flatten()
                    .map(move |care| (layer, care))
            })
            .chain(flash)
    }
}

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let (board, _, radio) = Board::with_radio(peripherals, COMMAND_CLOCK);
    info!("BOOT traces");
    let mut meter = radio.meter;
    let celsius = board.celsius.unwrap_or(PANEL.usual);
    let has_usb = report_power(meter.as_mut());
    if !has_usb {
        info!("RESULT not started: needs USB");
    } else if !ROOM.contains(&celsius) {
        info!("RESULT not started: {celsius} C is too cold or too warm");
    } else {
        let pushes = PANEL.pushes(Some(celsius), None);
        info!("RESULT {celsius} C: {pushes:?}");
        match Display::start(board).and_then(|display| wear(display, pushes, meter.as_mut())) {
            Ok(()) => info!("OK"),
            Err(failure) => error!("FAILED {failure:?}"),
        }
    }
    info!("DONE");
    loop {}
}

/// Returns whether the power comes from USB.
fn report_power(meter: Option<&mut Meter>) -> bool {
    let Some(meter) = meter else { return false };
    let power = meter
        .charger()
        .map(|[status, faults]| Power::of_charger(status, faults));
    info!(
        "RESULT power {power:?}, battery {:?} mV",
        meter.millivolts()
    );
    power.is_ok_and(|power| power != Power::Battery)
}

fn wear(mut display: Display, pushes: Pushes, mut meter: Option<&mut Meter>) -> Result<()> {
    (1..)
        .zip(places())
        .try_for_each(|(number, place)| show_number(&mut display, place, number))?;
    if !display.use_table(rule(pushes))? {
        info!("RESULT the chip did not store the table");
        return display.stop();
    }
    display.screen.use_one_bit_images(true)?;
    for layer in [
        Layer::Letters,
        Layer::OtherLetters,
        Layer::Black,
        Layer::White,
    ] {
        load(&mut display, layer)?;
    }

    let start = Instant::now();
    let mut steps = PATCHES.map(|patch| Some(patch.steps()));
    let mut due = [start; PATCHES.len()];
    let (mut levels, mut last_start, mut last_report) = (None, start, start);
    while steps.iter().any(Option::is_some) {
        still_alive();
        let busy = display.screen.busy_engines()?;
        for (i, (engine, place)) in Engine::all().zip(places()).enumerate() {
            if !engine.is_free(busy) || Instant::now() < due[i] {
                continue;
            }
            let Some((layer, care)) = steps[i].as_mut().and_then(Iterator::next) else {
                if steps[i].take().is_some() {
                    let seconds = start.elapsed().as_secs();
                    info!("RESULT {} after {seconds} s: {:?}", i + 1, PATCHES[i]);
                }
                continue;
            };
            if levels != Some(care.levels()) {
                while last_start.elapsed() < LEVELS_FREE_AFTER {}
                levels = Some(care.levels());
                display.screen.set_bit_levels(care.levels())?;
            }
            let scans = Scans::new(care.length(pushes) + PANEL.rest).expect("a room is warm");
            let address = address(&display, layer);
            display
                .screen
                .start_engine(engine, address, mirrored(place), scans)?;
            last_start = Instant::now();
            due[i] = last_start + Duration::from_millis(PATCHES[i].pause_ms);
        }
        if last_report.elapsed() > REPORT_EVERY {
            last_report = Instant::now();
            if !report_power(meter.as_deref_mut()) {
                info!("RESULT stopped: USB is gone");
                break;
            }
        }
    }
    display.stop()?;
    report_power(meter);
    Ok(())
}

fn places() -> impl Iterator<Item = Area> {
    (0..PATCHES.len() as u16).map(|i| Area {
        x: FIRST.x + i % COLUMNS * PITCH[0],
        y: FIRST.y + i / COLUMNS * PITCH[1],
        ..FIRST
    })
}

fn show_number(display: &mut Display, place: Area, number: u32) -> Result<()> {
    let digits = Digits {
        x: place.x + 32,
        y: place.y + place.height + 60,
        count: 2,
        block: 20,
    };
    display.paint(digits.area(), |x, y| digits.is_black(number, x, y))?;
    display.show(digits.area(), Scans::new(26).expect("not 0"))?;
    display.settle()
}

fn load(display: &mut Display, layer: Layer) -> Result<()> {
    let mut bytes = [0; PATCH_BYTES];
    for (i, byte) in bytes.iter_mut().enumerate() {
        let across = i % usize::from(FIRST.width / 8) * 8;
        let y = (i / usize::from(FIRST.width / 8)) as u16;
        *byte = (across..across + 8).fold(0, |byte, x| {
            byte << 1 | u8::from(!is_black(layer, x as u16, y))
        });
    }
    let address = address(display, layer);
    display.screen.load_into(address)?;
    places().try_for_each(|place| {
        let words = mirrored_bits(&bytes, place.width);
        display.screen.load_bits(mirrored(place), words)
    })
}

/// The upper third stays white. Below are numbers as thick as those of a clock, and thin ones.
fn is_black(layer: Layer, x: u16, y: u16) -> bool {
    let [large, small] = match layer {
        Layer::Letters => [1234, 1_234_567_890],
        Layer::OtherLetters => [5678, 2_468_013_579],
        Layer::Black => return true,
        Layer::White => return false,
    };
    [
        (large, 16, 96, 4, 12),
        (small, 32, 176, 10, 4),
        (small, 32, 212, 10, 4),
    ]
    .into_iter()
    .any(|(number, left, top, count, block)| {
        let digits = Digits {
            x: left,
            y: top,
            count,
            block,
        };
        let Area { width, height, .. } = digits.area();
        (left..left + width).contains(&x)
            && (top..top + height).contains(&y)
            && digits.is_black(number, x - left, y - top)
    })
}

fn address(display: &Display, layer: Layer) -> u32 {
    display.buffer + layer as u32 * LAYER_BYTES
}
