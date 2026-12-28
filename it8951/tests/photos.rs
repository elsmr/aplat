//! Lets orders come in at any moment and in any order, on a chip that only knows what the real one
//! knows: the last level of every pixel. No pixel may end between black and white.

use it8951::{
    Area, Changes, Engine, Gray, Layer, Next, Pass, Push, Pushes, Step, Way, plain_and_photo,
};

const WIDTH: u16 = 12;
const HEIGHT: u16 = 6;
const PIXELS: usize = WIDTH as usize * HEIGHT as usize;
const WHOLE: Area = Area {
    x: 0,
    y: 0,
    width: WIDTH,
    height: HEIGHT,
};
const PUSHES: Pushes = Pushes {
    full: 24,
    away: 8,
    gray: 2,
};
const SCAN_US: u64 = 11_750;
const ACROSS: &[Step] = &[Step(Layer::Picture, Way::Across)];
const FLASH: &[Step] = &[
    Step(Layer::Black, Way::Across),
    Step(Layer::White, Way::Across),
    Step(Layer::Picture, Way::Across),
];
const NOTICE: &[Step] = &[Step(Layer::Notice, Way::Across)];

struct Noise(u32);

impl Noise {
    fn below(&mut self, end: u16) -> u16 {
        self.0 = self.0.wrapping_mul(0x0019_660D).wrapping_add(0x3C6E_F35F);
        ((self.0 >> 16) % u32::from(end)) as u16
    }

    fn area(&mut self) -> Area {
        let (x, y) = (self.below(WIDTH), self.below(HEIGHT));
        Area {
            x,
            y,
            width: 1 + self.below(WIDTH - x),
            height: 1 + self.below(HEIGHT - y),
        }
    }
}

fn inside(area: Area) -> impl Iterator<Item = usize> {
    (area.y..area.y + area.height)
        .flat_map(move |y| (area.x..area.x + area.width).map(move |x| usize::from(y * WIDTH + x)))
}

struct Chip {
    layers: [[usize; PIXELS]; 6],
    levels: [Gray; PIXELS],
    /// Pushes away from black.
    places: [i32; PIXELS],
    bits: Pass,
    running: [Option<(Area, u64)>; 16],
    started_us: u64,
}

impl Chip {
    fn load(&mut self, layer: Layer, area: Area, noise: &mut Noise) {
        assert!(
            !self
                .running
                .iter()
                .flatten()
                .any(|(other, _)| other.overlaps(area))
        );
        inside(area).for_each(|i| self.layers[layer as usize][i] = noise.below(2).into());
    }

    fn start(&mut self, i: usize, area: Area, Step(layer, way): Step, now_us: u64) {
        assert!(
            !self
                .running
                .iter()
                .flatten()
                .any(|(other, _)| other.overlaps(area))
        );
        self.running[i] = Some((area, now_us + time_us(way)));
        self.started_us = now_us;
        let rule = plain_and_photo(PUSHES);
        for i in inside(area) {
            let new = self.bits.levels()[self.layers[layer as usize][i]];
            for scan in 0..way.count(PUSHES).into() {
                self.places[i] += match rule(self.levels[i], new, scan) {
                    Push::White => 1,
                    Push::Black => -1,
                    Push::Nothing => 0,
                };
            }
            self.levels[i] = new;
            match (new, self.places[i]) {
                (Gray::BLACK, place) => assert_eq!(place, 0),
                (Gray::WHITE, place) => assert_eq!(place, 24),
                (_, place) => assert!((0..=24).contains(&place)),
            }
        }
    }
}

fn time_us(way: Way) -> u64 {
    u64::from(way.count(PUSHES) + 2) * SCAN_US
}

fn go_on(changes: &mut Changes<()>, chip: &mut Chip, now_us: u64) {
    chip.running.iter_mut().for_each(|slot| {
        slot.take_if(|(_, ends_us)| *ends_us <= now_us);
    });
    for (i, engine) in Engine::all().enumerate() {
        match changes.look(engine, chip.running[i].is_none(), now_us, time_us) {
            Some(Next::Start { area, step, levels }) => {
                if let Some(pass) = levels {
                    assert!(now_us >= chip.started_us + 12_000);
                    chip.bits = pass;
                }
                chip.start(i, area, step, now_us);
            }
            Some(Next::Hangs) => panic!("engine {i} hangs"),
            Some(Next::Done(_)) | None => {}
        }
    }
}

