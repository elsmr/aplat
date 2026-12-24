mod dither;
mod source;

use std::{env, error::Error, fs};

use source::Size;

const USAGE: &str = "usage: media photo <in> <out> <width> <height>
       media video <in> <out> <width> <height> <fps> <start seconds> <seconds>";

fn main() -> Result<(), Box<dyn Error>> {
    let arguments: Vec<String> = env::args().skip(1).collect();
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let (out, bytes) = match arguments[..] {
        ["photo", input, out, width, height] => (out, photo(input, size(width, height)?)?),
        ["video", input, out, width, height, fps, start, seconds] => {
            let clip = ["-ss", start, "-t", seconds];
            (out, video(input, size(width, height)?, fps, &clip)?)
        }
        _ => return Err(USAGE.into()),
    };
    println!("{out}: {} bytes", bytes.len());
    Ok(fs::write(out, bytes)?)
}

fn size(width: &str, height: &str) -> Result<Size, Box<dyn Error>> {
    let size = Size {
        width: width.parse()?,
        height: height.parse()?,
    };
    match size.width % 16 {
        0 => Ok(size),
        _ => Err("width must be a multiple of 16".into()),
    }
}

/// Returns two pixels per byte, the left one in the high half.
fn photo(input: &str, size: Size) -> Result<Vec<u8>, Box<dyn Error>> {
    let gray = source::decode(input, size, &["-frames:v", "1"], &[])?;
    Ok(dither::sixteen_grays(&gray, size.width)
        .chunks_exact(2)
        .map(|pair| pair[0] << 4 | pair[1])
        .collect())
}

/// Returns all frames in a row, eight pixels per byte, the left one in the highest bit, 1 for white.
fn video(input: &str, size: Size, fps: &str, clip: &[&str]) -> Result<Vec<u8>, Box<dyn Error>> {
    let gray = source::decode(input, size, &["-r", fps], clip)?;
    let noise = dither::blue_noise();
    let white = vec![true; size.width * size.height];
    Ok(gray
        .chunks_exact(white.len())
        .scan(white, |shown, frame| {
            *shown = dither::black_and_white(frame, shown, size.width, &noise);
            Some(shown.clone())
        })
        .flat_map(|frame| {
            frame
                .chunks_exact(8)
                .map(|pixels| {
                    pixels
                        .iter()
                        .fold(0, |byte, &white| byte << 1 | u8::from(white))
                })
                .collect::<Vec<u8>>()
        })
        .collect())
}
