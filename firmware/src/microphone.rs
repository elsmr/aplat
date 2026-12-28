//! The microphone. It has power only while someone listens, and the light is on for exactly as long.

use core::{cell::RefCell, hint::black_box, mem::take};

use embassy_sync::{
    blocking_mutex::{Mutex, raw::CriticalSectionRawMutex},
    pipe::Pipe,
    signal::Signal,
};
use embassy_time::{Duration, Instant, Timer, with_timeout};
use esp_hal::{
    dma::{AhbGdmaChannel, DmaRxStreamBuf},
    dma_rx_stream_buffer,
    gpio::{Level, Output, OutputConfig},
    i2s::{
        master::{I2s, PdmConfig, PdmRxConfig, PdmSlotMode},
        pdm::PdmDownsampleRate,
    },
    peripherals::{DMA_CH0, GPIO16, GPIO38, GPIO41, GPIO42, I2S0},
    time::Rate,
};
use protocol::{Ear, FromServer, MOST_PIECE, SAMPLES};
use static_cell::ConstStaticCell;

pub static MICROPHONE: Listener = Listener::new();

const RATE: Rate = Rate::from_hz(16_000);
/// Room for 0.2 seconds, in parts of 25 ms.
const ROOM_BYTES: usize = 2 * 2 * SAMPLES;
const PART_BYTES: usize = 2 * SAMPLES / 4;
/// Longer than any part of the sound takes.
const PATIENCE: Duration = Duration::from_millis(500);
/// Pieces that wait for the network, 0.4 seconds. What comes when there is no room is lost.
const WAITING: usize = 4;
/// To look again for room to say that a listening is over.
const TRY_AGAIN: Duration = Duration::from_millis(50);

/// The clock that the microphone gets.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Speed {
    /// 1 MHz, which is the least for most of them.
    Slow,
    /// 2 MHz: twice as many bits for each sample.
    Fast,
}

/// The microphone did not send anything.
#[derive(Clone, Copy, Debug)]
pub struct NoSound;

/// A PDM microphone behind a switch for its power, which is open when nobody drives it.
pub struct Microphone {
    part: I2S0<'static>,
    channel: DMA_CH0<'static>,
    clock: GPIO42<'static>,
    data: GPIO41<'static>,
    power: Output<'static>,
    light: Output<'static>,
    /// Missing while it records.
    buffer: Option<DmaRxStreamBuf>,
    samples: &'static mut [i16; SAMPLES],
}

/// The light first and then the power, and off in any case when this is dropped.
struct On<'a> {
    power: &'a mut Output<'static>,
    light: &'a mut Output<'static>,
}

impl<'a> On<'a> {
    fn new(power: &'a mut Output<'static>, light: &'a mut Output<'static>) -> Self {
        light.set_low();
        power.set_high();
        Self { power, light }
    }
}

impl Drop for On<'_> {
    fn drop(&mut self) {
        self.power.set_low();
        self.light.set_high();
    }
}

impl Microphone {
    pub(crate) fn new(
        part: I2S0<'static>,
        channel: DMA_CH0<'static>,
        clock: GPIO42<'static>,
        data: GPIO41<'static>,
        power: GPIO38<'static>,
        light: GPIO16<'static>,
    ) -> Self {
        static HEARD: ConstStaticCell<[i16; SAMPLES]> = ConstStaticCell::new([0; SAMPLES]);
        Self {
            part,
            channel,
            clock,
            data,
            power: Output::new(power, Level::Low, OutputConfig::default()),
            light: Output::new(light, Level::High, OutputConfig::default()),
            buffer: Some(dma_rx_stream_buffer!(ROOM_BYTES, PART_BYTES)),
            samples: HEARD.take(),
        }
    }

    /// Records until `take` does not want any more. When the program is too late for a while, for
    /// example because it writes to the flash, that part is missing and it goes on.
    pub async fn record(
        &mut self,
        speed: Speed,
        mut take: impl FnMut(&[i16; SAMPLES]) -> bool,
    ) -> Result<(), NoSound> {
        let buffer = self.buffer.take().ok_or(NoSound)?;
        let on = On::new(&mut self.power, &mut self.light);
        let mut config = PdmRxConfig::new_pcm_default(RATE, PdmSlotMode::Mono);
        if speed == Speed::Fast {
            config.clock.downsample_rate = PdmDownsampleRate::Dsr16s;
        }
        // Else the compiler cuts the address of its description in half (esp-rs/rust#283).
        let channel = black_box(AhbGdmaChannel::from(self.channel.reborrow()));
        let part = I2s::new_pdm(self.part.reborrow(), channel, PdmConfig::rx_only(config))
            .expect("16 kHz can be divided")
            .into_async();
        let receiver = part
            .i2s_rx
            .with_clk(self.clock.reborrow())
            .with_din(self.data.reborrow())
            .build();
        let mut recording = match receiver.read(buffer) {
            Ok(recording) => recording,
            Err((_, _, buffer)) => {
                self.buffer = Some(buffer);
                return Err(NoSound);
            }
        };
        let mut bytes = [0; 64];
        let (mut gaps, mut is_new) = (0, true);
        let (end, receiver, buffer) = 'sound: loop {
            let mut filled = 0;
            while filled < SAMPLES {
                let most = bytes.len().min(2 * (SAMPLES - filled));
                let count = recording.pop(&mut bytes[..most]);
                for (sample, bytes) in self.samples[filled..]
                    .iter_mut()
                    .zip(bytes[..count].as_chunks().0)
                {
                    *sample = i16::from_le_bytes(*bytes);
                }
                filled += count / 2;
                if count > 0 {
                    is_new = false;
                    continue;
                }
                let more = recording.wait_for_available_async();
                let is_full = match with_timeout(PATIENCE, more).await {
                    Ok(Ok(())) => continue,
                    Ok(Err(_)) => true,
                    Err(_) => false,
                };
                let (receiver, buffer) = recording.stop();
                if !is_full || is_new {
                    break 'sound (Err(NoSound), receiver, buffer);
                }
                // The power stays on, else the microphone would thump again.
                (gaps, is_new) = (gaps + 1, true);
                recording = match receiver.read(buffer) {
                    Ok(recording) => recording,
                    Err((_, receiver, buffer)) => break 'sound (Err(NoSound), receiver, buffer),
                };
            }
            if !take(self.samples) {
                let (receiver, buffer) = recording.stop();
                break (Ok(()), receiver, buffer);
            }
        };
        if gaps > 0 {
            log::warn!("too late for the microphone {gaps} times");
        }
        drop(on);
        drop(receiver);
        self.buffer = Some(buffer);
        // A clock that stays high would feed the microphone through its input.
        Output::new(self.clock.reborrow(), Level::Low, OutputConfig::default());
        end
    }
}

