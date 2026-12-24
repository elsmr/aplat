use esp_hal::{
    Blocking,
    delay::Delay,
    gpio::{Input, InputConfig, Level, Output, OutputConfig, OutputPin},
    i2c::master::{Config as I2cConfig, I2c},
    peripherals::{Peripherals, RTC_TIMER},
    ram,
    rtc_cntl::{Rtc, RwdtStage, RwdtStageAction, reset_reason},
    spi::{
        Mode,
        master::{Config as SpiConfig, Spi},
    },
    system::{Cpu, software_reset},
    time::{Duration, Rate},
    uart::{Config as UartConfig, UartTx},
};
use it8951::{Controller, SpiLink};
use log::LevelFilter;
use static_cell::StaticCell;

use crate::{touch::Touch, trace::Recorder};

const LOG_BAUD: u32 = 460_800;
/// Longer than the screen may take to answer and than any single update.
const PATIENCE: Duration = Duration::from_secs(5);
/// A crash after this long is not part of a series.
const CALM_S: u32 = 600;
const FIRST_PAUSE_S: u32 = 4;
const LONGEST_PAUSE_S: u32 = 3600;

type Link = SpiLink<Spi<'static, Blocking>, Output<'static>, Input<'static>, Recorder>;
pub type Screen = Controller<Link>;
pub type Error = it8951::Error;
pub type Result<T> = core::result::Result<T, Error>;

pub struct Board {
    link: Link,
    power: Power,
}

/// What a person can press or touch.
pub struct Controls {
    pub left: Input<'static>,
    pub right: Input<'static>,
    /// Missing if the touch controller did not answer.
    pub touch: Option<Touch>,
}

/// Switches the display off when dropped.
pub struct Power {
    panel: Output<'static>,
    controller: Output<'static>,
    reset: Output<'static>,
    _sd_card_cs: Output<'static>,
}

impl Board {
    /// * `spi_clock` - at most 24 MHz for writing; reading needs about 4 MHz
    pub fn new(peripherals: Peripherals, spi_clock: Rate) -> Self {
        Self::with_controls(peripherals, spi_clock).0
    }

    /// * `spi_clock` - at most 24 MHz for writing; reading needs about 4 MHz
    pub fn with_controls(peripherals: Peripherals, spi_clock: Rate) -> (Self, Controls) {
        start_log(peripherals.UART0, peripherals.GPIO43);
        let spi = Spi::new(peripherals.SPI2, spi_config(spi_clock))
            .expect("SPI clock out of range")
            .with_sck(peripherals.GPIO7)
            .with_miso(peripherals.GPIO8)
            .with_mosi(peripherals.GPIO9);
        let input = InputConfig::default();
        let i2c = I2c::new(
            peripherals.I2C0,
            I2cConfig::default().with_frequency(Rate::from_khz(400)),
        )
        .expect("I2C clock out of range")
        .with_sda(peripherals.GPIO19)
        .with_scl(peripherals.GPIO20);
        let controls = Controls {
            left: Input::new(peripherals.GPIO5, input),
            right: Input::new(peripherals.GPIO4, input),
            touch: Touch::start(
                i2c,
                output(peripherals.GPIO48, Level::Low),
                Input::new(peripherals.GPIO2, input),
            )
            .inspect_err(|error| log::error!("no touch: {error:?}"))
            .ok(),
        };
        let board = Self {
            link: SpiLink::new(
                spi,
                output(peripherals.GPIO10, Level::High),
                Input::new(peripherals.GPIO13, InputConfig::default()),
                Recorder,
            ),
            power: Power {
                panel: output(peripherals.GPIO11, Level::Low),
                controller: output(peripherals.GPIO21, Level::Low),
                reset: output(peripherals.GPIO12, Level::High),
                _sd_card_cs: output(peripherals.GPIO14, Level::High),
            },
        };
        (board, controls)
    }

