mod dither;
mod source;
mod steps;

use std::{env, error::Error, fs};

use source::Size;

const USAGE: &str = "usage: media photo <in> <out> <width> <height>
       media video <in> <out> <width> <height> <fps> <start seconds> <seconds>
       media compare <in> <out> <start seconds> <seconds> <left> <right>
       where left and right are plain, ahead, grays or grays+ahead";

const TILE: Size = Size {
    width: 480,
    height: 272,
};
const GAP: usize = 16;
const UPDATES_PER_SECOND: &str = "11.7";
const UPDATES_TO_WHITE: usize = 5;

fn main() -> Result<(), Box<dyn Error>> {
    let arguments: Vec<String> = env::args().skip(1).collect();
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let (out, bytes) = match arguments[..] {
        ["photo", input, out, width, height] => (out, photo(input, size(width, height)?)?),
        ["video", input, out, width, height, fps, start, seconds] => {
            let clip = ["-ss", start, "-t", seconds];
            (out, video(input, size(width, height)?, fps, &clip)?)
        }
        ["compare", input, out, start, seconds, left, right] => {
            let clip = ["-ss", start, "-t", seconds];
            (out, compare(input, &clip, [left, right])?)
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

/// Plays a clip in two ways, next to each other.
///
/// Returns two bytes per eight pixels for every update: which move a step to white, and which to
/// black, the left one in the highest bit.
fn compare(input: &str, clip: &[&str], variants: [&str; 2]) -> Result<Vec<u8>, Box<dyn Error>> {
    let gray = source::decode(input, TILE, &["-r", UPDATES_PER_SECOND], clip)?;
    let noise = dither::blue_noise();
    let tiles = variants
        .iter()
        .map(|variant| plan(&gray, &noise, variant))
        .collect::<Result<Vec<_>, _>>()?;
    let width = 2 * TILE.width + GAP;
    let step_at = |x: usize, y: usize, update: usize| {
        let (tile, x) = (x / (TILE.width + GAP), x % (TILE.width + GAP));
        match x < TILE.width {
            true => tiles[tile][y * TILE.width + x][update],
            false => steps::WHITE,
        }
    };
    let step_at = &step_at;
    Ok((0..tiles[0][0].len())
        .flat_map(|update| {
            (0..width * TILE.height / 8).flat_map(move |cell| {
                (0..8).fold([0, 0], |[up, down], bit| {
                    let (x, y) = (cell * 8 % width + bit, cell * 8 / width);
                    let before = match update {
                        0 => steps::WHITE,
                        _ => step_at(x, y, update - 1),
                    };
                    let now = step_at(x, y, update);
                    [
                        up << 1 | u8::from(now > before),
                        down << 1 | u8::from(now < before),
                    ]
                })
            })
        })
        .collect())
}

/// Returns for every pixel its step after each update, white at the end.
fn plan(gray: &[u8], noise: &[f32], variant: &str) -> Result<Vec<Vec<u8>>, Box<dyn Error>> {
    let (lights, method): (&[f32], fn(&[f32]) -> Vec<u8>) = match variant {
        "plain" => (&[0.0, 1.0], steps::follow),
        "ahead" => (&[0.0, 1.0], steps::look_ahead),
        "grays" => (&steps::STEP_LIGHT, steps::follow),
        "grays+ahead" => (&steps::STEP_LIGHT, steps::look_ahead),
        _ => return Err(USAGE.into()),
    };
    let pixels = TILE.width * TILE.height;
    let white = vec![(lights.len() - 1) as u8; pixels];
    let frames: Vec<Vec<u8>> = gray
        .chunks_exact(pixels)
        .scan(white.clone(), |shown, frame| {
            *shown = dither::few_grays(frame, shown, TILE.width, noise, lights);
            Some(shown.clone())
        })
        .chain(std::iter::repeat_n(white, UPDATES_TO_WHITE))
        .collect();
    let paths: Vec<Vec<u8>> = (0..pixels)
        .map(|i| {
            let targets: Vec<f32> = frames
                .iter()
                .map(|frame| lights[usize::from(frame[i])])
                .collect();
            method(&targets)
        })
        .collect();
    let moves = paths
        .iter()
        .flat_map(|path| path.windows(2))
        .filter(|pair| pair[0] != pair[1])
        .count();
    println!("{variant}: {moves} moves");
    Ok(paths)
}
