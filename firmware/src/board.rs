use esp_hal::{
    Blocking,
    delay::Delay,
    gpio::{Input, InputConfig, Level, Output, OutputConfig, OutputPin},
    peripherals::Peripherals,
    spi::{
        Mode,
        master::{Config as SpiConfig, Spi},
    },
    time::Rate,
    uart::{Config as UartConfig, UartTx},
};
use it8951::{Controller, SpiLink};
use log::LevelFilter;
use static_cell::StaticCell;

use crate::trace::Recorder;

const LOG_BAUD: u32 = 460_800;

type Link = SpiLink<Spi<'static, Blocking>, Output<'static>, Input<'static>, Recorder>;
pub type Screen = Controller<Link>;
pub type Error = it8951::Error;
pub type Result<T> = core::result::Result<T, Error>;

pub struct Board {
    link: Link,
    power: Power,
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
        start_log(peripherals.UART0, peripherals.GPIO43);
        let spi = Spi::new(peripherals.SPI2, spi_config(spi_clock))
            .expect("SPI clock out of range")
            .with_sck(peripherals.GPIO7)
            .with_miso(peripherals.GPIO8)
            .with_mosi(peripherals.GPIO9);
        Self {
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
        }
    }

    /// Returns the screen, which works for as long as the power handle is kept.
    pub fn power_on(mut self) -> Result<(Screen, Power)> {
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
    }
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
