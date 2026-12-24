#![no_std]
#![no_main]

use e1003::{
    board::{Board, Controls, Result},
    canvas::Canvas,
    digits::Digits,
    display::Display,
    frames::Frames,
    stepped::{Plan, QUICK_STEP, SteppedVideo},
    touch::Finger,
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, main, time::Rate};
use it8951::{Area, Gray, Levels, Progress, Scans, quick_step, step, still};
use log::{error, info};
use static_cell::StaticCell;

esp_bootloader_esp_idf::esp_app_desc!();

static APPROVED: &[u8] = include_bytes!("../../assets/short.clip");
static SELECTIVE: &[u8] = include_bytes!("../../assets/short-selective.clip");
static RISING: &[u8] = include_bytes!("../../assets/short-rising.clip");
static BARE: &[u8] = include_bytes!("../../assets/short-bare.clip");
static STILL: &[u8] = include_bytes!("../../assets/page.still");

const PAGES: [Page; 7] = [
    Page::Clip(APPROVED),
    Page::Clip(SELECTIVE),
    Page::Clip(RISING),
    Page::Clip(BARE),
    Page::Stills,
    Page::Panel,
    Page::Wipe,
];

const CLIP: Area = Area {
    x: 616,
    y: 420,
    width: 640,
    height: 360,
};
const DESK: Area = Area {
    x: 536,
    y: 300,
    width: 800,
    height: 480,
};
const STILLS: [Area; 2] = [still_area(272), still_area(960)];
const CLIP_CELLS: usize = CLIP.width as usize * CLIP.height as usize / 8;
const DESK_CELLS: usize = DESK.width as usize * DESK.height as usize / 8;
const FULL: Scans = Scans::new(26).unwrap();
const NUMBER: Digits = Digits {
    x: 1620,
    y: 720,
    count: 1,
    block: 8,
};
const FPS: Digits = Digits {
    y: 772,
    count: 2,
    ..NUMBER
};

const SCAN_US: u32 = 12_200;
/// Time to draw and send the panel before the next step can start.
const HEAD_START_US: u32 = 18_000;
const PAUSE_US: u32 = 3_000_000;
const WIPE_PAUSE_US: u32 = 700_000;
/// 16 engines that each need 26 scans can start about 50 strips per second.
const WIPE_FPS: u32 = 50;
const STRIP: u16 = 16;
const STILL_SCANS: Scans = Scans::new(37).unwrap();
/// Then the panel goes off, so that it does not stay under voltage.
const PATIENCE_US: u32 = 600_000_000;

