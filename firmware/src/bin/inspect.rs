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

const FLASH_BYTES: u32 = 0x40_0000;
const BLOCK_BYTES: usize = 0x4000;
const LINE_BYTES: usize = 512;
const ERASED: u8 = 0xFF;
/// Where this firmware's memory allocator puts the copy.
const FLASH_COPY: u32 = 0x65_DD48;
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

/// Logs the chip's flash, without the parts that are erased.
fn dump(screen: &mut Screen) -> Result<()> {
    (0..FLASH_BYTES)
        .step_by(BLOCK_BYTES)
        .try_for_each(|address| {
            let block = read_flash(screen, address)?;
            (address..)
                .step_by(LINE_BYTES)
                .zip(block.as_chunks::<LINE_BYTES>().0)
                .filter(|(_, line)| line.iter().any(|&byte| byte != ERASED))
                .for_each(|(address, line)| info!("FLASH {address:06x} {}", Line(line)));
            info!("BLOCK {address:06x} {:08x}", sum(&block));
            Ok(())
        })
}

/// Returns a block that was the same in two separate reads.
fn read_flash(screen: &mut Screen, address: u32) -> Result<[u8; BLOCK_BYTES]> {
    let mut read = || {
        let mut words = [0; BLOCK_BYTES / 2];
        trace::clear();
        screen.copy_flash_to_memory(address, BLOCK_BYTES as u16)?;
        screen.read_memory(FLASH_COPY, &mut words)?;
        Ok(words)
    };
    let mut words = read()?;
    loop {
        let again = read()?;
        if again == words {
            let mut bytes = [0; BLOCK_BYTES];
            bytes
                .as_chunks_mut()
                .0
                .iter_mut()
                .zip(words)
                .for_each(|(pair, word)| *pair = word.to_le_bytes());
            return Ok(bytes);
        }
        info!("RETRY {address:06x}");
        words = again;
    }
}

fn sum(bytes: &[u8]) -> u32 {
    bytes.iter().map(|&byte| u32::from(byte)).sum()
}

/// Hex bytes, then their sum so that the reader can spot damaged lines.
struct Line<'a>(&'a [u8]);

impl fmt::Display for Line<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.iter().try_for_each(|byte| write!(f, "{byte:02x}"))?;
        write!(f, " {:06x}", sum(self.0))
    }
}
