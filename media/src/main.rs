mod dither;
mod source;
mod steps;

use std::{env, error::Error, fs};

use source::Size;

const USAGE: &str = "usage: media photo <in> <out> <width> <height>
       media video <in> <out> <width> <height> <fps> <start seconds> <seconds>
       media clip <in> <out> <start seconds> <seconds> <steps>
       where steps are plain, ahead, grays or short";

const CLIP: Size = Size {
    width: 640,
    height: 360,
};
const UPDATES_PER_SECOND: &str = "13.3";
const SHORT_UPDATES_PER_SECOND: &str = "20";
const UPDATES_TO_WHITE: usize = 8;
/// Pixels get their long cleaning pulse in this many scattered groups, one after the other.
const CLEANING_GROUPS: usize = 8;

fn main() -> Result<(), Box<dyn Error>> {
    let arguments: Vec<String> = env::args().skip(1).collect();
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let (out, bytes) = match arguments[..] {
        ["photo", input, out, width, height] => (out, photo(input, size(width, height)?)?),
        ["video", input, out, width, height, fps, start, seconds] => {
            let clip = ["-ss", start, "-t", seconds];
            (out, video(input, size(width, height)?, fps, &clip)?)
        }
        ["clip", input, out, start, seconds, method] => {
            (out, clip(input, &["-ss", start, "-t", seconds], method)?)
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

/// Plans a clip that moves in steps.
///
/// Returns the number of updates before the long cleaning in two bytes, and then every update: for
/// each eight pixels a byte that tells which ones change, the left one in the lowest bit, followed
/// by the new levels of all that change, two per byte. Rows run from right to left, as the panel
/// is mounted.
fn clip(input: &str, range: &[&str], method: &str) -> Result<Vec<u8>, Box<dyn Error>> {
    let rate = match method {
        "short" => SHORT_UPDATES_PER_SECOND,
        _ => UPDATES_PER_SECOND,
    };
    let gray = source::decode(input, CLIP, &["-r", rate], range)?;
    let paths = plan(&gray, &dither::blue_noise(), method)?;
    let updates = paths[0].len();
    let count = u16::try_from(updates - CLEANING_GROUPS - 1)?;
    Ok(count
        .to_le_bytes()
        .into_iter()
        .chain((0..updates).flat_map(|update| changes(&paths, update)))
        .collect())
}

fn changes(paths: &[Vec<u8>], update: usize) -> Vec<u8> {
    let changed = |path: &Vec<u8>| {
        let before = match update {
            0 => steps::WHITE_LEVEL,
            _ => path[update - 1],
        };
        (path[update] != before).then_some(path[update])
    };
    let cells: Vec<Vec<Option<u8>>> = paths
        .chunks_exact(CLIP.width)
        .flat_map(|row| row.rchunks_exact(8))
        .map(|cell| cell.iter().map(changed).collect())
        .collect();
    let masks = cells.iter().map(|cell| {
        cell.iter()
            .rev()
            .fold(0, |mask, level| mask << 1 | u8::from(level.is_some()))
    });
    let levels: Vec<u8> = cells.iter().flatten().flatten().copied().collect();
    let pairs = levels
        .chunks(2)
        .map(|pair| pair[0] | pair.get(1).copied().unwrap_or(0) << 4);
    masks.chain(pairs).collect()
}

/// Returns for every pixel its level after each update, white and cleaned at the end.
/// The last updates give the long pulse.
fn plan(gray: &[u8], noise: &[f32], method: &str) -> Result<Vec<Vec<u8>>, Box<dyn Error>> {
    let gamma = match method {
        "grays" | "short" => dither::GRAYS_GAMMA,
        _ => dither::GAMMA,
    };
    let (lights, plan_pixel): (&[f32], fn(&[f32]) -> Vec<u8>) = match method {
        "plain" => (&[0.0, 1.0], steps::follow),
        "ahead" => (&[0.0, 1.0], steps::look_ahead),
        "grays" => (&steps::GRAY_LIGHT, |targets| {
            steps::look_ahead_in_grays(targets, &steps::NORMAL)
        }),
        "short" => (&steps::GRAY_LIGHT, |targets| {
            steps::look_ahead_in_grays(targets, &steps::SHORT)
        }),
        _ => return Err(USAGE.into()),
    };
    let pixels = CLIP.width * CLIP.height;
    let white = vec![(lights.len() - 1) as u8; pixels];
    let frames: Vec<Vec<u8>> = gray
        .chunks_exact(pixels)
        .scan(white.clone(), |shown, frame| {
            *shown = dither::few_grays(frame, shown, CLIP.width, noise, lights, gamma);
            Some(shown.clone())
        })
        .chain(std::iter::repeat_n(white, UPDATES_TO_WHITE))
        .collect();
    let noise_at = |i: usize| dither::threshold(noise, i % CLIP.width, i / CLIP.width);
    let paths: Vec<Vec<u8>> = (0..pixels)
        .map(|i| {
            let targets: Vec<f32> = frames
                .iter()
                .map(|frame| lights[usize::from(frame[i])])
                .collect();
            let levels = plan_pixel(&targets);
            assert_eq!(levels.last(), Some(&steps::WHITE_LEVEL));
            let has_moved = levels.iter().any(|&level| level != steps::WHITE_LEVEL);
            let cleaning = match has_moved {
                true => steps::CLEANED_LEVEL,
                false => steps::WHITE_LEVEL,
            };
            let group = (noise_at(i) * CLEANING_GROUPS as f32) as usize;
            let deep_cleaning = (0..=CLEANING_GROUPS).map(|turn| match turn == group {
                true if has_moved => steps::DEEP_CLEANED_LEVEL,
                _ => steps::WHITE_LEVEL,
            });
            levels
                .into_iter()
                .chain([cleaning, steps::WHITE_LEVEL])
                .chain(deep_cleaning)
                .collect()
        })
        .collect();
    let moves = paths
        .iter()
        .flat_map(|path| path.windows(2))
        .filter(|pair| pair[0] != pair[1])
        .count();
    println!("{method}: {moves} moves");
    Ok(paths)
}
