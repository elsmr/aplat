use crate::{Area, Controller, Gray, Link, Register};

const SIZE: u16 = 0x1000;
const POSITION: u16 = 0x1040;
const BUFFER: u16 = 0x1080;
const SCANS: u16 = 0x10C0;
const ACTIVE: u16 = 0x1114;
const START: u16 = 0x1134;
const SELECTED: u16 = 0x1270;
const DEPTH: u16 = 0x113A;
const ONE_BIT: u16 = 1 << 2;
const BIT_LEVELS: u16 = 0x1250;

/// One of the chip's 16 units that each move the ink of one area.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Engine(u16);

impl Engine {
    pub const COUNT: u16 = 16;
    pub const FIRST: Self = Self(0);

    pub fn all() -> impl Iterator<Item = Self> {
        (0..Self::COUNT).map(Self)
    }

    pub(crate) const fn number(self) -> usize {
        self.0 as usize
    }

    /// * `busy` - one bit per engine, set while it runs
    pub const fn is_free(self, busy: u16) -> bool {
        busy >> self.0 & 1 == 0
    }

    /// * `busy` - one bit per engine, set while it runs
    pub fn first_free(busy: u16) -> Option<Self> {
        Self::all().find(|engine| engine.is_free(busy))
    }
}

/// Number of times the panel is scanned for one update, from 1 to 256.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Scans(u16);

impl Scans {
    pub const fn new(count: u16) -> Option<Self> {
        match count {
            1..=256 => Some(Self(count)),
            _ => None,
        }
    }
}

impl<L: Link> Controller<L> {
    /// * `on` - whether the next updates read one bit per pixel instead of eight
    pub fn use_one_bit_images(&mut self, on: bool) -> Result<(), L::Error> {
        let depth = self.register(Register(DEPTH))?;
        let depth = if on {
            depth | ONE_BIT
        } else {
            depth & !ONE_BIT
        };
        self.set_bit_levels([Gray::BLACK, Gray::WHITE])?;
        self.set_registers(Register(DEPTH), &[depth])
    }

    /// Chooses the levels that the bits 0 and 1 stand for.
    pub fn set_bit_levels(&mut self, levels: [Gray; 2]) -> Result<(), L::Error> {
        let bytes = levels.map(|Gray(level)| level << 4 | level);
        self.set_registers(Register(BIT_LEVELS), &[u16::from_be_bytes(bytes)])
    }

    /// Starts an update without the chip's firmware, in the mode it used last.
    ///
    /// The panel power has to be on. The size register takes `|`, because LLVM 23 for Xtensa gives
    /// up on `+` with 0x1000.
    ///
    /// * `buffer` - address of the image to show
    /// * `area` - must not touch an area that is still being updated
    pub fn start_engine(
        &mut self,
        Engine(engine): Engine,
        buffer: u32,
        area: Area,
        Scans(scans): Scans,
    ) -> Result<(), L::Error> {
        let Area {
            x,
            y,
            width,
            height,
        } = area;
        [
            (SIZE | (4 * engine), [width, height]),
            (POSITION + 4 * engine, [x, y]),
            (BUFFER + 4 * engine, [buffer as u16, (buffer >> 16) as u16]),
            (SCANS + 4 * engine, [(scans - 1) << 8, 0]),
        ]
        .into_iter()
        .try_for_each(|(address, values)| self.set_registers(Register(address), &values))?;
        self.set_registers(Register(ACTIVE + 2 * engine), &[1])?;
        self.set_registers(Register(SELECTED), &[engine])?;
        self.set_registers(Register(START), &[1])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_the_lowest_idle_engine() {
        assert_eq!(Engine::first_free(0b0000), Some(Engine(0)));
        assert_eq!(Engine::first_free(0b1011), Some(Engine(2)));
        assert_eq!(Engine::first_free(0xFFFF), None);
    }
}
