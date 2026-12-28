use embassy_time::{Duration, Instant};
use esp_hal::time::Rate;
use it8951::{Area, Changes, Engine, Layer, Next, Pushes, Step, Way, plain_and_photo};
use log::{error, info};
use protocol::{Look, MAX_BITS, Notice};

use crate::{
    board::{Board, COMMAND_CLOCK, PIXEL_CLOCK, READ_CLOCK, Result, at_clock},
    display::{Display, LAYER_BYTES, Table, WHOLE, WIDTH, is_aligned, mirrored, mirrored_bits},
    notice,
    panel::PANEL,
};

const ENGINES: usize = Engine::COUNT as usize;
/// Our own, for the temperature of the room.
const PLAIN: Table = Table::Own(0);
/// Then the voltage comes off the panel. It takes 0.15 seconds to come back.
const REST_AFTER: Duration = Duration::from_secs(20);

const PICTURE: &[Step] = &[Step(Layer::Picture, Way::Across)];
const NOTICE: &[Step] = &[Step(Layer::Notice, Way::Across)];
const FLASH: &[Step] = &[
    Step(Layer::Black, Way::Across),
    Step(Layer::White, Way::Across),
    Step(Layer::Picture, Way::Across),
];

/// What to do with a part of the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Order {
    /// Load the pixels and show them.
    Change,
    /// Only load the pixels.
    Wait,
    /// Load the pixels and show them, but keep the page below. `Show` brings it back.
    Over,
    /// Load what makes a photo gray: two pictures, one after the other in `bits`.
    Grays,
    /// Show the pixels that were loaded before.
    Show(Look),
    /// Tell what the display chip has in its memory.
    ReadBack,
}

/// Order from the network for the display.
pub struct Frame {
    pub order: Order,
    /// With x and width in multiples of 16. `take` refuses one that is not `is_aligned`.
    pub area: Area,
    /// Missing if nobody has to know when it is done.
    pub ticket: Option<Ticket>,
    /// Rows of eight pixels per byte, the left one in the high bit, 1 for white.
    pub bits: [u8; MAX_BITS],
}

impl Frame {
    pub const EMPTY: Self = Self {
        order: Order::Wait,
        area: Area {
            x: 0,
            y: 0,
            width: 0,
            height: 0,
        },
        ticket: None,
        bits: [0; MAX_BITS],
    };
}

/// Names an order for the server that sent it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ticket {
    pub connection: u32,
    pub number: u32,
}

/// Page whose areas change independently, each on an engine of its own. Its photos can be gray, and
/// go back to dots by themselves before anything else is loaded or shown there.
pub struct Page {
    display: Display,
    changes: Changes<Ticket>,
    pushes: Pushes,
    /// Those for the temperature now, which take over when nothing changes.
    wanted: Pushes,
    has_voltage: bool,
    last_change: Instant,
    has_picture: bool,
    notice: Option<Notice>,
}

impl Page {
    /// Returns a white page.
    pub fn start(board: Board) -> Result<Self> {
        let celsius = board.celsius;
        let pushes = PANEL.pushes(celsius, None);
        info!("{celsius:?} C: {pushes:?}");
        let mut display = Display::start_at(board, PANEL.told(celsius))?;
        store_table(&mut display, pushes)?;
        display.screen.use_one_bit_images(true)?;
        let mut page = Self {
            display,
            changes: Changes::NONE,
            pushes,
            wanted: pushes,
            has_voltage: true,
            last_change: Instant::now(),
            has_picture: false,
            notice: None,
        };
        [
            (Layer::Black, 0),
            (Layer::White, u16::MAX),
            (Layer::Picture, u16::MAX),
        ]
        .into_iter()
        .try_for_each(|(layer, word)| {
            let words = usize::from(WHOLE.width / 16) * usize::from(WHOLE.height);
            page.load(layer, WHOLE, core::iter::repeat_n(word, words))
        })?;
        Ok(page)
    }

    /// Returns whether a page was shown.
    pub fn has_picture(&self) -> bool {
        self.has_picture
    }

    pub fn notice(&self) -> Option<Notice> {
        self.notice
    }

