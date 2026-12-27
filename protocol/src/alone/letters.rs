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

/// Writes a line in the middle of a white picture that is `HEIGHT` high.
///
/// * `width` - a multiple of 8
/// * `bits` - eight pixels per byte, 1 for white
pub fn draw(line: &str, width: u16, bits: &mut [u8]) {
    let (width, columns) = (usize::from(width), usize::from(width / 8));
    bits.iter_mut()
        .take(columns * usize::from(HEIGHT))
        .for_each(|cell| *cell = 0xFF);
    let long: usize = line
        .bytes()
        .filter_map(letter)
        .map(|(width, _)| width)
        .sum();
    let mut left = width.saturating_sub(long) / 2;
    for (wide, rows) in line.bytes().filter_map(letter) {
        let lines = bits
            .chunks_exact_mut(columns)
            .zip(rows.chunks_exact(wide.div_ceil(8)));
        for (line, ink) in lines {
            for x in (0..wide).filter(|x| ink[x / 8] & 0x80 >> (x % 8) != 0) {
                if let Some(cell) = line.get_mut((left + x) / 8) {
                    *cell &= !(0x80 >> ((left + x) % 8));
                }
            }
        }
        left += wide;
    }
}

#[cfg(test)]
mod tests {
    use sha2::{Digest, Sha256};

    use super::*;

    #[test]
    fn writes_like_the_server() {
        let mut bits = [0; 656 / 8 * HEIGHT as usize];
        draw("Battery low", 656, &mut bits);
        let hash = Sha256::digest(bits);
        assert_eq!(
            hash[..8],
            0x08ee_6396_605c_b762_u64.to_be_bytes(),
            "the same as in server/test/alone.test.ts"
        );
        draw("\u{e9}", 656, &mut bits);
        assert!(
            bits.iter().all(|&cell| cell == 0xFF),
            "a letter that is not there"
        );
    }
}