    /// Returns the screen, which works for as long as the power handle is kept.
    ///
    /// Waits first if the program keeps crashing, because every start wears the panel.
    pub fn power_on(mut self) -> Result<(Screen, Power)> {
        pause_between_crashes();
        self.power.cycle();
        Controller::start(self.link).map(|screen| (screen, self.power))
    }
}

/// * `spi_clock` - at most 24 MHz for writing; reading needs about 4 MHz
pub fn set_spi_clock(screen: &mut Screen, spi_clock: Rate) {
    screen
        .link()
        .bus()
        .apply_config(&spi_config(spi_clock))
        .expect("SPI clock out of range");
}

fn spi_config(clock: Rate) -> SpiConfig {
    SpiConfig::default()
        .with_frequency(clock)
        .with_mode(Mode::_0)
}

impl Power {
    fn cycle(&mut self) {
        let delay = Delay::new();
        delay.delay_millis(100);
        start_watchdog();
        self.panel.set_high();
        self.controller.set_high();
        delay.delay_millis(50);
        self.reset.set_low();
        delay.delay_millis(10);
        self.reset.set_high();
        delay.delay_millis(50);
    }
}

impl Drop for Power {
    fn drop(&mut self) {
        self.reset.set_low();
        self.panel.set_low();
        self.controller.set_low();
        rtc().rwdt.disable();
    }
}

/// Tells the watchdog that the program makes progress.
///
/// The device restarts if this does not happen for 5 seconds while the panel has power. Commands
/// to the screen count as progress, except for reading its registers.
pub fn still_alive() {
    rtc().rwdt.feed();
}

fn start_watchdog() {
    let mut watchdog = rtc().rwdt;
    watchdog.set_timeout(RwdtStage::Stage0, PATIENCE);
    watchdog.enable();
    watchdog.set_stage_action(RwdtStage::Stage0, RwdtStageAction::ResetCore);
    watchdog.feed();
}

fn rtc() -> Rtc<'static> {
    Rtc::new(unsafe { RTC_TIMER::steal() })
}

fn pause_between_crashes() {
    /// When the panel last got power, in seconds, and the pause before that.
    #[ram(unstable(rtc_fast, persistent))]
    static mut LAST_START: [u32; 2] = [0; 2];

    let last_start = &raw mut LAST_START;
    let now = rtc().time_since_power_up().as_secs() as u32;
    let [started, last_pause] = unsafe { last_start.read() };
    let is_restart = started > 0;
    let pause = if is_restart && now.saturating_sub(started) <= CALM_S {
        last_pause
            .saturating_mul(2)
            .clamp(FIRST_PAUSE_S, LONGEST_PAUSE_S)
    } else {
        0
    };
    unsafe { last_start.write([(now + pause).max(1), pause]) };
    if is_restart {
        log::warn!(
            "restarted by {:?}, waiting {pause} s",
            reset_reason(Cpu::ProCpu)
        );
    }
    Delay::new().delay_millis(pause * 1000);
}

/// Takes the voltage off the panel; the panic handler calls this before it writes its message.
#[unsafe(no_mangle)]
extern "Rust" fn custom_pre_backtrace() {
    let peripherals = unsafe { Peripherals::steal() };
    output(peripherals.GPIO12, Level::Low);
    output(peripherals.GPIO11, Level::Low);
    output(peripherals.GPIO21, Level::Low);
    start_watchdog();
}

/// The panic handler calls this after its message.
#[unsafe(no_mangle)]
extern "Rust" fn custom_halt() -> ! {
    software_reset()
}

fn output(pin: impl OutputPin + 'static, level: Level) -> Output<'static> {
    Output::new(pin, level, OutputConfig::default())
}

fn start_log(
    uart: esp_hal::peripherals::UART0<'static>,
    tx: esp_hal::peripherals::GPIO43<'static>,
) {
    static WRITER: StaticCell<UartTx<'static, Blocking>> = StaticCell::new();
    let writer = UartTx::new(uart, UartConfig::default().with_baudrate(LOG_BAUD))
        .expect("baud rate out of range")
        .with_tx(tx);
    esp_log::init_with_level(WRITER.init(writer), LevelFilter::Info);
}
