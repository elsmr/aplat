use heapless::String;

/// Letters from the space to the z, in Inter: the width of each, then its rows of whole bytes, the
/// left pixel in the high bit, 1 for ink.
const LETTERS: &[u8] = include_bytes!("letters.bin");
const FIRST: u8 = b' ';
pub const HEIGHT: u16 = 48;

/// Returns the width and the rows of a letter.
fn letter(letter: u8) -> Option<(usize, &'static [u8])> {
    let before = usize::from(letter.checked_sub(FIRST)?);
    let start = (0..before).try_fold(0, |at, _| Some(at + 1 + size(*LETTERS.get(at)?)))?;
    let width = *LETTERS.get(start)?;
    let rows = LETTERS.get(start + 1..start + 1 + size(width))?;
    Some((width.into(), rows))
}

fn size(width: u8) -> usize {
    usize::from(width).div_ceil(8) * usize::from(HEIGHT)
}

/// A small picture, of rows of whole bytes like a letter.
pub struct Sign {
    width: u16,
    rows: &'static [u8],
}

impl Sign {
    pub const fn new(width: u16, rows: &'static [u8]) -> Self {
        Self { width, rows }
    }

    /// Returns the place of each pixel with ink.
    pub fn ink(&self) -> impl Iterator<Item = [u16; 2]> {
        let columns = self.width.next_multiple_of(8);
        let all = self.rows.len() as u32 * 8;
        (0..all).filter_map(move |pixel| {
            let has_ink = self.rows[pixel as usize / 8] & 0x80 >> (pixel % 8) != 0;
            let columns = u32::from(columns);
            has_ink.then_some([(pixel % columns) as u16, (pixel / columns) as u16])
        })
    }
}

pub fn width(line: &str) -> u16 {
    line.bytes()
        .filter_map(letter)
        .map(|(width, _)| width as u16)
        .sum()
}

/// Returns as much of the start of a line as fits.
pub fn cut<const N: usize>(line: &str, most: u16) -> String<N> {
    let mut left = most;
    line.chars()
        .take(N)
        .take_while(|&letter| {
            let next = left.checked_sub(width(letter.encode_utf8(&mut [0; 4])));
            left = next.unwrap_or(0);
            next.is_some()
        })
        .collect()
}

/// Writes a line on a picture.
///
/// * `place` - of the first letter, from the left and from the top
/// * `columns` - of the picture, a multiple of 8
/// * `bits` - eight pixels per byte, 1 for white
pub fn write(line: &str, (left, top): (u16, u16), columns: u16, is_white: bool, bits: &mut [u8]) {
    let mut left = left;
    for (width, rows) in line.bytes().filter_map(letter) {
        let sign = Sign {
            width: width as u16,
            rows,
        };
        stamp(&sign, (left, top), columns, is_white, bits);
        left += sign.width;
    }
}

/// Puts the ink of a sign on a picture, see `write`.
pub fn stamp(sign: &Sign, (left, top): (u16, u16), columns: u16, is_white: bool, bits: &mut [u8]) {
    let lines = bits
        .chunks_exact_mut(usize::from(columns / 8))
        .skip(top.into())
        .zip(sign.rows.chunks_exact(usize::from(sign.width).div_ceil(8)));
    for (line, ink) in lines {
        for x in (0..sign.width).filter(|x| ink[usize::from(x / 8)] & 0x80 >> (x % 8) != 0) {
            let at = left + x;
            if let Some(cell) = line.get_mut(usize::from(at / 8)) {
                let pixel = 0x80 >> (at % 8);
                *cell = if is_white {
                    *cell | pixel
                } else {
                    *cell & !pixel
                };
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use sha2::{Digest, Sha256};

    use super::*;

    #[test]
    fn writes_like_the_server() {
        const COLUMNS: u16 = 656;
        let mut bits = [0xFF; COLUMNS as usize / 8 * HEIGHT as usize];
        let words = "Battery low";
        let left = (COLUMNS - width(words)) / 2;
        write(words, (left, 0), COLUMNS, false, &mut bits);
        let hash = Sha256::digest(bits);
        assert_eq!(
            hash[..8],
            0x08ee_6396_605c_b762_u64.to_be_bytes(),
            "the same as in server/test/alone.test.ts"
        );
        write(words, (left, 0), COLUMNS, true, &mut bits);
        write("\u{e9}", (0, 0), COLUMNS, false, &mut bits);
        assert!(
            bits.iter().all(|&cell| cell == 0xFF),
            "a letter that is not there"
        );
    }

    #[test]
    fn a_line_ends_where_it_no_longer_fits() {
        assert_eq!(cut::<40>("Cooking", 1000), "Cooking");
        assert_eq!(cut::<40>("Cooking", width("Coo") + 1), "Coo");
        assert_eq!(cut::<3>("Cooking", 1000), "Coo");
    }
}