    /// Returns when `advance` has something to do, if nothing new comes in.
    pub fn next_look(&self) -> Option<Instant> {
        self.changes
            .next_look_us(Instant::now().as_micros())
            .map(Instant::from_micros)
            .or(self.has_voltage.then(|| self.last_change + REST_AFTER))
    }

    pub fn is_changing(&self) -> bool {
        self.changes.is_running()
    }

    /// Returns whether an order can be taken now. If not, `advance` works on it.
    pub fn has_room(&mut self, order: Order, area: Area) -> Result<bool> {
        if order == Order::ReadBack {
            return Ok(self.changes.is_free(area));
        }
        let has_room = self.changes.make_room(area);
        if self.is_changing() {
            self.wake()?;
        }
        Ok(has_room)
    }

    /// Puts the voltage on the panel, if it is off.
    pub fn wake(&mut self) -> Result<()> {
        self.last_change = Instant::now();
        if self.has_voltage {
            return Ok(());
        }
        self.has_voltage = true;
        self.changes.forget_levels();
        self.display.screen.hold_panel_power(true)?;
        store_table(&mut self.display, self.pushes)
    }

    /// Takes the voltage off the panel for good.
    pub fn stop(self) -> Result<()> {
        self.display.stop()
    }

    /// Adapts how often pixels are pushed, as soon as nothing changes.
    ///
    /// * `celsius` - nothing if it cannot be measured
    pub fn set_temperature(&mut self, celsius: Option<f32>) {
        self.wanted = PANEL.pushes(celsius, Some(self.wanted));
        if self.wanted != self.pushes {
            info!("{celsius:?} C: {:?}", self.wanted);
        }
    }

    /// Takes an order, which `advance` then carries out; `has_room` has to be true for its area.
    ///
    /// An area that would show up in another place is not done, so the server notices.
    pub fn take(&mut self, frame: &Frame) -> Result<()> {
        let Frame { area, .. } = *frame;
        if !is_aligned(area) {
            error!("refused, because it starts between two multiples of 32: {area:?}");
            return Ok(());
        }
        let loads: &[Layer] = match frame.order {
            Order::Change | Order::Wait => &[Layer::Picture],
            Order::Over => &[Layer::Notice],
            Order::Grays => &[Layer::Middle, Layer::Grays],
            Order::Show(_) | Order::ReadBack => &[],
        };
        let bytes = usize::from(area.width / 8) * usize::from(area.height);
        loads
            .iter()
            .zip(frame.bits.chunks_exact(bytes))
            .try_for_each(|(&layer, bits)| {
                self.load(layer, area, mirrored_bits(bits, area.width))
            })?;
        if let Order::Wait | Order::Over = frame.order {
            self.changes.leave_unshown(area);
        }
        let next = match frame.order {
            Order::Show(Look::Gray) => {
                self.wake()?;
                self.changes.turn_gray(area, frame.ticket);
                return Ok(());
            }
            Order::Change | Order::Show(Look::Plain) => PICTURE,
            Order::Over => NOTICE,
            Order::Show(Look::Flash) => FLASH,
            Order::Wait | Order::Grays | Order::ReadBack => &[],
        };
        self.has_picture |= !next.is_empty();
        self.add(area, frame.ticket, next)
    }

    /// Shows a picture of the screen itself, or the page again.
    ///
    /// Does nothing for now if its area is still changing.
    pub fn tell(&mut self, notice: Option<Notice>) -> Result<()> {
        let area = notice::TEXT;
        if notice == self.notice || !self.has_room(Order::Over, area)? {
            return Ok(());
        }
        self.notice = notice;
        let Some(notice) = notice else {
            return self.add(area, None, PICTURE);
        };
        let mut room = [0; notice::MAX_PART];
        notice::parts(notice).try_for_each(|picture| {
            let bits = picture.unpack(&mut room).expect("packed by ourselves");
            let words = mirrored_bits(bits, picture.area.width);
            self.load(Layer::Notice, picture.area, words)
        })?;
        self.changes.leave_unshown(area);
        self.add(area, None, NOTICE)
    }