#[derive(Clone, Copy)]
enum Page {
    Clip(&'static [u8]),
    Stills,
    Panel,
    Wipe,
}

const fn still_area(x: u16) -> Area {
    Area {
        x,
        y: 180,
        width: 640,
        height: 688,
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Turn {
    Back,
    Forward,
}

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let (board, controls) = Board::with_controls(peripherals, Rate::from_mhz(10));
    info!("BOOT bench");
    match Display::start(board).and_then(|display| run(display, controls)) {
        Ok(()) => info!("OK"),
        Err(failure) => {
            error!("FAILED {failure:?}");
            trace::print();
        }
    }
    info!("DONE");
    loop {}
}

fn run(mut display: Display, mut controls: Controls) -> Result<()> {
    static PIXELS: StaticCell<[u32; DESK_CELLS]> = StaticCell::new();
    let pixels = PIXELS.init_with(|| [0; DESK_CELLS]);
    static CELLS: StaticCell<[u8; DESK_CELLS]> = StaticCell::new();
    let cells = CELLS.init_with(|| [0; DESK_CELLS]);

    let mut page = 0;
    let mut to_tour = PAGES.len();
    let mut active_us = trace::now_us();
    while trace::now_us().wrapping_sub(active_us) < PATIENCE_US {
        let is_tour = to_tour > 0;
        to_tour = to_tour.saturating_sub(1);
        info!("RESULT page {}", page + 1);
        match PAGES[page] {
            Page::Clip(_) => display.use_table(step)?,
            Page::Stills => display.use_table(still)?,
            Page::Panel | Page::Wipe => display.use_table(quick_step)?,
        };
        show_number(&mut display, NUMBER, page as u32 + 1)?;
        let turn = match PAGES[page] {
            Page::Clip(plan) => play(&mut display, &controls, &mut pixels[..CLIP_CELLS], plan)?,
            Page::Stills => show_stills(&mut display, &controls, is_tour)?,
            Page::Panel => operate(&mut display, &mut controls, pixels, cells, is_tour)?,
            Page::Wipe => wipe(&mut display, &controls)?,
        };
        let turn = turn.or(is_tour.then_some(Turn::Forward));
        let Some(turn) = turn else { continue };
        active_us = trace::now_us();
        page = match turn {
            Turn::Forward => (page + 1) % PAGES.len(),
            Turn::Back => (page + PAGES.len() - 1) % PAGES.len(),
        };
        while pressed(&controls).is_some() {}
    }
    display.stop()
}

fn pressed(controls: &Controls) -> Option<Turn> {
    match (controls.left.is_low(), controls.right.is_low()) {
        (true, _) => Some(Turn::Back),
        (_, true) => Some(Turn::Forward),
        _ => None,
    }
}

/// Waits, or returns the button that ended the wait.
fn wait(controls: &Controls, microseconds: u32) -> Option<Turn> {
    let from = trace::now_us();
    core::iter::from_fn(|| (trace::now_us().wrapping_sub(from) < microseconds).then_some(()))
        .find_map(|()| pressed(controls))
}

/// Plays the clip once, always to its end, so that every pixel is finished.
fn play(
    display: &mut Display,
    controls: &Controls,
    pixels: &mut [u32],
    plan: &'static [u8],
) -> Result<Option<Turn>> {
    let mut video = SteppedVideo::<Levels>::new(display, CLIP, pixels, QUICK_STEP);
    video.start()?;
    let from = trace::now_us();
    let (mut plan, mut turn, mut count) = (Plan::new(plan), None, 0);
    while !plan.is_empty() {
        plan = video.play(plan)?;
        turn = pressed(controls).or(turn);
        count += 1;
    }
    let fps_tenths = count * 10_000 / (trace::now_us().wrapping_sub(from) / 1000);
    video.stop()?;
    show_number(display, FPS, (fps_tenths + 5) / 10)?;
    info!("RESULT {}.{} fps", fps_tenths / 10, fps_tenths % 10);
    Ok(turn.or_else(|| wait(controls, PAUSE_US)))
}

/// Shows a picture in grays made from white on the left and made from black on the right.
fn show_stills(display: &mut Display, controls: &Controls, is_tour: bool) -> Result<Option<Turn>> {
    let pictures = STILLS.into_iter().zip(STILL.chunks_exact(STILL.len() / 2));
    pictures.clone().try_for_each(|(area, levels)| {
        display.paint_levels(area, |x, y| {
            let i = usize::from(y) * usize::from(area.width) + usize::from(x);
            let level = levels[i / 2] >> (4 * (1 - i % 2)) & 0xF;
            Gray::new(level).unwrap_or(Gray::WHITE)
        })
    })?;
    STILLS
        .into_iter()
        .try_for_each(|area| display.show(area, STILL_SCANS))?;
    display.settle()?;
    let patience_us = if is_tour { PAUSE_US } else { PATIENCE_US };
    let turn = wait(controls, patience_us);
    STILLS.into_iter().try_for_each(|area| {
        display.paint(area, |_, _| false)?;
        display.show(area, STILL_SCANS)
    })?;
    display.settle()?;
    Ok(turn)
}

/// Wipes a card to black and back to white in strips, each on an engine of its own.
fn wipe(display: &mut Display, controls: &Controls) -> Result<Option<Turn>> {
    let mut sweep = |is_black| -> Result<u32> {
        display.settle()?;
        display.paint(DESK, |_, _| is_black)?;
        let mut frames = Frames::per_second(WIPE_FPS);
        let from = trace::now_us();
        DESK.strips(STRIP).try_for_each(|strip| {
            frames.wait();
            display.show(strip, FULL)
        })?;
        let count = u32::from(DESK.width / STRIP);
        Ok(count * 10_000 / (trace::now_us().wrapping_sub(from) / 1000))
    };
    let fps_tenths = sweep(true)?;
    sweep(false)?;
    show_number(display, FPS, (fps_tenths + 5) / 10)?;
    info!("RESULT wipe {}.{} fps", fps_tenths / 10, fps_tenths % 10);
    Ok(wait(controls, WIPE_PAUSE_US))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Part {
    Slider,
    Switch,
    Button,
    Background,
}

/// State of a small control panel.
#[derive(Clone, Copy, PartialEq, Eq)]
struct Panel {
    volume: u16,
    is_on: bool,
    presses: u32,
    held: Option<Part>,
}

const TRACK: Area = area(60, 88, 500, 24);
const SWITCH: Area = area(60, 210, 160, 80);
const LAMP: Area = area(300, 200, 440, 100);
const BUTTON: Area = area(60, 350, 320, 90);
const KNOB: u16 = 72;
const LINE: u16 = 6;

const fn area(x: u16, y: u16, width: u16, height: u16) -> Area {
    Area {
        x,
        y,
        width,
        height,
    }
}

impl Panel {
    /// * `finger` - position on the display
    fn touched(self, finger: Finger) -> Self {
        let Finger::At(x, y) = finger else {
            return Self { held: None, ..self };
        };
        let (x, y) = (x.saturating_sub(DESK.x), y.saturating_sub(DESK.y));
        let is_new = self.held.is_none();
        let part = self.held.unwrap_or(match (x, y) {
            (_, 40..160) => Part::Slider,
            (0..260, 180..320) => Part::Switch,
            (0..400, 330..460) => Part::Button,
            _ => Part::Background,
        });
        Self {
            volume: match part {
                Part::Slider => x.saturating_sub(TRACK.x).min(TRACK.width),
                _ => self.volume,
            },
            is_on: self.is_on ^ (is_new && part == Part::Switch),
            presses: self.presses + u32::from(is_new && part == Part::Button),
            held: Some(part),
        }
    }

    fn draw(self, canvas: &mut Canvas) {
        canvas.clear();
        frame(canvas, TRACK, 12);
        let filled = Area {
            width: self.volume.max(24),
            ..TRACK
        };
        canvas.fill(filled, 12, true);
        let knob = area(TRACK.x + self.volume - KNOB / 2, 64, KNOB, KNOB);
        canvas.fill(knob, KNOB / 2, true);
        if self.held != Some(Part::Slider) {
            canvas.fill(inner(knob, 10), KNOB / 2 - 10, false);
        }
        number(canvas, 640, 70, 3, u32::from(self.volume / 5));

        let height = SWITCH.height - 24;
        let knob_x = match self.is_on {
            true => SWITCH.x + SWITCH.width - height - 12,
            false => SWITCH.x + 12,
        };
        canvas.fill(SWITCH, SWITCH.height / 2, true);
        if !self.is_on {
            canvas.fill(inner(SWITCH, LINE), SWITCH.height / 2 - LINE, false);
        }
        let knob = area(knob_x, SWITCH.y + 12, height, height);
        canvas.fill(knob, height / 2, !self.is_on);
        canvas.fill(LAMP, 20, true);
        if !self.is_on {
            canvas.fill(inner(LAMP, LINE), 20 - LINE, false);
        }

        canvas.fill(BUTTON, 24, true);
        if self.held != Some(Part::Button) {
            canvas.fill(inner(BUTTON, LINE), 24 - LINE, false);
        }
        number(canvas, 480, 365, 2, self.presses % 100);
    }
}

fn frame(canvas: &mut Canvas, area: Area, radius: u16) {
    canvas.fill(area, radius, true);
    canvas.fill(inner(area, LINE), radius - LINE, false);
}

const fn inner(area: Area, margin: u16) -> Area {
    Area {
        x: area.x + margin,
        y: area.y + margin,
        width: area.width - 2 * margin,
        height: area.height - 2 * margin,
    }
}

fn number(canvas: &mut Canvas, x: u16, y: u16, count: u16, number: u32) {
    let digits = Digits {
        x,
        y,
        count,
        block: 12,
    };
    canvas.draw(digits.area(), |x, y| digits.is_black(number, x, y));
}

/// Lets fingers operate the panel until a button of the device is pressed.
///
/// * `is_tour` - pretend that a finger moves the slider for a moment instead
fn operate(
    display: &mut Display,
    controls: &mut Controls,
    pixels: &mut [u32],
    cells: &mut [u8],
    is_tour: bool,
) -> Result<Option<Turn>> {
    let mut canvas = Canvas::new(cells, DESK.width);
    let mut video = SteppedVideo::<Progress<6>>::new(display, DESK, pixels, QUICK_STEP);
    video.start()?;
    let mut panel = Panel {
        volume: 200,
        is_on: false,
        presses: 0,
        held: None,
    };
    panel.draw(&mut canvas);
    let (mut is_moving, mut needs_cleaning) = (true, true);
    let (mut drawing_us, mut steps) = (0, 0_u32);
    let from = trace::now_us();
    let turn = loop {
        let elapsed = trace::now_us().wrapping_sub(from);
        if let Some(turn) = pressed(controls) {
            break Some(turn);
        }
        if (is_tour && elapsed > PAUSE_US) || elapsed > PATIENCE_US {
            break None;
        }
        let window_us = match is_moving {
            true => u32::from(Progress::<6>::PUSHES_PER_STEP) * SCAN_US - HEAD_START_US,
            false => 0,
        };
        let pretended = Finger::At(DESK.x + TRACK.x + (elapsed / 6000) as u16, DESK.y + 100);
        let touched = match is_tour {
            true => panel.touched(pretended),
            false => listen(controls, panel, window_us),
        };
        if touched != panel {
            let before = trace::now_us();
            panel = touched;
            panel.draw(&mut canvas);
            drawing_us = drawing_us.max(trace::now_us().wrapping_sub(before));
            is_moving = true;
        }
        if is_moving {
            is_moving = video.step(canvas.cells())?;
            needs_cleaning = true;
            steps += 1;
        } else if needs_cleaning && panel.held.is_none() {
            video.clean()?;
            needs_cleaning = false;
        }
    };
    info!("RESULT panel: {steps} steps, drawing at most {drawing_us} us");
    canvas.clear();
    while video.step(canvas.cells())? {}
    video.clean()?;
    video.stop()?;
    Ok(turn)
}

/// Returns the panel after what the fingers did in the meantime.
fn listen(controls: &mut Controls, panel: Panel, microseconds: u32) -> Panel {
    let from = trace::now_us();
    let mut panel = panel;
    loop {
        let finger = controls
            .touch
            .as_mut()
            .and_then(|touch| touch.poll().ok().flatten());
        panel = finger.map_or(panel, |finger| panel.touched(finger));
        if trace::now_us().wrapping_sub(from) >= microseconds {
            return panel;
        }
    }
}

fn show_number(display: &mut Display, digits: Digits, number: u32) -> Result<()> {
    display.paint(digits.area(), |x, y| digits.is_black(number, x, y))?;
    display.show(digits.area(), FULL)?;
    display.settle()
}
