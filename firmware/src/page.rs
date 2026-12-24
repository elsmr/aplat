use embassy_time::{Duration, Instant};
use it8951::{Area, Engine, Scans};
use protocol::MAX_BITS;

use crate::{
    board::{Board, Result, load_fast},
    display::{Display, WHOLE, WIDTH, mirrored, mirrored_bits},
};

const ENGINES: usize = Engine::COUNT as usize;
/// 24 pushes and two scans of rest, like the chip's own fast mode.
const FULL: Scans = Scans::new(26).unwrap();
/// Nearly the time an engine needs for that.
const FULL_TIME: Duration = Duration::from_millis(300);
const LOOK_AGAIN: Duration = Duration::from_millis(2);
/// Much longer than an engine needs; then the device restarts, to take the voltage off the panel.
const PATIENCE: Duration = Duration::from_secs(2);
/// Then the voltage comes off the panel.
const REST_AFTER: Duration = Duration::from_secs(5);

/// Black and white pixels on their way from the network to the panel.
pub struct Frame {
    /// With x and width in multiples of 16.
    pub area: Area,
    /// Whether to drive every pixel to black and white first, against traces.
    pub is_clean: bool,
    /// Missing if nobody waits for this frame.
    pub ticket: Option<Ticket>,
    /// Rows of eight pixels per byte, the left one in the high bit, 1 for white.
    pub bits: [u8; MAX_BITS],
}

impl Frame {
    pub const EMPTY: Self = Self {
        area: Area {
            x: 0,
            y: 0,
            width: 0,
            height: 0,
        },
        is_clean: false,
        ticket: None,
        bits: [0; MAX_BITS],
    };

    fn rows(&self) -> &[u8] {
        &self.bits[..usize::from(self.area.width / 8) * usize::from(self.area.height)]
    }
}

/// Names an area for the server that sent it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ticket {
    pub session: u32,
    pub number: u32,
}

/// Pictures of the whole page, side by side in the chip's memory.
#[derive(Clone, Copy)]
enum Layer {
    Picture,
    Black,
    White,
}

impl Layer {
    const fn offset(self) -> u32 {
        self as u32 * (WIDTH / 8) as u32
    }
}

/// Area that one engine takes through its layers.
#[derive(Clone, Copy)]
struct Change {
    area: Area,
    ticket: Option<Ticket>,
    next: &'static [Layer],
    since: Instant,
}

/// Page whose areas change independently, each on an engine of its own.
pub struct Page {
    display: Display,
    changes: [Option<Change>; ENGINES],
    has_voltage: bool,
    last_change: Instant,
}

impl Page {
    /// Returns a white page.
    pub fn start(board: Board) -> Result<Self> {
        let mut display = Display::start(board)?;
        let buffer = display.buffer;
        let screen = &mut display.screen;
        screen.use_one_bit_images(true)?;
        [
            (Layer::Black, 0),
            (Layer::White, u16::MAX),
            (Layer::Picture, u16::MAX),
        ]
        .into_iter()
        .try_for_each(|(layer, word)| {
            let words = usize::from(WHOLE.width / 16) * usize::from(WHOLE.height);
            screen.load_into(buffer + layer.offset())?;
            load_fast(screen, |screen| {
                screen.load_bits(WHOLE, core::iter::repeat_n(word, words))
            })
        })?;
        Ok(Self {
            display,
            changes: [None; ENGINES],
            has_voltage: true,
            last_change: Instant::now(),
        })
    }

    /// Returns when `advance` has something to do, if nothing new comes in.
    pub fn next_look(&self) -> Option<Instant> {
        let next_free = self
            .changes
            .iter()
            .flatten()
            .map(|change| change.since + FULL_TIME)
            .min();
        next_free
            .map(|free| free.max(Instant::now() + LOOK_AGAIN))
            .or(self.has_voltage.then(|| self.last_change + REST_AFTER))
    }

    fn is_changing(&self) -> bool {
        self.changes.iter().any(Option::is_some)
    }

    /// Returns whether an engine is free and nothing in the area is still changing.
    pub fn has_room(&self, area: Area) -> bool {
        self.changes.iter().any(Option::is_none)
            && !self
                .changes
                .iter()
                .flatten()
                .any(|change| change.area.overlaps(area))
    }

    /// Takes a frame, which `advance` then starts; `has_room` has to be true for its area.
    pub fn show(&mut self, frame: &Frame) -> Result<()> {
        let Frame { area, ticket, .. } = *frame;
        if !self.has_voltage {
            self.display.screen.hold_panel_power(true)?;
            self.has_voltage = true;
        }
        load_fast(&mut self.display.screen, |screen| {
            screen.load_bits(mirrored(area), mirrored_bits(frame.rows(), area.width))
        })?;
        if let Some(free) = self.changes.iter_mut().find(|change| change.is_none()) {
            *free = Some(Change {
                area,
                ticket,
                next: match frame.is_clean {
                    true => &[Layer::Black, Layer::White, Layer::Picture],
                    false => &[Layer::Picture],
                },
                since: Instant::now(),
            });
        }
        Ok(())
    }

    /// Lets every engine that is ready go on.
    ///
    /// Returns the tickets of areas that stand still now.
    pub fn advance(&mut self) -> Result<[Option<Ticket>; ENGINES]> {
        let busy = match self.is_changing() {
            true => self.display.screen.busy_engines()?,
            false => 0,
        };
        let mut finished = [None; ENGINES];
        for ((slot, engine), finished) in self
            .changes
            .iter_mut()
            .zip(Engine::all())
            .zip(&mut finished)
        {
            let Some(change) = *slot else { continue };
            if !engine.is_free(busy) {
                assert!(change.since.elapsed() < PATIENCE, "{engine:?} hangs");
                continue;
            }
            let since = Instant::now();
            *slot = match change.next.split_first() {
                Some((layer, next)) => {
                    self.display.screen.start_engine(
                        engine,
                        self.display.buffer + layer.offset(),
                        mirrored(change.area),
                        FULL,
                    )?;
                    Some(Change {
                        next,
                        since,
                        ..change
                    })
                }
                None => {
                    *finished = change.ticket;
                    None
                }
            };
            self.last_change = since;
        }
        if self.has_voltage && !self.is_changing() && self.last_change.elapsed() >= REST_AFTER {
            self.display.screen.hold_panel_power(false)?;
            self.has_voltage = false;
        }
        Ok(finished)
    }
}
