#![no_std]
#![no_main]

use e1003::{
    board::{Board, Controls, Result},
    digits::Digits,
    display::Display,
    stepped::{DEEP_CLEANING, HASTY_STEP, Plan, QUICK_STEP, SteppedVideo},
    touch::Finger,
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, main, time::Rate};
use it8951::{Area, Levels, Progress, Scans, quick_step, step};
use log::{error, info};
use static_cell::StaticCell;

esp_bootloader_esp_idf::esp_app_desc!();

static NORMAL: &[u8] = include_bytes!("../../assets/normal.clip");
static SHORT: &[u8] = include_bytes!("../../assets/short.clip");

const PAGES: [Page; 6] = [
    Page::Clip {
        packed: NORMAL,
        scans: HASTY_STEP,
        is_deep: false,
    },
    Page::Clip {
        packed: NORMAL,
        scans: HASTY_STEP,
        is_deep: true,
    },
    Page::Clip {
        packed: SHORT,
        scans: QUICK_STEP,
        is_deep: false,
    },
    Page::Clip {
        packed: SHORT,
        scans: QUICK_STEP,
        is_deep: true,
    },
    Page::QuickDrag,
    Page::Drag,
];

const CLIP: Area = Area {
    x: 616,
    y: 420,
    width: 640,
    height: 360,
};
const DESK: Area = Area {
    x: 488,
    y: 300,
    width: 896,
    height: 512,
};
const CLIP_CELLS: usize = CLIP.width as usize * CLIP.height as usize / 8;
const DESK_CELLS: usize = DESK.width as usize * DESK.height as usize / 8;
const BOX: u16 = 160;
const FULL: Scans = Scans::new(26).unwrap();
const NUMBER: Digits = Digits {
    x: 1396,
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
/// Time to read the finger and send the box before the next step can start.
const HEAD_START_US: u32 = 14_000;
const QUIET_US: u32 = 1_500_000;
const PAUSE_US: u32 = 3_000_000;
/// Then the panel goes off, so that it does not stay under voltage.
const PATIENCE_US: u32 = 600_000_000;

#[derive(Clone, Copy)]
enum Page {
    Clip {
        packed: &'static [u8],
        scans: Scans,
        is_deep: bool,
    },
    QuickDrag,
    Drag,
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

    let mut page = 0;
    let mut to_tour = PAGES.len();
    let mut active_us = trace::now_us();
    while trace::now_us().wrapping_sub(active_us) < PATIENCE_US {
        let is_tour = to_tour > 0;
        to_tour = to_tour.saturating_sub(1);
        info!("RESULT page {}", page + 1);
        let turn = match PAGES[page] {
            Page::Clip {
                packed,
                scans,
                is_deep,
            } => {
                display.use_table(step)?;
                show_number(&mut display, NUMBER, page as u32 + 1)?;
                let pixels = &mut pixels[..CLIP_CELLS];
                play(&mut display, &controls, pixels, packed, scans, is_deep)?
            }
            Page::QuickDrag => {
                display.use_table(quick_step)?;
                show_number(&mut display, NUMBER, page as u32 + 1)?;
                drag::<6>(&mut display, &mut controls, pixels, QUICK_STEP, is_tour)?
            }
            Page::Drag => {
                display.use_table(step)?;
                show_number(&mut display, NUMBER, page as u32 + 1)?;
                drag::<4>(&mut display, &mut controls, pixels, HASTY_STEP, is_tour)?
            }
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

/// Plays a clip once, always to its end, so that every pixel is finished.
fn play(
    display: &mut Display,
    controls: &Controls,
    pixels: &mut [u32],
    packed: &[u8],
    scans: Scans,
    is_deep: bool,
) -> Result<Option<Turn>> {
    let (count, packed) = packed.split_at(2);
    let count = u32::from(u16::from_le_bytes([count[0], count[1]]));
    let mut video = SteppedVideo::<Levels>::new(display, CLIP, pixels, scans);
    video.start()?;
    let from = trace::now_us();
    let (plan, turn) = (0..count).try_fold((Plan::new(packed), None), |(plan, turn), _| {
        Ok((video.play(plan)?, pressed(controls).or(turn)))
    })?;
    let fps_tenths = count * 10_000 / (trace::now_us().wrapping_sub(from) / 1000);
    let turn = turn.or_else(|| wait(controls, QUIET_US));
    if is_deep && !plan.is_empty() {
        video.pace(DEEP_CLEANING);
        core::iter::successors(Some(Ok(plan)), |plan| match plan {
            Ok(plan) if !plan.is_empty() => Some(video.play(*plan)),
            _ => None,
        })
        .try_for_each(|plan| plan.map(|_| ()))?;
    }
    video.stop()?;
    show_number(display, FPS, (fps_tenths + 5) / 10)?;
    info!("RESULT {}.{} fps", fps_tenths / 10, fps_tenths % 10);
    Ok(turn.or_else(|| wait(controls, PAUSE_US)))
}

/// Lets a finger move a box until a button is pressed.
///
/// * `is_tour` - let the box move by itself for a moment instead
fn drag<const STEPS: u32>(
    display: &mut Display,
    controls: &mut Controls,
    pixels: &mut [u32],
    scans: Scans,
    is_tour: bool,
) -> Result<Option<Turn>> {
    let columns = usize::from(DESK.width) / 8;
    let mut video = SteppedVideo::<Progress<STEPS>>::new(display, DESK, pixels, scans);
    video.start()?;
    let mut place = [(DESK.width - BOX) / 2, (DESK.height - BOX) / 2];
    let mut grip = None;
    let mut is_moving = true;
    let mut needs_cleaning = true;
    let mut work_us = 0;
    let from = trace::now_us();
    let turn = loop {
        let started = trace::now_us();
        let step_us = match is_moving {
            true => u32::from(Progress::<STEPS>::PUSHES_PER_STEP) * SCAN_US - HEAD_START_US,
            false => 0,
        };
        let has_news = follow(controls, &mut place, &mut grip, started, step_us);
        let has_news = has_news || is_tour;
        if is_tour {
            place[0] = (trace::now_us().wrapping_sub(from) / 5000) as u16;
            if place[0] > DESK.width - BOX {
                break None;
            }
        }
        if let Some(turn) = pressed(controls) {
            break Some(turn);
        }
        if is_moving || has_news {
            let before = trace::now_us();
            is_moving = video.step_towards(|i| !box_part(place, i % columns, i / columns))?;
            work_us = work_us.max(trace::now_us().wrapping_sub(before));
            needs_cleaning |= is_moving;
        } else if needs_cleaning && grip.is_none() {
            video.clean()?;
            needs_cleaning = false;
        } else if trace::now_us().wrapping_sub(from) > PATIENCE_US {
            break None;
        }
    };
    info!("RESULT drag with {STEPS} steps, longest update {work_us} us");
    while video.step_towards(|_| 0xFF)? {}
    video.clean()?;
    video.stop()?;
    Ok(turn)
}

/// Moves the box with the finger for some time.
///
/// Returns whether the box moved.
fn follow(
    controls: &mut Controls,
    place: &mut [u16; 2],
    grip: &mut Option<[u16; 2]>,
    from: u32,
    microseconds: u32,
) -> bool {
    let before = *place;
    loop {
        let finger = controls
            .touch
            .as_mut()
            .and_then(|touch| touch.poll().ok().flatten());
        match finger {
            Some(Finger::Lifted) => *grip = None,
            Some(Finger::At(x, y)) => {
                let at = [x.saturating_sub(DESK.x), y.saturating_sub(DESK.y)];
                let held = *grip.get_or_insert_with(|| {
                    info!("RESULT finger at {x} {y}");
                    let offset = [at[0].wrapping_sub(place[0]), at[1].wrapping_sub(place[1])];
                    match offset.iter().all(|&offset| offset < BOX) {
                        true => offset,
                        false => [BOX / 2; 2],
                    }
                });
                *place = [
                    at[0].saturating_sub(held[0]).min(DESK.width - BOX),
                    at[1].saturating_sub(held[1]).min(DESK.height - BOX),
                ];
            }
            None => {}
        }
        if trace::now_us().wrapping_sub(from) >= microseconds {
            return *place != before;
        }
    }
}

/// Returns which of eight pixels are in the box, the left one in the high bit.
fn box_part([left, top]: [u16; 2], column: usize, row: usize) -> u8 {
    if !(usize::from(top)..usize::from(top + BOX)).contains(&row) {
        return 0;
    }
    let from_edge = |edge: u16| usize::from(edge).saturating_sub(column * 8).min(8);
    let right_of = |edge: u16| (0xFF_u16 >> from_edge(edge)) as u8;
    right_of(left) & !right_of(left + BOX)
}

fn show_number(display: &mut Display, digits: Digits, number: u32) -> Result<()> {
    display.paint(digits.area(), |x, y| digits.is_black(number, x, y))?;
    display.show(digits.area(), FULL)?;
    display.settle()
}