    /// Lets every engine that is ready go on.
    ///
    /// Returns the tickets of orders that are done.
    pub fn advance(&mut self) -> Result<[Option<Ticket>; ENGINES]> {
        let busy = match self.is_changing() {
            true => self.display.screen.busy_engines()?,
            false => 0,
        };
        let mut finished = [None; ENGINES];
        let pushes = self.pushes;
        let time_us = |way: Way| PANEL.time_us(way.count(pushes)).into();
        for (engine, finished) in Engine::all().zip(&mut finished) {
            let now = Instant::now();
            let is_ready = engine.is_free(busy);
            let next = self
                .changes
                .look(engine, is_ready, now.as_micros(), time_us);
            let (area, Step(layer, way), levels) = match next {
                None => continue,
                Some(Next::Hangs) => panic!("{engine:?} hangs"),
                Some(Next::Done(ticket)) => {
                    *finished = ticket;
                    continue;
                }
                Some(Next::Start { area, step, levels }) => (area, step, levels),
            };
            if let Some(pass) = levels {
                self.display.screen.set_bit_levels(pass.levels())?;
            }
            self.display.screen.start_engine(
                engine,
                address(&self.display, layer),
                mirrored(area),
                PANEL.scans(way.count(pushes)),
            )?;
            self.last_change = now;
        }
        if self.pushes != self.wanted && !self.is_changing() {
            if self.changes.pause_photos() {
                self.wake()?;
                return Ok(finished);
            }
            self.pushes = self.wanted;
            if self.has_voltage {
                store_table(&mut self.display, self.pushes)?;
            }
            self.changes.resume_photos();
        }
        if self.has_voltage && !self.is_changing() && self.last_change.elapsed() >= REST_AFTER {
            self.display.screen.hold_panel_power(false)?;
            self.has_voltage = false;
        }
        Ok(finished)
    }

    /// Reads pixels of the page back from the memory of the display chip.
    ///
    /// * `row` - a row of one pixel, with x and width in multiples of 16
    ///
    /// Returns eight pixels per byte, as they came from the server, and how many bytes count.
    pub fn read_back(&mut self, row: Area) -> Result<([u8; WIDTH as usize / 8], usize)> {
        let mut words = [0; WIDTH as usize / 16];
        let used = &mut words[..usize::from(row.width / 16)];
        let address = address(&self.display, Layer::Picture)
            + u32::from(row.y) * u32::from(WIDTH)
            + u32::from(mirrored(row).x / 8);
        at_clock(&mut self.display.screen, READ_CLOCK, |screen| {
            screen.read_memory(address, used)
        })?;
        let mut bytes = [0; WIDTH as usize / 8];
        bytes
            .as_chunks_mut()
            .0
            .iter_mut()
            .zip(used.iter().rev())
            .for_each(|(pair, word)| *pair = word.to_be_bytes());
        Ok((bytes, usize::from(row.width / 8)))
    }

    fn add(&mut self, area: Area, ticket: Option<Ticket>, next: &'static [Step]) -> Result<()> {
        if !next.is_empty() {
            self.wake()?;
        }
        self.changes.add(area, ticket, next);
        Ok(())
    }

    fn load(&mut self, layer: Layer, area: Area, words: impl Iterator<Item = u16>) -> Result<()> {
        let clock = load_clock(area.width, self.is_changing());
        let address = address(&self.display, layer);
        let screen = &mut self.display.screen;
        screen.load_into(address)?;
        at_clock(screen, clock, |screen| {
            screen.load_bits(mirrored(area), words)
        })
    }
}

/// Returns a safe speed to load pixels.
///
/// While engines run, the chip loses words if short rows come in fast: of rows of 16 pixels at
/// 40 MHz almost half were wrong, of rows of 32 pixels a few, at 20 MHz none.
fn load_clock(width: u16, is_changing: bool) -> Rate {
    let fastest = if is_changing {
        COMMAND_CLOCK
    } else {
        PIXEL_CLOCK
    };
    fastest.min(Rate::from_khz(u32::from(width) * 312))
}

/// Stores our waveform, also after a rest, because the chip may drop it with the voltage.
fn store_table(display: &mut Display, pushes: Pushes) -> Result<()> {
    let scans = PANEL.length(pushes.full).into();
    let is_stored = display.store(PLAIN, scans, plain_and_photo(pushes))?;
    assert!(is_stored, "the chip lost the waveform");
    display.follow(PLAIN)
}

fn address(display: &Display, layer: Layer) -> u32 {
    display.buffer + layer as u32 * LAYER_BYTES
}
