//! Proves the numbers of the real panel, together with the waveform rules.

#[path = "../../firmware/src/panel.rs"]
#[allow(dead_code)]
mod panel;

#[path = "../../firmware/src/care.rs"]
mod care;

use care::{Care, refresh, rule};
use it8951::{Gray, Pass, Push, Pushes, plain, plain_and_photo, quick_step, step, still};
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
        assert!(is_balanced(plain_and_photo(pushes)), "{pushes:?}");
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

/// One pixel: what the display chip knows of it, and how many pushes it is from black.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Pixel {
    level: Gray,
    place: i32,
}

/// Lets an engine run for `count` pushes and the rest, like the page does.
fn drive(pushes: Pushes, pixel: Pixel, pass: Pass, bit: usize, count: u8) -> Pixel {
    let (rule, pair) = (plain_and_photo(pushes), (pixel.level, pass.levels()[bit]));
    let net = net(rule, pair);
    assert!((count.into()..LONGEST).all(|scan| rule(pair.0, pair.1, scan) == Push::Nothing));
    Pixel {
        level: pair.1,
        place: pixel.place + net,
    }
}

#[test]
fn a_photo_turns_gray_and_leaves_the_same_dots_behind_in_every_band() {
    for pushes in all_pushes() {
        let (few, full) = (pushes.gray, i32::from(pushes.full));
        let n = i32::from(few);
        for (dot, middle, gray) in (0..8).map(|bits| (bits & 1, bits >> 1 & 1, bits >> 2)) {
            let dots = Pixel {
                level: Pass::Dots.levels()[dot],
                place: dot as i32 * full,
            };
            let half = drive(pushes, dots, Pass::Middle, middle, 2 * few);
            let photo = drive(pushes, half, Pass::Grays, gray, few);
            let expected = match (dot, middle, gray) {
                (_, 1, _) => dots.place,
                (0, _, 0) => n,
                (0, ..) => 3 * n,
                (_, _, 0) => full - 3 * n,
                _ => full - n,
            };
            assert_eq!(photo.place, expected, "{pushes:?}");
            let back = drive(pushes, photo, Pass::Middle, middle, few);
            assert_eq!(back, half);
            assert_eq!(drive(pushes, back, Pass::Dots, dot, 2 * few), dots);
        }
    }
}

#[test]
fn photos_change_nothing_about_black_and_white() {
    let ends = [Gray::BLACK, Gray::WHITE];
    for pushes in all_pushes() {
        assert!(pushes.gray > 0 && 3 * pushes.gray < pushes.full);
        assert!(
            pairs()
                .filter(|(old, new)| ends.contains(old) && ends.contains(new))
                .all(|(old, new)| (0..LONGEST).all(|scan| {
                    plain_and_photo(pushes)(old, new, scan) == plain(pushes)(old, new, scan)
                }))
        );
    }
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
