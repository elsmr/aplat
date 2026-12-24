const NOISE_SIZE: usize = 64;
const NOISE_SPREAD: f32 = 1.9;
const GAMMA: f32 = 2.2;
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
            let (x, y) = (i % width % NOISE_SIZE, i / width % NOISE_SIZE);
            let light = (f32::from(gray) / 255.0).powf(GAMMA);
            let margin = if shown { -KEEP_MARGIN } else { KEEP_MARGIN };
            light > (noise[y * NOISE_SIZE + x] + margin).clamp(0.002, 0.998)
        })
        .collect()
}

/// Returns levels from 0 to 15, with rounding errors spread to the neighbours.
pub fn sixteen_grays(gray: &[u8], width: usize) -> Vec<u8> {
    const NEIGHBOURS: [(isize, usize, f32); 4] = [
        (1, 0, 7.0 / 16.0),
        (-1, 1, 3.0 / 16.0),
        (0, 1, 5.0 / 16.0),
        (1, 1, 1.0 / 16.0),
    ];
    let mut wanted: Vec<f32> = gray.iter().map(|&gray| f32::from(gray) / 17.0).collect();
    (0..wanted.len())
        .map(|i| {
            let level = wanted[i].round().clamp(0.0, 15.0);
            let error = wanted[i] - level;
            for (dx, dy, share) in NEIGHBOURS {
                let Some(x) = (i % width).checked_add_signed(dx).filter(|&x| x < width) else {
                    continue;
                };
                if let Some(neighbour) = wanted.get_mut((i / width + dy) * width + x) {
                    *neighbour += error * share;
                }
            }
            level as u8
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
    fn grays_keep_the_average() {
        let levels = sixteen_grays(&[100; 6400], 80);
        let sum: u32 = levels.iter().map(|&level| u32::from(level) * 17).sum();
        assert!(sum.abs_diff(640_000) < 6_400);
    }
}
