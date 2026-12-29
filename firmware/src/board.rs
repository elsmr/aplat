use core::cell::RefCell;

use esp_hal::{
    Blocking,
    delay::Delay,
    gpio::{Event, Input, InputConfig, Level, Output, OutputConfig, OutputPin, WakeupConfig},
    i2c::master::{Config as I2cConfig, I2c},
    peripherals::{
        CPU_CTRL, FLASH, GPIO19, GPIO20, I2C0, LPWR, Peripherals, RTC_TIMER, TIMG0, WIFI,
    },
    ram,
    rtc_cntl::{
        Rtc, RwdtStage, RwdtStageAction, SocResetReason, WakeupSource, reset_reason,
        sleep::{LowPower, RtcSleepConfig},
        wakeup_cause,
    },
    spi::{
        Mode,
        master::{Config as SpiConfig, Spi},
    },
    system::{Cpu, software_reset},
    time::{Duration, Instant, Rate},
    uart::{Config as UartConfig, Uart, UartRx, UartTx},
};
use it8951::{Controller, SpiLink};
use log::LevelFilter;
use static_cell::StaticCell;

use protocol::{
    Air, Holding, Nap,
    alone::{Moment, from_chip, to_chip},
};

#[cfg(feature = "screen")]
use crate::microphone::Microphone;
use crate::{
    buzzer::Buzzer,
    charger::{self, Meter},
    touch::{self, Touch},
    trace::Recorder,
};

/// The chip takes pixels faster than it can answer. It is rated for 24 MHz.
pub const PIXEL_CLOCK: Rate = Rate::from_mhz(40);
/// Fast enough for commands and slow enough to read the answers.
pub const COMMAND_CLOCK: Rate = Rate::from_mhz(10);
/// Slow enough for long answers.
pub const READ_CLOCK: Rate = Rate::from_mhz(4);
const LOG_BAUD: u32 = 460_800;
/// Longer than the screen may take to answer and than any single update.
const PATIENCE: Duration = Duration::from_secs(5);
const CLOCK: u8 = 0x51;
/// In its first register. The clock stands still while this is set.
const CLOCK_STOP: u8 = 0x20;
const THERMOMETER: u8 = 0x44;
/// With the highest precision.
const MEASURE: u8 = 0xFD;
/// A crash after this long is not part of a series.
const CALM_S: u32 = 600;
const FIRST_PAUSE_S: u32 = 4;
const LONGEST_PAUSE_S: u32 = 3600;

type Link = SpiLink<Spi<'static, Blocking>, Output<'static>, Input<'static>, Recorder>;
pub type Screen = Controller<Link>;
/// Has the touch controller, the charger, the thermometer and the clock on it.
pub type Bus = RefCell<I2c<'static, Blocking>>;
pub type Error = it8951::Error;
pub type Result<T> = core::result::Result<T, Error>;

pub struct Board {
    link: Link,
    power: Power,
    /// Temperature at the start in °C, missing if the thermometer did not answer.
    pub celsius: Option<f32>,
}

/// What a person can press or touch.
pub struct Controls {
    pub left: Input<'static>,
    pub right: Input<'static>,
    pub green: Input<'static>,
    /// Missing if the touch controller did not answer.
    pub touch: Option<Touch>,
}

/// What only a program with Wi-Fi uses.
pub struct Radio {
    pub wifi: WIFI<'static>,
    pub timers: TIMG0<'static>,
    pub second_core: CPU_CTRL<'static>,
    pub flash: FLASH<'static>,
    /// Missing if the chip was never calibrated.
    pub meter: Option<Meter>,
    pub thermometer: Thermometer,
    pub clock: Clock,
    pub buzzer: Buzzer,
    #[cfg(feature = "screen")]
    pub microphone: Microphone,
    pub bus: &'static Bus,
    /// What the computer says.
    pub cable: UartRx<'static, Blocking>,
}

