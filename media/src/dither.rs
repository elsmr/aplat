const NOISE_SIZE: usize = 64;
const NOISE_SPREAD: f32 = 1.9;
/// Brightness of a screen; a lower one gives a lighter picture.
pub const GAMMA: f32 = 2.2;
/// Compensates for grays that look darker than they were judged on their own.
pub const GRAYS_GAMMA: f32 = 1.5;
const KEEP_MARGIN: f32 = 0.04;

/// Returns 64 x 64 thresholds between 0 and 1, spread so that no clumps appear.
pub fn blue_noise() -> Vec<f32> {
    let cells = NOISE_SIZE * NOISE_SIZE;
    let mut crowding = vec![0.0_f32; cells];
    let mut thresholds = vec![f32::NAN; cells];
    for rank in 0..cells {
        let emptiest = (0..cells)
            .filter(|&i| thresholds[i].is_nan())
            .min_by(|&a, &b| crowding[a].total_cmp(&crowding[b]))
            .expect("one free cell per rank");
        thresholds[emptiest] = (rank as f32 + 0.5) / cells as f32;
        for (i, value) in crowding.iter_mut().enumerate() {
            *value += (-distance_squared(i, emptiest) / (2.0 * NOISE_SPREAD.powi(2))).exp();
        }
    }
    thresholds
}

/// Returns the threshold for a pixel of a picture of any size.
pub fn threshold(noise: &[f32], x: usize, y: usize) -> f32 {
    noise[y % NOISE_SIZE * NOISE_SIZE + x % NOISE_SIZE]
}

fn distance_squared(a: usize, b: usize) -> f32 {
    let wrapped = |a: usize, b: usize| a.abs_diff(b).min(NOISE_SIZE - a.abs_diff(b)) as f32;
    wrapped(a % NOISE_SIZE, b % NOISE_SIZE).powi(2)
        + wrapped(a / NOISE_SIZE, b / NOISE_SIZE).powi(2)
}

/// * `shown` - what the pixels are now; they keep it when the choice is close
///
/// Returns which pixels should be white.
pub fn black_and_white(gray: &[u8], shown: &[bool], width: usize, noise: &[f32]) -> Vec<bool> {
    gray.iter()
        .zip(shown)
        .enumerate()
        .map(|(i, (&gray, &shown))| {
            let light = (f32::from(gray) / 255.0).powf(GAMMA);
            let margin = if shown { -KEEP_MARGIN } else { KEEP_MARGIN };
            light > (threshold(noise, i % width, i / width) + margin).clamp(0.002, 0.998)
        })
        .collect()
}

/// * `lights` - how light each level is, from black at 0 to white at 1
/// * `shown` - what level the pixels have now; they keep it when the choice is close
///
/// Returns the index of a level for every pixel.
pub fn few_grays(
    gray: &[u8],
    shown: &[u8],
    width: usize,
    noise: &[f32],
    lights: &[f32],
    gamma: f32,
) -> Vec<u8> {
    let top = (lights.len() - 1) as f32;
    let positions: Vec<f32> = (0..=255)
        .map(|gray| position((gray as f32 / 255.0).powf(gamma), lights))
        .collect();
    gray.iter()
        .zip(shown)
        .enumerate()
        .map(|(i, (&gray, &shown))| {
            let position = positions[usize::from(gray)];
            let level = position + 0.5 - threshold(noise, i % width, i / width);
            let is_plain = position < 0.002 || position > top - 0.002;
            match (level - f32::from(shown)).abs() < 0.5 + KEEP_MARGIN {
                _ if is_plain => position.round() as u8,
                true => shown,
                false => level.round().clamp(0.0, top) as u8,
            }
        })
        .collect()
}

/// Returns where a brightness lies on the scale of levels, such as 1.5 for halfway 1 and 2.
fn position(light: f32, lights: &[f32]) -> f32 {
    lights
        .windows(2)
        .zip(0_u8..)
        .find(|(pair, _)| light <= pair[1])
        .map_or((lights.len() - 1) as f32, |(pair, below)| {
            f32::from(below) + (light - pair[0]) / (pair[1] - pair[0])
        })
}

/// Returns levels from 0 to 15, with rounding errors spread to the neighbours.
pub fn sixteen_grays(gray: &[u8], width: usize) -> Vec<u8> {
    let palette: Vec<(f32, u8)> = (0..16).map(|level| (f32::from(level), level)).collect();
    diffuse(
        gray.iter().map(|&gray| f32::from(gray) / 17.0),
        width,
        &palette,
    )
}

/// * `palette` - how light each available level is, and the level
///
/// Returns the levels, with errors in light spread to the neighbours.
pub fn uneven_grays(gray: &[u8], width: usize, palette: &[(f32, u8)]) -> Vec<u8> {
    let light = |&gray: &u8| (f32::from(gray) / 255.0).powf(GRAYS_GAMMA);
    diffuse(gray.iter().map(light), width, palette)
}

fn diffuse(wanted: impl Iterator<Item = f32>, width: usize, palette: &[(f32, u8)]) -> Vec<u8> {
    const NEIGHBOURS: [(isize, usize, f32); 4] = [
        (1, 0, 7.0 / 16.0),
        (-1, 1, 3.0 / 16.0),
        (0, 1, 5.0 / 16.0),
        (1, 1, 1.0 / 16.0),
    ];
    let mut wanted: Vec<f32> = wanted.collect();
    (0..wanted.len())
        .map(|i| {
            let distance = |value: f32| (value - wanted[i]).abs();
            let &(value, level) = palette
                .iter()
                .min_by(|a, b| distance(a.0).total_cmp(&distance(b.0)))
                .expect("a palette has levels");
            let error = wanted[i] - value;
            for (dx, dy, share) in NEIGHBOURS {
                let Some(x) = (i % width).checked_add_signed(dx).filter(|&x| x < width) else {
                    continue;
                };
                if let Some(neighbour) = wanted.get_mut((i / width + dy) * width + x) {
                    *neighbour += error * share;
                }
            }
            level
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn half_the_light_makes_half_the_pixels_white() {
        let noise = blue_noise();
        let gray = [(0.5_f32.powf(1.0 / GAMMA) * 255.0) as u8; 4096];
        let from = |shown| black_and_white(&gray, &[shown; 4096], 64, &noise);
        let whites = |pixels: Vec<bool>| pixels.into_iter().filter(|&white| white).count();
        assert!((1700..2048).contains(&whites(from(false))));
        assert!((2048..2400).contains(&whites(from(true))));
    }

    #[test]
    fn a_still_image_stops_changing() {
        let noise = blue_noise();
        let gray: Vec<u8> = (0..4096).map(|i| (i / 16) as u8).collect();
        let first = black_and_white(&gray, &[true; 4096], 64, &noise);
        assert_eq!(black_and_white(&gray, &first, 64, &noise), first);
    }

    #[test]
    fn few_grays_keep_the_average_light() {
        let lights = [0.0, 0.15, 0.45, 0.8, 1.0];
        let gray = [(0.3_f32.powf(1.0 / GAMMA) * 255.0) as u8; 4096];
        let levels = few_grays(&gray, &[4; 4096], 64, &blue_noise(), &lights, GAMMA);
        let sum: f32 = levels.iter().map(|&level| lights[usize::from(level)]).sum();
        assert!((sum / 4096.0 - 0.3).abs() < 0.03);
    }

    #[test]
    fn grays_keep_the_average() {
        let levels = sixteen_grays(&[100; 6400], 80);
        let sum: u32 = levels.iter().map(|&level| u32::from(level) * 17).sum();
        assert!(sum.abs_diff(640_000) < 6_400);
    }
}
