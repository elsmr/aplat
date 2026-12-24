use embedded_hal::{
    digital::{InputPin, OutputPin},
    spi::SpiBus,
};

use crate::{Command, Link};

const COMMAND: u16 = 0x6000;
const WRITE: u16 = 0x0000;
const READ: u16 = 0x1000;
const READY_TIMEOUT_US: u32 = 3_000_000;
const WORD_PREPARED_WITHIN_US: u32 = 4;
const CHUNK_WORDS: usize = 32;

pub trait Observer {
    /// Returns microseconds from any fixed starting point.
    fn now_us(&self) -> u32;

    fn sent(&self, command: Command);

    /// * `after` - command the chip was still working on
    fn waited(&self, after: Command, microseconds: u32);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    Bus,
    Pin,
    NotReady { after: Command },
}

pub struct SpiLink<Spi, Cs, Ready, O> {
    spi: Spi,
    cs: Cs,
    ready: Ready,
    observer: O,
    last: Command,
}

impl<Spi, Cs, Ready, O> SpiLink<Spi, Cs, Ready, O>
where
    Spi: SpiBus,
    Cs: OutputPin,
    Ready: InputPin,
    O: Observer,
{
    /// * `spi` - bus in mode 0, at most 24 MHz
    /// * `cs` - chip select, active low
    /// * `ready` - high when the chip accepts the next word
    pub fn new(spi: Spi, cs: Cs, ready: Ready, observer: O) -> Self {
        Self {
            spi,
            cs,
            ready,
            observer,
            last: Command::Run,
        }
    }

    pub fn bus(&mut self) -> &mut Spi {
        &mut self.spi
    }

    fn wait_ready(&mut self) -> Result<(), Error> {
        let start = self.observer.now_us();
        loop {
            let ready = self.ready.is_high().map_err(|_| Error::Pin)?;
            let waited = self.observer.now_us().wrapping_sub(start);
            if ready {
                self.observer.waited(self.last, waited);
                return Ok(());
            }
            if waited > READY_TIMEOUT_US {
                return Err(Error::NotReady { after: self.last });
            }
        }
    }

    fn put(&mut self, word: u16) -> Result<(), Error> {
        self.spi
            .write(&word.to_be_bytes())
            .and_then(|()| self.spi.flush())
            .map_err(|_| Error::Bus)
    }

    fn pause(&self, microseconds: u32) {
        let start = self.observer.now_us();
        while self.observer.now_us().wrapping_sub(start) <= microseconds {}
    }

    fn begin_read(&mut self) -> Result<(), Error> {
        let dummy = 0;
        self.put(READ)?;
        self.wait_ready()?;
        self.put(dummy)
    }

    fn selected(
        &mut self,
        transfer: impl FnOnce(&mut Self) -> Result<(), Error>,
    ) -> Result<(), Error> {
        self.wait_ready()?;
        self.cs.set_low().map_err(|_| Error::Pin)?;
        let result = transfer(self);
        self.cs.set_high().map_err(|_| Error::Pin)?;
        result
    }

    fn write(&mut self, kind: u16, word: u16) -> Result<(), Error> {
        self.selected(|link| {
            link.put(kind)?;
            link.wait_ready()?;
            link.put(word)
        })
    }
}

impl<Spi, Cs, Ready, O> Link for SpiLink<Spi, Cs, Ready, O>
where
    Spi: SpiBus,
    Cs: OutputPin,
    Ready: InputPin,
    O: Observer,
{
    type Error = Error;

    fn send(&mut self, command: Command, arguments: &[u16]) -> Result<(), Error> {
        self.write(COMMAND, command as u16)?;
        self.observer.sent(command);
        self.last = command;
        arguments
            .iter()
            .try_for_each(|&word| self.write(WRITE, word))
    }

    fn receive(&mut self, words: &mut [u16]) -> Result<(), Error> {
        self.selected(|link| {
            link.begin_read()?;
            link.wait_ready()?;
            words.chunks_mut(CHUNK_WORDS).try_for_each(|chunk| {
                let mut bytes = [[0; 2]; CHUNK_WORDS];
                let used = &mut bytes[..chunk.len()];
                link.spi
                    .read(used.as_flattened_mut())
                    .map_err(|_| Error::Bus)?;
                chunk
                    .iter_mut()
                    .zip(used)
                    .for_each(|(word, bytes)| *word = u16::from_be_bytes(*bytes));
                Ok(())
            })
        })
    }

    fn skip(&mut self, words: usize) -> Result<(), Error> {
        self.selected(|link| {
            link.begin_read()?;
            (0..words).try_for_each(|_| {
                link.pause(WORD_PREPARED_WITHIN_US);
                link.wait_ready()?;
                link.spi.read(&mut [0; 2]).map_err(|_| Error::Bus)
            })
        })
    }

    fn stream(&mut self, words: impl Iterator<Item = u16>) -> Result<(), Error> {
        let mut words = words.fuse();
        self.selected(|link| {
            link.put(WRITE)?;
            link.wait_ready()?;
            loop {
                let mut chunk = [[0; 2]; CHUNK_WORDS];
                let filled = chunk
                    .iter_mut()
                    .zip(&mut words)
                    .map(|(bytes, word)| *bytes = word.to_be_bytes())
                    .count();
                if filled == 0 {
                    return link.spi.flush().map_err(|_| Error::Bus);
                }
                link.spi
                    .write(chunk[..filled].as_flattened())
                    .map_err(|_| Error::Bus)?;
            }
        })
    }
}
