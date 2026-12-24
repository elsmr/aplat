//! Plans how pixels move when each update can push them only a little.
//!
//! Plans are levels of the waveform table in `it8951/src/steps.rs`.

/// How light a pixel is after 0 to 4 steps from black, as a share of white.
const STEP_LIGHT: [f32; 5] = [0.0, 0.15, 0.45, 0.8, 1.0];
const WHITE: u8 = 4;
const STEP_LEVELS: [u8; 5] = [0, 3, 6, 9, 15];
pub const WHITE_LEVEL: u8 = 15;
pub const CLEANED_LEVEL: u8 = 10;
pub const DEEP_CLEANED_LEVEL: u8 = 12;
const MOVE_COST: f32 = 0.12;
/// Per update that a pixel should be black or white but still lacks some pushes.
const UNFINISHED_COST: f32 = 0.1;
/// Difference in light that is not worth a correction.
const TOLERANCE: f32 = 0.05;

/// * `targets` - how light the pixel should be after each update
///
/// Returns the level after each update, always moving towards the current target.
pub fn follow(targets: &[f32]) -> Vec<u8> {
    targets
        .iter()
        .scan(WHITE, |step, &target| {
            let wanted = nearest(target);
            *step = *step + u8::from(wanted > *step) - u8::from(wanted < *step);
            Some(STEP_LEVELS[usize::from(*step)])
        })
        .collect()
}

fn nearest(target: f32) -> u8 {
    let distance = |step: &u8| (STEP_LIGHT[usize::from(*step)] - target).abs();
    (0..=WHITE)
        .min_by(|a, b| distance(a).total_cmp(&distance(b)))
        .unwrap_or(WHITE)
}

/// * `targets` - how light the pixel should be after each update
///
/// Returns the level after each update that stays closest to all targets with few moves.
pub fn look_ahead(targets: &[f32]) -> Vec<u8> {
    let start: [f32; 5] = std::array::from_fn(|step| match step as u8 {
        WHITE => 0.0,
        _ => f32::INFINITY,
    });
    let (costs, origins) = targets.iter().fold(
        (start, Vec::with_capacity(targets.len())),
        |(costs, mut origins), &target| {
            let best: [(f32, u8); 5] = std::array::from_fn(|step| {
                let (cost, from) = (step.saturating_sub(1)..=(step + 1).min(4))
                    .map(|from| (costs[from] + MOVE_COST * step.abs_diff(from) as f32, from))
                    .min_by(|a, b| a.0.total_cmp(&b.0))
                    .expect("a step has neighbours");
                (cost + (STEP_LIGHT[step] - target).abs(), from as u8)
            });
            origins.push(best.map(|(_, from)| from));
            (best.map(|(cost, _)| cost), origins)
        },
    );
    let last = (0..=WHITE)
        .min_by(|&a, &b| costs[usize::from(a)].total_cmp(&costs[usize::from(b)]))
        .unwrap_or(WHITE);
    let mut steps: Vec<u8> = origins
        .iter()
        .rev()
        .scan(last, |step, from| {
            let here = *step;
            *step = from[usize::from(here)];
            Some(STEP_LEVELS[usize::from(here)])
        })
        .collect();
    steps.reverse();
    steps
}

/// Pushes from black and the level for a place where a pixel can rest.
type Place = (usize, u8);

/// How far one update can push, and the places to rest that suit it.
pub struct Stride {
    places: &'static [Place],
    max_pushes: usize,
}

pub const NORMAL: Stride = Stride {
    places: &PLACES,
    max_pushes: 6,
};
pub const SHORT: Stride = Stride {
    places: &CLOSER_PLACES,
    max_pushes: 4,
};

const PLACES: [Place; 9] = [
    (0, 0),
    (2, 1),
    (3, 14),
    (6, 3),
    (12, 6),
    (18, 9),
    (21, 13),
    (22, 11),
    (24, WHITE_LEVEL),
];
const CLOSER_PLACES: [Place; 10] = [
    (0, 0),
    (2, 1),
    (3, 14),
    (6, 3),
    (10, 5),
    (14, 7),
    (18, 9),
    (21, 13),
    (22, 11),
    (24, WHITE_LEVEL),
];
/// How light the grays look, from black to white.
pub const GRAY_LIGHT: [f32; 5] = [0.0, 0.25, 0.46, 0.7, 1.0];
/// Share of the way to white or black that a pixel goes with 0 to 6 pushes, judged by eye.
/// The effect of a single push is unknown, so plans do without it.
const RESPONSE_TO_WHITE: [Option<f32>; 7] = [
    Some(0.0),
    None,
    Some(0.25),
    Some(0.5),
    Some(0.6),
    Some(0.7),
    Some(0.75),
];
const RESPONSE_TO_BLACK: [Option<f32>; 7] = [
    Some(0.0),
    None,
    Some(0.32),
    Some(0.58),
    Some(0.68),
    Some(0.77),
    Some(0.82),
];