/// Returns how often a photo was gray at the end of a wait.
fn storm(seed: u32) -> usize {
    let mut noise = Noise(seed);
    let mut changes = Changes::NONE;
    let mut chip = Chip {
        layers: [[1; PIXELS]; 6],
        levels: [Gray::WHITE; PIXELS],
        places: [24; PIXELS],
        bits: Pass::Dots,
        running: [None; 16],
        started_us: 0,
    };
    chip.layers[Layer::Black as usize] = [0; PIXELS];
    let (mut now_us, mut grays) = (1_000_000, 0);
    for _ in 0..400 {
        let (area, order) = (noise.area(), noise.below(8));
        while !changes.make_room(area) {
            now_us += 2_000;
            go_on(&mut changes, &mut chip, now_us);
        }
        match order {
            0 | 1 => {
                chip.load(Layer::Picture, area, &mut noise);
                changes.add(area, Some(()), ACROSS);
            }
            2 => {
                chip.load(Layer::Picture, area, &mut noise);
                changes.leave_unshown(area);
                changes.add(area, Some(()), &[]);
            }
            3 => changes.add(area, Some(()), FLASH),
            4 => {
                chip.load(Layer::Notice, area, &mut noise);
                changes.leave_unshown(area);
                changes.add(area, None, NOTICE);
            }
            5 if !changes.is_running() && changes.pause_photos() => {
                while changes.is_running() {
                    now_us += 2_000;
                    go_on(&mut changes, &mut chip, now_us);
                }
                let is_dot = |level: &Gray| [Gray::BLACK, Gray::WHITE].contains(level);
                assert!(chip.levels.iter().all(is_dot));
                changes.resume_photos();
            }
            _ => {
                chip.load(Layer::Middle, area, &mut noise);
                chip.load(Layer::Grays, area, &mut noise);
                changes.turn_gray(area, Some(()));
            }
        }
        for _ in 0..noise.below(300) {
            now_us += 2_000;
            go_on(&mut changes, &mut chip, now_us);
        }
        let is_gray = |&&place: &&i32| place != 0 && place != 24;
        grays += usize::from(chip.places.iter().filter(is_gray).count() > 0);
    }
    while !changes.make_room(WHOLE) {
        now_us += 2_000;
        go_on(&mut changes, &mut chip, now_us);
    }
    changes.add(WHOLE, None, ACROSS);
    go_on(&mut changes, &mut chip, now_us + 12_000);
    let picture = chip.layers[Layer::Picture as usize];
    assert_eq!(chip.places, picture.map(|bit| bit as i32 * 24));
    grays
}

#[test]
fn no_order_at_any_moment_leaves_a_pixel_wrong() {
    let grays: usize = (0..60).map(storm).sum();
    assert!(grays > 5_000, "only {grays}");
}

fn settle(changes: &mut Changes<u8>, mut now_us: u64) -> (Vec<Step>, u64) {
    let (mut steps, mut ends_us) = (vec![], [0; 16]);
    while changes.is_running() {
        for (i, engine) in Engine::all().enumerate() {
            if let Some(Next::Start { step, .. }) =
                changes.look(engine, ends_us[i] <= now_us, now_us, time_us)
            {
                steps.push(step);
                ends_us[i] = now_us + time_us(step.1);
            }
        }
        now_us = changes.next_look_us(now_us).unwrap_or(now_us);
    }
    (steps, now_us)
}

const PHOTO: Area = Area {
    x: 2,
    y: 0,
    width: 6,
    height: 4,
};

#[test]
fn a_photo_is_gray_or_dots_within_an_eighth_of_a_second() {
    let mut changes = Changes::NONE;
    changes.turn_gray(PHOTO, Some(1));
    let (steps, gray_us) = settle(&mut changes, 1_000_000);
    assert_eq!(steps.len(), 2);
    assert!(!changes.make_room(PHOTO));
    let (steps, dots_us) = settle(&mut changes, gray_us);
    assert_eq!(
        steps,
        [
            Step(Layer::Middle, Way::ToGray),
            Step(Layer::Picture, Way::ToMiddle)
        ]
    );
    assert!(changes.make_room(PHOTO));
    assert!(gray_us - 1_000_000 <= 125_000 && dots_us - gray_us <= 125_000);
}

#[test]
fn beside_a_gray_photo_nothing_waits_and_the_photo_stays() {
    let beside = Area { x: 8, ..PHOTO };
    let mut changes = Changes::NONE;
    changes.turn_gray(PHOTO, Some(1));
    let (_, now_us) = settle(&mut changes, 1_000_000);
    assert!(changes.make_room(beside));
    changes.add(beside, Some(2), ACROSS);
    let levels = changes.look(Engine::FIRST, true, now_us, time_us);
    assert!(matches!(levels, Some(Next::Start { area, .. }) if area == beside));
    assert_eq!(settle(&mut changes, now_us + time_us(Way::Across)).0, []);
    assert!(!changes.make_room(PHOTO), "it was still gray");
}
