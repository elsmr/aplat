use it8951::Area;

const COLUMNS: u16 = 3;
const ROWS: u16 = 5;
const SPACING: u16 = 1;
const GLYPHS: [u16; 10] = [
    0b111_101_101_101_111,
    0b010_110_010_010_111,
    0b111_001_111_100_111,
    0b111_001_111_001_111,
    0b101_101_111_001_001,
    0b111_100_111_001_111,
    0b111_100_111_101_111,
    0b111_001_001_001_001,
    0b111_101_111_101_111,
    0b111_101_111_001_111,
];

/// Number drawn in blocks, with a fixed count of digits.
#[derive(Clone, Copy)]
pub struct Digits {
    pub x: u16,
    pub y: u16,
    pub count: u16,
    /// Pixels per block, a multiple of 4.
    pub block: u16,
}

impl Digits {
    pub const fn area(self) -> Area {
        Area {
            x: self.x,
            y: self.y,
            width: self.count * (COLUMNS + SPACING) * self.block,
            height: ROWS * self.block,
        }
    }

    /// Returns whether the pixel at x and y within the area is part of the number.
    pub fn is_black(self, number: u32, x: u16, y: u16) -> bool {
        let (column, row) = (x / self.block, y / self.block);
        let (place, column) = (column / (COLUMNS + SPACING), column % (COLUMNS + SPACING));
        let power = 10_u32.pow(u32::from(self.count - 1 - place));
        let glyph = GLYPHS[(number / power % 10) as usize];
        column < COLUMNS && glyph >> ((ROWS - 1 - row) * COLUMNS + COLUMNS - 1 - column) & 1 == 1
    }
}
