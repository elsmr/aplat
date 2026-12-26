use embassy_time::{Duration, Instant};
use esp_hal::time::Rate;
use it8951::{Area, Engine, Pushes, Scans, plain, refresh};
use log::{error, info};
use protocol::{Look, MAX_BITS, Notice};

use crate::{
    board::{Board, COMMAND_CLOCK, PIXEL_CLOCK, READ_CLOCK, Result, at_clock},
    display::{Display, LAYER_BYTES, Table, WHOLE, WIDTH, is_aligned, mirrored, mirrored_bits},
    notice,
    panel::PANEL,
};

const ENGINES: usize = Engine::COUNT as usize;
const PLAIN: Table = Table::Own(0);
const REFRESH: Table = Table::Own(1);
const LOOK_AGAIN: Duration = Duration::from_millis(2);
/// Much longer than an engine needs; then the device restarts, to take the voltage off the panel.
const PATIENCE: Duration = Duration::from_secs(2);
/// Then the voltage comes off the panel. It takes 0.15 seconds to come back.
const REST_AFTER: Duration = Duration::from_secs(20);

/// What to do with a part of the page.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Order {
    /// Load the pixels and show them.
    Change,
    /// Only load the pixels.
    Wait,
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
    pub ticket: Ticket,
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
        ticket: Ticket {
            connection: 0,
            number: 0,
        },
        bits: [0; MAX_BITS],
    };
}

/// Names an order for the server that sent it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ticket {
    pub connection: u32,
    pub number: u32,
}

/// Pictures of the whole page, side by side in the chip's memory.
#[derive(Clone, Copy, Debug)]
enum Layer {
    Picture,
    Black,
    White,
    /// Pictures of the screen itself, so that the page below stays whole.
    Notice,
}

/// Area that one engine takes through its layers.
#[derive(Clone, Copy)]
struct Change {
    area: Area,
    ticket: Option<Ticket>,
    table: Table,
    next: &'static [Layer],
    since: Instant,
}

/// Page whose areas change independently, each on an engine of its own.
pub struct Page {
    display: Display,
    changes: [Option<Change>; ENGINES],
    table: Table,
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
        store_tables(&mut display, pushes, PLAIN)?;
        display.screen.use_one_bit_images(true)?;
        let mut page = Self {
            display,
            changes: [None; ENGINES],
            table: PLAIN,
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

    /// Returns whether something of the server was shown.
    pub fn has_picture(&self) -> bool {
        self.has_picture
    }

    pub fn notice(&self) -> Option<Notice> {
        self.notice
    }

    /// Returns when `advance` has something to do, if nothing new comes in.
    pub fn next_look(&self) -> Option<Instant> {
        let next_free = self
            .changes
            .iter()
            .flatten()
            .map(|change| change.since + time(self.pushes))
            .min();
        next_free
            .map(|free| free.max(Instant::now() + LOOK_AGAIN))
            .or(self.has_voltage.then(|| self.last_change + REST_AFTER))
    }

    pub fn is_changing(&self) -> bool {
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

    /// Puts the voltage on the panel, if it is off.
    pub fn wake(&mut self) -> Result<()> {
        self.last_change = Instant::now();
        if self.has_voltage {
            return Ok(());
        }
        self.has_voltage = true;
        self.display.screen.hold_panel_power(true)?;
        store_tables(&mut self.display, self.pushes, self.table)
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
        if matches!(frame.order, Order::Change | Order::Wait) {
            let bytes = usize::from(area.width / 8) * usize::from(area.height);
            let words = mirrored_bits(&frame.bits[..bytes], area.width);
            self.load(Layer::Picture, area, words)?;
        }
        let (table, next): (_, &[Layer]) = match frame.order {
            Order::Change | Order::Show(Look::Plain) => (PLAIN, &[Layer::Picture]),
            Order::Show(Look::Refresh) => (REFRESH, &[Layer::Picture]),
            Order::Show(Look::Flash) => (PLAIN, &[Layer::Black, Layer::White, Layer::Picture]),
            Order::Wait | Order::ReadBack => (self.table, &[]),
        };
        self.has_picture |= !next.is_empty();
        self.add(area, Some(frame.ticket), table, next)
    }

    /// Shows a picture of the screen itself, or the page again.
    ///
    /// Does nothing for now if its area is still changing.
    pub fn tell(&mut self, notice: Option<Notice>) -> Result<()> {
        let Some(area) = notice.or(self.notice).map(notice::area) else {
            return Ok(());
        };
        if notice == self.notice || !self.has_room(area) {
            return Ok(());
        }
        self.notice = notice;
        let Some(notice) = notice else {
            return self.add(area, None, PLAIN, &[Layer::Picture]);
        };
        let mut room = [0; notice::MAX_PART];
        notice::parts(notice).try_for_each(|picture| {
            let bits = picture.unpack(&mut room).expect("packed by ourselves");
            let words = mirrored_bits(bits, picture.area.width);
            self.load(Layer::Notice, picture.area, words)
        })?;
        self.add(area, None, PLAIN, &[Layer::Notice])
    }

    /// Lets every engine that is ready go on.
    ///
    /// Returns the tickets of orders that are done.
    pub fn advance(&mut self) -> Result<[Option<Ticket>; ENGINES]> {
        let busy = match self.is_changing() {
            true => self.display.screen.busy_engines()?,
            false => 0,
        };
        let mut is_resting = busy == 0;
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
            let Some((&layer, next)) = change.next.split_first() else {
                *finished = change.ticket;
                *slot = None;
                continue;
            };
            if change.table != self.table {
                if !is_resting {
                    continue;
                }
                self.display.follow(change.table)?;
                self.table = change.table;
            }
            is_resting = false;
            self.display.screen.start_engine(
                engine,
                address(&self.display, layer),
                mirrored(change.area),
                scans(self.pushes),
            )?;
            self.last_change = Instant::now();
            *slot = Some(Change {
                next,
                since: self.last_change,
                ..change
            });
        }
        if self.pushes != self.wanted && !self.is_changing() {
            self.pushes = self.wanted;
            if self.has_voltage {
                store_tables(&mut self.display, self.pushes, self.table)?;
            }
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

    fn add(
        &mut self,
        area: Area,
        ticket: Option<Ticket>,
        table: Table,
        next: &'static [Layer],
    ) -> Result<()> {
        if !next.is_empty() {
            self.wake()?;
        }
        if let Some(free) = self.changes.iter_mut().find(|change| change.is_none()) {
            *free = Some(Change {
                area,
                ticket,
                table,
                next,
                since: Instant::now(),
            });
        }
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

/// Stores our waveforms, also after a rest, because the chip may drop them with the voltage.
///
/// * `table` - to follow from now on
fn store_tables(display: &mut Display, pushes: Pushes, table: Table) -> Result<()> {
    let scans = usize::from(length(pushes));
    let is_stored = display.store(PLAIN, scans, plain(pushes))?
        && display.store(REFRESH, scans, refresh(pushes))?;
    assert!(is_stored, "the chip lost the waveform");
    display.follow(table)
}

fn length(pushes: Pushes) -> u16 {
    u16::from(pushes.full) + PANEL.rest
}

fn scans(pushes: Pushes) -> Scans {
    Scans::new(length(pushes)).expect("fewer than 256 pushes")
}

/// Returns nearly the time an engine needs.
fn time(pushes: Pushes) -> Duration {
    Duration::from_micros(u64::from(length(pushes)) * u64::from(PANEL.scan_us))
}

fn address(display: &Display, layer: Layer) -> u32 {
    display.buffer + layer as u32 * LAYER_BYTES
}