/// The SHT40 in the case, for temperature and humidity. It can be warmer than the glass.
///
/// It is at the place where the example of Seeed for this device reads it:
/// <https://github.com/Seeed-Projects/OSHW-reTerminal-Series-E-D/blob/8c8cd7ed3df6bc451c52f62aae5ced0b46cdf4a8/examples/base/SHT4x_Sensor/SHT4x_Sensor.ino>.
/// How to talk to it: <https://sensirion.com/resource/datasheet/sht4x>, chapter 4.
pub struct Thermometer(&'static Bus);

/// The PCF8563, which counts on while the ESP32 restarts, and without USB for as long as there is a
/// battery. It says when it lost its power.
pub struct Clock(&'static Bus);

/// Switches the display off when dropped.
pub struct Power {
    panel: Output<'static>,
    controller: Output<'static>,
    reset: Output<'static>,
    _sd_card_cs: Output<'static>,
    /// The switch of the SD card, off.
    _sd_card: Output<'static>,
}

impl Board {
    /// * `spi_clock` - at most 24 MHz for writing; reading needs about 4 MHz
    pub fn new(peripherals: Peripherals, spi_clock: Rate) -> Self {
        Self::with_controls(peripherals, spi_clock).0
    }

    /// * `spi_clock` - at most 24 MHz for writing; reading needs about 4 MHz
    pub fn with_controls(peripherals: Peripherals, spi_clock: Rate) -> (Self, Controls) {
        let (board, controls, _) = Self::with_radio(peripherals, spi_clock);
        (board, controls)
    }

    /// Waits first if the program keeps crashing, because every start wears the panel.
    ///
    /// * `spi_clock` - at most 24 MHz for writing; reading needs about 4 MHz
    pub fn with_radio(peripherals: Peripherals, spi_clock: Rate) -> (Self, Controls, Radio) {
        let cable = start_log(peripherals.UART0, peripherals.GPIO43, peripherals.GPIO44);
        hold_digital(false);
        learn_about_holding();
        pause_between_crashes();
        let spi = Spi::new(peripherals.SPI2, spi_config(spi_clock))
            .expect("SPI clock out of range")
            .with_sck(peripherals.GPIO7)
            .with_miso(peripherals.GPIO8)
            .with_mosi(peripherals.GPIO9);
        let input = InputConfig::default();
        static BUS: StaticCell<Bus> = StaticCell::new();
        let i2c = bus(peripherals.I2C0, peripherals.GPIO19, peripherals.GPIO20);
        let i2c = &*BUS.init(RefCell::new(i2c));
        let thermometer = Thermometer(i2c);
        let controls = Controls {
            left: Input::new(peripherals.GPIO5, input),
            right: Input::new(peripherals.GPIO4, input),
            green: Input::new(peripherals.GPIO3, input),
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
                _sd_card: output(peripherals.GPIO39, Level::Low),
            },
            celsius: thermometer.measure().map(Air::celsius),
        };
        #[cfg(not(feature = "screen"))]
        output(peripherals.GPIO38, Level::Low);
        let radio = Radio {
            wifi: peripherals.WIFI,
            timers: peripherals.TIMG0,
            second_core: peripherals.CPU_CTRL,
            flash: peripherals.FLASH,
            meter: Meter::new(
                i2c,
                peripherals.ADC1,
                peripherals.GPIO1,
                output(peripherals.GPIO40, Level::High),
            )
            .inspect_err(|error| log::error!("no battery meter: {error:?}"))
            .ok(),
            thermometer,
            clock: Clock(i2c),
            buzzer: Buzzer::new(peripherals.RMT, peripherals.RMT_CH0, peripherals.GPIO45),
            #[cfg(feature = "screen")]
            microphone: Microphone::new(
                peripherals.I2S0,
                peripherals.DMA_CH0,
                peripherals.GPIO42,
                peripherals.GPIO41,
                peripherals.GPIO38,
                peripherals.GPIO16,
            ),
            bus: i2c,
            cable,
        };
        (board, controls, radio)
    }

    /// Returns the screen, which works for as long as the power handle is kept.
    pub fn power_on(mut self) -> Result<(Screen, Power)> {
        self.power.cycle();
        Controller::start(self.link).map(|screen| (screen, self.power))
    }
}

impl Clock {
    /// Returns nothing if the time is not sure.
    pub fn read(&self) -> Option<Moment> {
        let mut registers = [0; 9];
        let mut bus = self.0.borrow_mut();
        bus.write_read(CLOCK, &[0], &mut registers).ok()?;
        let [control, _, time @ ..] = registers;
        from_chip(time).filter(|_| control & CLOCK_STOP == 0)
    }

    /// Sets it without alarms, and holds it there until `let_go`.
    pub fn hold(&self, moment: Moment) {
        let mut bytes = [0, CLOCK_STOP, 0, 0, 0, 0, 0, 0, 0, 0];
        bytes[3..].copy_from_slice(&to_chip(moment));
        self.write(&bytes);
    }

    /// Lets it run on. See `Ticking::start` for when.
    pub fn let_go(&self) {
        self.write(&[0, 0]);
    }

    fn write(&self, bytes: &[u8]) {
        if self.0.borrow_mut().write(CLOCK, bytes).is_err() {
            log::warn!("the clock chip does not answer");
        }
    }
}

impl Thermometer {
    pub const TAKES_MS: u32 = 10;

    /// Starts a measurement. If that fails, there is no answer either.
    pub fn ask(&self) {
        let _ = self.0.borrow_mut().write(THERMOMETER, &[MEASURE]);
    }

    /// Returns the air, once and `TAKES_MS` after it was asked, or nothing if the thermometer fails.
    pub fn answer(&self) -> Option<Air> {
        let mut answer = [0; 6];
        self.0.borrow_mut().read(THERMOMETER, &mut answer).ok()?;
        Air::of_sensor(answer)
    }

    fn measure(&self) -> Option<Air> {
        self.ask();
        Delay::new().delay_millis(Self::TAKES_MS);
        self.answer()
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

/// Runs the clock at another speed for a transfer, then back at the speed for commands.
pub fn at_clock(
    screen: &mut Screen,
    clock: Rate,
    transfer: impl FnOnce(&mut Screen) -> Result<()>,
) -> Result<()> {
    set_spi_clock(screen, clock);
    let result = transfer(screen);
    set_spi_clock(screen, COMMAND_CLOCK);
    result
}

/// Returns the bus of the touch controller and the charger.
pub fn bus<'a>(i2c: I2C0<'a>, sda: GPIO19<'a>, scl: GPIO20<'a>) -> I2c<'a, Blocking> {
    let config = I2cConfig::default().with_frequency(Rate::from_khz(400));
    I2c::new(i2c, config)
        .expect("I2C clock out of range")
        .with_sda(sda)
        .with_scl(scl)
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

/// Returns whether this start is the end of a `sleep`.
pub fn has_slept() -> bool {
    reset_reason(Cpu::ProCpu) == Some(SocResetReason::CoreDeepSleep)
}

/// For holding pins outside of the low-power domain in deep sleep, esp-hal disconnects all others,
/// also those of the flash that it still runs from. On a board like ours the chip then stood still,
/// awake (<https://github.com/esp-rs/esp-hal/issues/6617>). The watchdog ends that, and from then on
/// it sleeps without.
///
/// What is known of it is in the one register that neither ESP-IDF nor esp-hal uses, because deep
/// sleep takes the power off the memory.
fn last_nap() -> Nap {
    Nap::from_bits(LPWR::regs().store0().read().bits())
}

fn note(nap: Nap) {
    LPWR::regs()
        .store0()
        .write(|w| unsafe { w.bits(nap.to_bits()) });
}

/// Notes how the last sleep ended. Only a watchdog right after it counts, not one days later.
fn learn_about_holding() {
    if last_nap().holding == Holding::Trying {
        let is_hung = reset_reason(Cpu::ProCpu) == Some(SocResetReason::CoreRtcWdt);
        note(Nap {
            holding: if is_hung {
                Holding::Impossible
            } else {
                Holding::Unknown
            },
            ..Nap::NONE
        });
    }
}

/// Sleeps on when it only woke to look for USB and there is none. This comes before anything else is
/// started, because all that is held stays held and nothing costs less.
///
/// After a button, or when the charger does not answer, the screen starts and looks for itself.
pub fn sleep_on_without_usb(bus: &mut I2c<'_, Blocking>) {
    let woke_to_look = has_slept() && wakeup_cause().contains(WakeupSource::Timer);
    if woke_to_look && matches!(charger::has_usb(bus), Ok(false)) {
        doze(last_nap().looked());
    }
}

/// Sleeps until someone presses a button, or for a while, and then starts from the beginning. The
/// panel has to be without voltage.
///
/// What is held here is let go when `Board` takes the pin again. The LED at GPIO16 is on when low, so
/// it is never held.
pub fn sleep(bus: &Bus) -> ! {
    let peripherals = unsafe { Peripherals::steal() };
    output(peripherals.GPIO12, Level::Low);
    output(peripherals.GPIO40, Level::Low);
    let interrupt = output(peripherals.GPIO2, Level::Low);
    touch::sleep(bus);
    let panel = output(peripherals.GPIO11, Level::Low);
    let controller = output(peripherals.GPIO21, Level::Low);
    [interrupt, panel, controller]
        .iter_mut()
        .for_each(|pin| pin.set_pad_hold(true));

    let microphone = output(peripherals.GPIO38, Level::Low);
    let sd_card = output(peripherals.GPIO39, Level::Low);
    let buzzer = output(peripherals.GPIO45, Level::Low);
    let may_hold = last_nap().holding != Holding::Impossible;
    [microphone, sd_card, buzzer]
        .iter_mut()
        .for_each(|pin| pin.set_pad_hold(may_hold));
    hold_digital(may_hold);
    doze(Nap {
        holding: if may_hold {
            Holding::Trying
        } else {
            Holding::Impossible
        },
        looks: 0,
    })
}

/// Sleeps with the pins as they are.
fn doze(nap: Nap) -> ! {
    note(nap);
    let peripherals = unsafe { Peripherals::steal() };
    let input = InputConfig::default();
    let config = WakeupConfig::default().with_low_power_path(true);
    let mut buttons = [
        Input::new(peripherals.GPIO3, input),
        Input::new(peripherals.GPIO4, input),
        Input::new(peripherals.GPIO5, input),
    ];
    buttons.iter_mut().for_each(|button| {
        button.listen(Event::LowLevel);
        let _ = button.apply_wakeup_config(&config);
    });
    start_watchdog();
    let mut power = LowPower::new(peripherals.LPWR);
    let pause = Duration::from_secs(nap.pause_s().into());
    power.set_wakeup_deadline(Instant::now() + pause);
    power.sleep_deep_with_rejection(RtcSleepConfig::deep());
    software_reset()
}

/// Lets the pins outside of the low-power domain that are held stay so in deep sleep.
fn hold_digital(on: bool) {
    LPWR::regs()
        .dig_iso()
        .modify(|_, w| w.dg_pad_autohold_en().bit(on));
}

fn pause_between_crashes() {
    /// When the panel last got power, in seconds, and the pause before that.
    #[ram(unstable(rtc_fast, persistent))]
    static mut LAST_START: [u32; 2] = [0; 2];

    if has_slept() {
        return;
    }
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

/// Takes the voltage off the panel and the microphone, and its light off; the panic handler calls
/// this before it writes its message.
#[unsafe(no_mangle)]
extern "Rust" fn custom_pre_backtrace() {
    let peripherals = unsafe { Peripherals::steal() };
    output(peripherals.GPIO12, Level::Low);
    output(peripherals.GPIO11, Level::Low);
    output(peripherals.GPIO21, Level::Low);
    output(peripherals.GPIO38, Level::Low);
    output(peripherals.GPIO16, Level::High);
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

/// Writes the log to the USB port. Returns what comes in there.
pub fn start_log(
    uart: esp_hal::peripherals::UART0<'static>,
    tx: esp_hal::peripherals::GPIO43<'static>,
    rx: esp_hal::peripherals::GPIO44<'static>,
) -> UartRx<'static, Blocking> {
    static WRITER: StaticCell<UartTx<'static, Blocking>> = StaticCell::new();
    let (cable, writer) = Uart::new(uart, UartConfig::default().with_baudrate(LOG_BAUD))
        .expect("baud rate out of range")
        .with_tx(tx)
        .with_rx(rx)
        .split();
    esp_log::init_with_level(WRITER.init(writer), LevelFilter::Info);
    cable
}
