use esp_hal::{
    Blocking,
    gpio::Level,
    peripherals::{GPIO45, RMT, RMT_CH0},
    rmt::{LoopMode, PulseCode, Rmt, RmtConfig, TxChannel, TxConfig, TxLoop},
    time::Rate,
};
use protocol::{MOST_PARTS, Note, Part, Ticks};
use static_cell::StaticCell;

/// The magnetic buzzer MLT-8530 behind a transistor. It makes no tone of its own, and takes up to
/// 90 mA for as long as its pin is high.
///
/// The ESP32 has a part for remote controls that sends the pushes by itself, so the length of a click
/// does not depend on what the program does meanwhile, and the pin ends low.
pub struct Buzzer(TxChannel<'static, Blocking>);

impl Buzzer {
    pub(crate) fn new(rmt: RMT<'static>, channel: RMT_CH0<'static>, pin: GPIO45<'static>) -> Self {
        static PART: StaticCell<Rmt<'static, Blocking>> = StaticCell::new();
        let part = Rmt::new(rmt, RmtConfig::default()).expect("the usual settings");
        let in_microseconds = TxConfig::default().with_tick_rate(Rate::from_mhz(1));
        let channel = PART
            .init(part)
            .tx_channel(channel, in_microseconds)
            .expect("80 MHz can be divided");
        Self(channel.with_pin(pin))
    }

    /// Starts a note, which ends by itself, or before that when the result is dropped. Returns nothing
    /// for silence.
    pub fn start(&mut self, note: Note) -> Option<TxLoop<'_>> {
        let rest_us = note.period_us.saturating_sub(note.on_us);
        let push = PulseCode::new_clamped(Level::High, note.on_us, Level::Low, rest_us);
        (note.on_us > 0).then(|| {
            self.0
                .transmit_loop(&[push], LoopMode::Finite(note.count))
                .inspect_err(|error| log::warn!("{note:?} cannot be played: {error}"))
                .ok()
        })?
    }

    /// Starts all ticks at once, so that the rests between them are exact. They end by themselves.
    pub fn tick(&mut self, ticks: &Ticks) -> Option<TxLoop<'_>> {
        let mut parts = ticks.parts();
        let codes: [PulseCode; MOST_PARTS] = core::array::from_fn(|_| {
            let Part { has_current, us } = parts.next().unwrap_or_default();
            PulseCode::new_clamped(Level::from(has_current), us[0], Level::Low, us[1])
        });
        self.0
            .transmit_loop(&codes[..ticks.parts().count()], LoopMode::Finite(1))
            .inspect_err(|error| log::warn!("{ticks:?} cannot be played: {error}"))
            .ok()
    }
}
