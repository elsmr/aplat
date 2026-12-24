//! Plans how pixels move when each update can take them only one step.

/// How light a pixel is after 0 to 4 steps from black, as a share of white.
pub const STEP_LIGHT: [f32; 5] = [0.0, 0.15, 0.45, 0.8, 1.0];
pub const WHITE: u8 = 4;
const MOVE_COST: f32 = 0.12;

/// * `targets` - how light the pixel should be after each update
///
/// Returns the step after each update, always moving towards the current target.
pub fn follow(targets: &[f32]) -> Vec<u8> {
    targets
        .iter()
        .scan(WHITE, |step, &target| {
            let wanted = nearest(target);
            *step = *step + u8::from(wanted > *step) - u8::from(wanted < *step);
            Some(*step)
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
/// Returns the step after each update that stays closest to all targets with few moves.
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
            Some(here)
        })
        .collect();
    steps.reverse();
    steps
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn following_lags_and_looking_ahead_starts_early() {
        let targets = [[1.0; 4], [0.0; 4], [0.0; 4]].concat();
        assert_eq!(follow(&targets), [4, 4, 4, 4, 3, 2, 1, 0, 0, 0, 0, 0]);
        let planned = look_ahead(&targets);
        assert!(planned[3] < 4 && planned[5] <= 1);
        assert_eq!(planned[11], 0);
    }

    #[test]
    fn a_short_flash_is_skipped_when_looking_ahead() {
        let targets = [1.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0];
        assert_eq!(follow(&targets)[3], 3);
        assert_eq!(look_ahead(&targets), [4; 7]);
    }
}