/// Whether the server may hear something now, and what it hears.
pub struct Listener {
    state: Mutex<CriticalSectionRawMutex, RefCell<State>>,
    has_news: Signal<CriticalSectionRawMutex, ()>,
    sealed: Pipe<CriticalSectionRawMutex, { WAITING * MOST_PIECE }>,
}

struct State {
    /// Missing without a connection.
    ear: Option<Ear>,
    touched: Option<u64>,
}

impl Listener {
    const fn new() -> Self {
        Self {
            state: Mutex::new(RefCell::new(State {
                ear: None,
                touched: None,
            })),
            has_news: Signal::new(),
            sealed: Pipe::new(),
        }
    }

    /// Whole pieces of sound that only the server can read.
    pub fn sealed(&self) -> &Pipe<CriticalSectionRawMutex, { WAITING * MOST_PIECE }> {
        &self.sealed
    }

    /// A finger is on the glass, or just left it.
    pub fn touched(&self) {
        self.with(|state| state.touched = Some(now()));
    }

    pub fn meet_server(&self, ear: Ear) {
        self.sealed.clear();
        self.with(|state| state.ear = Some(ear));
    }

    pub fn lose_server(&self) {
        self.with(|state| state.ear = None);
    }

    pub fn hear(&self, message: FromServer<'_>) {
        self.with(|State { ear, touched }| match (message, ear) {
            (FromServer::Listen(asked), Some(ear)) => ear.hear(&asked, *touched, now()),
            (FromServer::Enough(listening), Some(ear)) => ear.stop(listening),
            _ => {}
        });
        self.has_news.signal(());
    }

    /// Records whenever the server may hear something, without the first tenth of a second: there the
    /// microphone thumps when it gets power, louder than a voice. What is left of that later is quiet.
    ///
    /// * `give` - tells that a piece of so many bytes is in `sealed`, and returns whether there was
    ///   room for that
    pub async fn run(
        &self,
        mut microphone: Microphone,
        speed: Speed,
        room: &mut [u8; MOST_PIECE],
        give: impl Fn(usize) -> bool,
    ) -> ! {
        loop {
            let Some(listening) = self.listening() else {
                match self.over() {
                    None => self.has_news.wait().await,
                    Some(over) if self.seal(over, &[], room, &give) => {
                        self.with_ear(Ear::has_told);
                    }
                    Some(_) => Timer::after(TRY_AGAIN).await,
                }
                continue;
            };
            let mut is_thump = true;
            let end = microphone
                .record(speed, |samples| {
                    if self.listening() != Some(listening) {
                        return false;
                    }
                    if !take(&mut is_thump) {
                        self.seal(listening, samples, room, &give);
                    }
                    true
                })
                .await;
            log::info!("listened: {end:?}");
            if end.is_err() {
                self.with_ear(Ear::give_up);
            }
        }
    }

    fn listening(&self) -> Option<u32> {
        self.with_ear(|ear| ear.listening(now())).flatten()
    }

    fn over(&self) -> Option<u32> {
        self.with_ear(|ear| ear.over(now())).flatten()
    }

    /// Returns whether the piece is on its way.
    ///
    /// Takes the ear out for that, because it takes some milliseconds, and the radio cannot wait for
    /// a lock that long. No other task runs in between.
    fn seal(
        &self,
        listening: u32,
        samples: &[i16],
        room: &mut [u8; MOST_PIECE],
        give: impl Fn(usize) -> bool,
    ) -> bool {
        if self.sealed.free_capacity() < MOST_PIECE {
            return false;
        }
        let Some(mut ear) = self.with(|state| state.ear.take()) else {
            return false;
        };
        let piece = ear.seal(listening, samples, room);
        self.with(|state| state.ear = Some(ear));
        let Some(mut rest) = piece.filter(|piece| give(piece.len())) else {
            return false;
        };
        while !rest.is_empty() {
            match self.sealed.try_write(rest) {
                Ok(count) => rest = &rest[count..],
                Err(_) => return false,
            }
        }
        true
    }

    fn with_ear<R>(&self, act: impl FnOnce(&mut Ear) -> R) -> Option<R> {
        self.with(|state| state.ear.as_mut().map(act))
    }

    fn with<R>(&self, act: impl FnOnce(&mut State) -> R) -> R {
        self.state.lock(|state| act(&mut state.borrow_mut()))
    }
}

fn now() -> u64 {
    Instant::now().as_millis()
}
