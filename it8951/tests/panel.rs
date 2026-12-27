//! Proves the numbers of the real panel, together with the waveform rules.

#[path = "../../firmware/src/panel.rs"]
#[allow(dead_code)]
mod panel;

#[path = "../../firmware/src/care.rs"]
mod care;

use care::{Care, rule};
use it8951::{
    Gray, Push, Pushes, REFRESHED, plain, plain_or_refresh, quick_step, refresh, step, still,
};
use panel::PANEL;

const LONGEST: usize = 256;

fn pairs() -> impl Iterator<Item = (Gray, Gray)> {
    let grays = || (0..16).filter_map(Gray::new);
    grays().flat_map(move |old| grays().map(move |new| (old, new)))
}

/// Returns the pushes to white minus those to black.
fn net(rule: impl Fn(Gray, Gray, usize) -> Push, (old, new): (Gray, Gray)) -> i32 {
    (0..LONGEST)
        .map(|scan| match rule(old, new, scan) {
            Push::White => 1,
            Push::Black => -1,
            Push::Nothing => 0,
        })
        .sum()
}

fn is_balanced(rule: impl Fn(Gray, Gray, usize) -> Push) -> bool {
    pairs().all(|(old, new)| net(&rule, (old, new)) + net(&rule, (new, old)) == 0)
}

fn all_pushes() -> impl Iterator<Item = Pushes> {
    PANEL.bands.into_iter().map(|band| band.pushes)
}

#[test]
fn every_way_there_and_back_is_balanced_in_every_band() {
    for pushes in all_pushes() {
        assert!(is_balanced(plain(pushes)), "{pushes:?}");
        assert!(is_balanced(refresh(pushes)), "{pushes:?}");
        assert!(
            pairs().all(|pair| net(plain(pushes), pair) == net(refresh(pushes), pair)),
            "one after the other: {pushes:?}"
        );
    }
    assert!(is_balanced(step(PANEL.steps)));
    assert!(is_balanced(quick_step(PANEL.steps)));
    assert!(is_balanced(still(PANEL.still)));
}

#[test]
fn steps_are_balanced_on_every_detour() {
    let is_balanced = |rule: &dyn Fn(Gray, Gray, usize) -> Push| {
        pairs().all(|(a, b)| {
            (0..16)
                .filter_map(Gray::new)
                .all(|c| net(rule, (a, b)) + net(rule, (b, c)) == net(rule, (a, c)))
        })
    };
    assert!(is_balanced(&step(PANEL.steps)));
    assert!(is_balanced(&quick_step(PANEL.steps)));
}

#[test]
fn one_table_does_what_the_two_do() {
    let [black, white] = REFRESHED;
    let known = [Gray::BLACK, black, white, Gray::WHITE];
    for pushes in all_pushes() {
        let both = plain_or_refresh(pushes);
        assert!(is_balanced(both), "{pushes:?}");
        for (i, old) in known.into_iter().enumerate() {
            for scan in 0..LONGEST {
                let old_color = if i < 2 { Gray::BLACK } else { Gray::WHITE };
                let is =
                    |new, rule: Push| assert_eq!(both(old, new, scan), rule, "{old:?} {new:?}");
                is(Gray::BLACK, plain(pushes)(old_color, Gray::BLACK, scan));
                is(Gray::WHITE, plain(pushes)(old_color, Gray::WHITE, scan));
                is(black, refresh(pushes)(old_color, Gray::BLACK, scan));
                is(white, refresh(pushes)(old_color, Gray::WHITE, scan));
            }
        }
    }
}

#[test]
fn every_change_gets_all_its_pushes_before_the_engine_stops() {
    for pushes in all_pushes() {
        let full = i32::from(pushes.full);
        assert_eq!(net(plain(pushes), (Gray::BLACK, Gray::WHITE)), full);
        assert_eq!(net(refresh(pushes), (Gray::WHITE, Gray::BLACK)), -full);
        assert!(pairs().all(|(old, new)| {
            (pushes.full.into()..LONGEST).all(|scan| {
                plain(pushes)(old, new, scan) == Push::Nothing
                    && refresh(pushes)(old, new, scan) == Push::Nothing
            })
        }));
    }
}

#[test]
fn every_care_is_balanced_and_done_in_time() {
    for pushes in all_pushes() {
        let full = i32::from(pushes.full);
        for (from, to) in Care::ALL.iter().flat_map(|a| Care::ALL.map(|b| (*a, b))) {
            let (old, new) = (from.levels(), to.levels());
            for (i, j, expected) in [(0, 0, 0), (0, 1, full), (1, 0, -full), (1, 1, 0)] {
                let pair = (old[i], new[j]);
                assert_eq!(
                    net(rule(pushes), pair),
                    expected,
                    "{from:?} {to:?} {pushes:?}"
                );
                assert!(
                    (to.length(pushes).into()..LONGEST)
                        .all(|scan| rule(pushes)(pair.0, pair.1, scan) == Push::Nothing)
                );
            }
        }
    }
}

/// That mode pushes 96 times at 22 °C.
#[test]
fn no_care_pushes_more_often_than_the_clearing_mode_of_the_chip() {
    let pushes = PANEL.pushes(None, None);
    assert!(pairs().all(|(old, new)| {
        let is_push = |&scan: &usize| rule(pushes)(old, new, scan) != Push::Nothing;
        (0..LONGEST).filter(is_push).count() <= 96
    }));
}

fn full(celsius: Option<f32>, in_use: Option<Pushes>) -> u8 {
    PANEL.pushes(celsius, in_use).full
}

#[test]
fn a_colder_room_gets_more_pushes() {
    let at = |celsius| full(Some(celsius), None);
    assert_eq!(
        [-9.0, 0.0, 17.9, 18.0, 20.9, 21.0, 23.9, 24.0, 90.0].map(at),
        [72, 72, 36, 30, 30, 24, 24, 21, 11]
    );
    assert!(all_pushes().is_sorted_by(|colder, warmer| colder.full > warmer.full));
    assert!(
        PANEL
            .bands
            .is_sorted_by(|colder, warmer| colder.from < warmer.from)
    );
}

#[test]
fn without_a_sensor_it_is_22_degrees() {
    let cold = PANEL.pushes(Some(12.0), None);
    assert_eq!([full(None, None), full(None, Some(cold))], [24, 24]);
    assert_eq!(PANEL.told(None), 22);
}

#[test]
fn a_temperature_near_the_edge_does_not_go_back_and_forth() {
    let walk = |temperatures: &[f32]| -> Vec<u8> {
        temperatures
            .iter()
            .scan(None, |in_use, &celsius| {
                *in_use = Some(PANEL.pushes(Some(celsius), *in_use));
                in_use.map(|pushes| pushes.full)
            })
            .collect()
    };
    assert_eq!(walk(&[21.2, 20.8, 21.1, 20.6, 20.4]), [24, 24, 24, 24, 30]);
    assert_eq!(walk(&[20.4, 21.3, 20.9, 21.4, 21.6]), [30, 30, 30, 30, 24]);
    assert_eq!(walk(&[22.0, 9.0, 31.0]), [24, 49, 16]);
}

#[test]
fn the_chip_is_never_told_a_temperature_that_takes_too_long() {
    assert_eq!(
        [-20.0, 17.9, 60.0].map(|at| PANEL.told(Some(at))),
        [0, 17, 43]
    );
}
