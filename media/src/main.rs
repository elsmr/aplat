mod dither;
mod source;
mod steps;

use std::{env, error::Error, fs};

use source::Size;

const USAGE: &str = "usage: media photo <in> <out> <width> <height>
       media video <in> <out> <width> <height> <fps> <start seconds> <seconds>
       media compare <in> <out> <start seconds> <seconds> <first> <second>
       where first and second are plain, ahead or grays, or one of these with +deep";

const CLIP: Size = Size {
    width: 640,
    height: 360,
};
const UPDATES_PER_SECOND: &str = "13.3";
const UPDATES_TO_WHITE: usize = 5;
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
        ["compare", input, out, start, seconds, first, second] => {
            let clip = ["-ss", start, "-t", seconds];
            (out, compare(input, &clip, [first, second])?)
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

/// Plans a clip in two ways.
///
/// Returns the levels of all pixels for every update of the first and then of the second way, two
/// per byte, the left one in the low half.
fn compare(input: &str, clip: &[&str], variants: [&str; 2]) -> Result<Vec<u8>, Box<dyn Error>> {
    let gray = source::decode(input, CLIP, &["-r", UPDATES_PER_SECOND], clip)?;
    let noise = dither::blue_noise();
    let plans = variants
        .iter()
        .map(|variant| plan(&gray, &noise, variant))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(plans
        .iter()
        .flat_map(|paths| {
            (0..paths[0].len()).flat_map(move |update| {
                paths
                    .chunks_exact(2)
                    .map(move |pair| pair[0][update] | pair[1][update] << 4)
            })
        })
        .collect())
}

/// Returns for every pixel its level after each update, white and cleaned at the end.
/// The last updates are for the long pulse.
fn plan(gray: &[u8], noise: &[f32], variant: &str) -> Result<Vec<Vec<u8>>, Box<dyn Error>> {
    let (method_name, is_deep) = match variant.strip_suffix("+deep") {
        Some(name) => (name, true),
        None => (variant, false),
    };
    let gamma = match method_name {
        "grays" => dither::GRAYS_GAMMA,
        _ => dither::GAMMA,
    };
    let (lights, method): (&[f32], fn(&[f32]) -> Vec<u8>) = match method_name {
        "plain" => (&[0.0, 1.0], steps::follow),
        "ahead" => (&[0.0, 1.0], steps::look_ahead),
        "grays" => (&steps::GRAY_LIGHT, steps::look_ahead_in_grays),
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
            let levels = method(&targets);
            assert_eq!(levels.last(), Some(&steps::WHITE_LEVEL));
            let has_moved = levels.iter().any(|&level| level != steps::WHITE_LEVEL);
            let cleaning = match has_moved {
                true => steps::CLEANED_LEVEL,
                false => steps::WHITE_LEVEL,
            };
            let group = (noise_at(i) * CLEANING_GROUPS as f32) as usize;
            let deep_cleaning = (0..=CLEANING_GROUPS).map(|turn| match turn == group {
                true if is_deep && has_moved => steps::DEEP_CLEANED_LEVEL,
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
    println!("{variant}: {moves} moves");
    Ok(paths)
}
