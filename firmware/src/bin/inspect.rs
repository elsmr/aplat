#![no_std]
#![no_main]

use core::fmt;

use e1003::{
    board::{Board, Result, Screen},
    trace,
};
use esp_backtrace as _;
use esp_hal::{Config, clock::CpuClock, main, time::Rate};
use it8951::Register;
use log::{error, info};

esp_bootloader_esp_idf::esp_app_desc!();

const DUMP_BYTES: u32 = 0x40000;
const LINE_WORDS: usize = 32;
const REGISTERS: [u16; 12] = [
    0x0004, 0x0208, 0x020a, 0x1000, 0x1002, 0x1040, 0x1080, 0x10c0, 0x1114, 0x1134, 0x1138, 0x1224,
];

#[main]
fn main() -> ! {
    let peripherals = esp_hal::init(Config::default().with_cpu_clock(CpuClock::max()));
    let board = Board::new(peripherals, Rate::from_mhz(4));
    info!("BOOT inspect");
    let outcome = board
        .power_on()
        .and_then(|(mut screen, _power)| identify(&mut screen).and_then(|()| dump(&mut screen)));
    match outcome {
        Ok(()) => info!("OK"),
        Err(failure) => error!("FAILED {failure:?}"),
    }
    trace::print();
    info!("DONE");
    loop {}
}

fn identify(screen: &mut Screen) -> Result<()> {
    let device = screen.device_info()?;
    info!("INFO {}x{}", device.width, device.height);
    info!("INFO image buffer {:#x}", device.image_buffer);
    info!("INFO firmware {}", device.firmware.escape_ascii());
    info!("INFO waveform {}", device.waveform.escape_ascii());
    info!("INFO vcom -{} mV", screen.vcom()?);
    REGISTERS.into_iter().try_for_each(|address| {
        let value = screen.register(Register(address))?;
        info!("REG {address:#06x} {value:#06x}");
        Ok(())
    })?;
    trace::print();
    trace::clear();
    Ok(())
}

fn dump(screen: &mut Screen) -> Result<()> {
    (0..DUMP_BYTES)
        .step_by(LINE_WORDS * 2)
        .try_for_each(|address| {
            let mut words = [0; LINE_WORDS];
            trace::clear();
            screen.read_memory(address, &mut words)?;
            info!("MEM {address:06x} {}", Line(words));
            Ok(())
        })
}

/// Hex words, then their sum so that the reader can spot damaged lines.
struct Line([u16; LINE_WORDS]);

impl fmt::Display for Line {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let sum = self
            .0
            .iter()
            .fold(0u16, |sum, &word| sum.wrapping_add(word));
        self.0.iter().try_for_each(|word| write!(f, "{word:04x}"))?;
        write!(f, " {sum:04x}")
    }
}
