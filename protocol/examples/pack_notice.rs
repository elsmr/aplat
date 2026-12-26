//! Packs a picture for the firmware as `area` messages, each with its length in front.
//!
//! `ffmpeg -i sign.png -f rawvideo -pix_fmt monob - | cargo run --example pack_notice 784 33 304`

use std::io::{Read, Write, stdin, stdout};

/// So few that the firmware needs only a small buffer.
const ROWS: usize = 16;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let numbers: Vec<u16> = std::env::args()
        .skip(1)
        .map(|text| text.parse())
        .collect::<Result<_, _>>()?;
    let &[x, y, width] = numbers.as_slice() else {
        return Err("give x, y and width".into());
    };
    let mut bits = Vec::new();
    stdin().read_to_end(&mut bits)?;
    let row = usize::from(width / 8);
    bits.chunks(row * ROWS)
        .zip((y..).step_by(ROWS))
        .try_for_each(|(rows, y)| {
            let height = (rows.len() / row) as u16;
            let message = [
                &[4, 0, 0, 0, 0],
                [x, y, width, height].map(u16::to_le_bytes).as_flattened(),
                &[1, 1],
                &lz4_flex::block::compress(rows),
            ]
            .concat();
            stdout().write_all(&(message.len() as u16).to_le_bytes())?;
            stdout().write_all(&message)
        })?;
    Ok(())
}
