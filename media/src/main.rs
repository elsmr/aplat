mod dither;
mod source;
mod steps;

use std::{env, error::Error, fs};

use source::Size;

const USAGE: &str = "usage: media photo <in> <out> <width> <height>
       media video <in> <out> <width> <height> <fps> <start seconds> <seconds>
       media clip <in> <out> <start seconds> <seconds> <steps>
       where steps are plain, ahead, grays, short, or short with a way to leave no traces:
       short-selective, short-rising or short-bare
       media still <in> <out> <width> <height>";

/// Grays of `it8951/src/still.rs`, judged by eye: how light they are, and their level.
const GRAYS_FROM_WHITE: [(f32, u8); 9] = [
    (0.0, 0),
    (0.1, 8),
    (0.18, 9),
    (0.24, 10),
    (0.32, 11),
    (0.42, 12),
    (0.68, 13),
    (0.85, 14),
    (1.0, 15),
];
const GRAYS_FROM_BLACK: [(f32, u8); 9] = [
    (0.0, 0),
    (0.25, 1),
    (0.5, 2),
    (0.6, 3),
    (0.7, 4),
    (0.75, 5),
    (0.85, 6),
    (0.92, 7),
    (1.0, 15),
];
/// Pushes to white after which a pixel looks lighter than white that never moved.
const LONG_RISE: usize = 12;

const CLIP: Size = Size {
    width: 640,
    height: 360,
};
const UPDATES_PER_SECOND: &str = "13.3";
const SHORT_UPDATES_PER_SECOND: &str = "20";
const UPDATES_TO_WHITE: usize = 8;

fn main() -> Result<(), Box<dyn Error>> {
    let arguments: Vec<String> = env::args().skip(1).collect();
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let (out, bytes) = match arguments[..] {
        ["photo", input, out, width, height] => (out, photo(input, size(width, height)?)?),
        ["video", input, out, width, height, fps, start, seconds] => {
            let clip = ["-ss", start, "-t", seconds];
            (out, video(input, size(width, height)?, fps, &clip)?)
        }
        ["still", input, out, width, height] => (out, still(input, size(width, height)?)?),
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
    Ok(in_pairs(&dither::sixteen_grays(&gray, size.width)))
}

/// Returns the picture in grays made from white and then in grays made from black, two pixels per
/// byte, the left one in the high half.
fn still(input: &str, size: Size) -> Result<Vec<u8>, Box<dyn Error>> {
    let gray = source::decode(input, size, &["-frames:v", "1"], &[])?;
    Ok([GRAYS_FROM_WHITE, GRAYS_FROM_BLACK]
        .iter()
        .flat_map(|palette| in_pairs(&dither::uneven_grays(&gray, size.width, palette)))
        .collect())
}

fn in_pairs(levels: &[u8]) -> Vec<u8> {
    levels
        .chunks_exact(2)
        .map(|pair| pair[0] << 4 | pair[1])
        .collect()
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
/// Returns every update: for each eight pixels a byte that tells which ones change, the left one in
/// the lowest bit, followed by the new levels of all that change, two per byte. Rows run from right
/// to left, as the panel is mounted.
fn clip(input: &str, range: &[&str], method: &str) -> Result<Vec<u8>, Box<dyn Error>> {
    let rate = match method.starts_with("short") {
        true => SHORT_UPDATES_PER_SECOND,
        false => UPDATES_PER_SECOND,
    };
    let gray = source::decode(input, CLIP, &["-r", rate], range)?;
    let paths = plan(&gray, &dither::blue_noise(), method)?;
    Ok((0..paths[0].len())
        .flat_map(|update| changes(&paths, update))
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
fn plan(gray: &[u8], noise: &[f32], method: &str) -> Result<Vec<Vec<u8>>, Box<dyn Error>> {
    let gamma = match method {
        "plain" | "ahead" => dither::GAMMA,
        _ => dither::GRAYS_GAMMA,
    };
    let (lights, plan_pixel): (&[f32], fn(&[f32]) -> Vec<u8>) = match method {
        "plain" => (&[0.0, 1.0], steps::follow),
        "ahead" => (&[0.0, 1.0], steps::look_ahead),
        "grays" => (&steps::GRAY_LIGHT, |targets| {
            steps::look_ahead_in_grays(targets, &steps::NORMAL)
        }),
        "short-rising" => (&steps::GRAY_LIGHT, |targets| {
            steps::look_ahead_in_grays(targets, &steps::RISING)
        }),
        "short" | "short-selective" | "short-bare" => (&steps::GRAY_LIGHT, |targets| {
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
    let paths: Vec<Vec<u8>> = (0..pixels)
        .map(|i| {
            let targets: Vec<f32> = frames
                .iter()
                .map(|frame| lights[usize::from(frame[i])])
                .collect();
            let levels = plan_pixel(&targets);
            assert_eq!(levels.last(), Some(&steps::WHITE_LEVEL));
            let has_moved = levels.iter().any(|&level| level != steps::WHITE_LEVEL);
            let needs_cleaning = match method {
                "short-bare" => false,
                "short-selective" => steps::last_rise(&levels, &steps::SHORT) >= LONG_RISE,
                _ => has_moved,
            };
            let cleaning = match needs_cleaning {
                true => steps::CLEANED_LEVEL,
                false => steps::WHITE_LEVEL,
            };
            [levels, vec![cleaning, steps::WHITE_LEVEL]].concat()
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