#[derive(Clone, Copy)]
struct Path {
    cost: f32,
    light: f32,
    from: usize,
}

impl Path {
    /// Returns the path extended by one update, if one update can get there.
    fn go(self, stride: &Stride, from: usize, to: usize, target: f32) -> Option<Self> {
        let (start, end) = (stride.places[from].0, stride.places[to].0);
        let (goal, responses) = match end > start {
            true => (1.0, RESPONSE_TO_WHITE),
            false => (0.0, RESPONSE_TO_BLACK),
        };
        let distance = start.abs_diff(end);
        if distance > stride.max_pushes {
            return None;
        }
        let light = self.light + (goal - self.light) * responses[distance]?;
        let effort = if from == to { 0.0 } else { MOVE_COST };
        let is_unfinished = (target == 0.0 && end != 0) || (target == 1.0 && end != 24);
        let debt = if is_unfinished { UNFINISHED_COST } else { 0.0 };
        let duration = stride.max_pushes as f32 / NORMAL.max_pushes as f32;
        Some(Self {
            cost: self.cost
                + effort
                + (debt + ((light - target).abs() - TOLERANCE).max(0.0)) * duration,
            light,
            from,
        })
    }
}

/// Plans with grays and with how fast the ink responds.
///
/// * `targets` - how light the pixel should be after each update
///
/// Returns the level after each update, ending white.
pub fn look_ahead_in_grays(targets: &[f32], stride: &Stride) -> Vec<u8> {
    let white = stride.places.len() - 1;
    let start: Vec<Option<Path>> = (0..=white)
        .map(|place| {
            (place == white).then_some(Path {
                cost: 0.0,
                light: 1.0,
                from: white,
            })
        })
        .collect();
    let history: Vec<Vec<Option<Path>>> = targets
        .iter()
        .scan(start, |paths, &target| {
            *paths = (0..=white)
                .map(|to| {
                    paths
                        .iter()
                        .enumerate()
                        .filter_map(|(from, path)| path.as_ref()?.go(stride, from, to, target))
                        .min_by(|a, b| a.cost.total_cmp(&b.cost))
                })
                .collect();
            Some(paths.clone())
        })
        .collect();
    let mut levels: Vec<u8> = history
        .iter()
        .rev()
        .scan(white, |place, paths| {
            let here = *place;
            *place = paths[here].map_or(white, |path| path.from);
            Some(stride.places[here].1)
        })
        .collect();
    levels.reverse();
    levels
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn following_lags_and_looking_ahead_starts_early() {
        let targets = [[1.0; 4], [0.0; 4], [0.0; 4]].concat();
        assert_eq!(follow(&targets), [15, 15, 15, 15, 9, 6, 3, 0, 0, 0, 0, 0]);
        let planned = look_ahead(&targets);
        assert!(planned[3] < 15 && planned[5] <= 3);
        assert_eq!(planned[11], 0);
    }

    #[test]
    fn grays_take_one_short_move_from_the_nearest_end() {
        let targets = [[1.0; 12], [0.46; 12], [0.0; 12], [0.46; 12], [1.0; 12]].concat();
        for stride in [NORMAL, SHORT] {
            let planned = look_ahead_in_grays(&targets, &stride);
            assert_eq!((planned[18], planned[42], planned[59]), (13, 14, 15));
            let pushes = |level| {
                stride
                    .places
                    .iter()
                    .find(|place| place.1 == level)
                    .unwrap()
                    .0
            };
            assert!(
                planned
                    .windows(2)
                    .all(|pair| pushes(pair[0]).abs_diff(pushes(pair[1])) <= stride.max_pushes)
            );
        }
    }

    #[test]
    fn a_short_flash_is_skipped_when_looking_ahead() {
        let targets = [1.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0];
        assert_eq!(follow(&targets)[3], 9);
        assert_eq!(look_ahead(&targets), [15; 7]);
    }
}
