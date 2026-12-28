use crate::{Area, Engine, Pass, Pushes};

const ENGINES: usize = Engine::COUNT as usize;
/// More photos at a time stay dots.
pub const MOST_PHOTOS: usize = 8;
/// An engine reads the levels of the bits 0 and 1 during its first scan. On the device 6 ms after a
/// start were enough, less gave wrong rows.
const LEVELS_FREE_AFTER_US: u64 = 12_000;
const LOOK_AGAIN_US: u64 = 2_000;
/// Much longer than an engine needs.
const PATIENCE_US: u64 = 2_000_000;

const TO_GRAYS: &[Step] = &[
    Step(Layer::Middle, Way::ToMiddle),
    Step(Layer::Grays, Way::ToGray),
];
/// Moves only what is not as in the memory yet.
const SURELY_TO_GRAYS: &[Step] = &[
    Step(Layer::Picture, Way::Across),
    Step(Layer::Middle, Way::ToMiddle),
    Step(Layer::Grays, Way::ToGray),
];
const TO_DOTS: &[Step] = &[
    Step(Layer::Middle, Way::ToGray),
    Step(Layer::Picture, Way::ToMiddle),
];

/// Pictures of the whole page, side by side in the chip's memory.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layer {
    Picture,
    Black,
    White,
    /// Pictures of the screen itself, so that the page below stays whole.
    Notice,
    /// For the two passes that make a photo gray.
    Middle,
    Grays,
}

impl Layer {
    const fn pass(self) -> Pass {
        match self {
            Self::Middle => Pass::Middle,
            Self::Grays => Pass::Grays,
            _ => Pass::Dots,
        }
    }
}

/// How far the ink goes at most.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Way {
    /// From black to white, or back.
    Across,
    /// Between black or white and the middle of a photo on its way.
    ToMiddle,
    /// Between that middle and a gray.
    ToGray,
}

impl Way {
    pub const fn count(self, Pushes { full, gray, .. }: Pushes) -> u8 {
        match self {
            Self::Across => full,
            Self::ToMiddle => 2 * gray,
            Self::ToGray => gray,
        }
    }
}

/// One run of an engine.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Step(pub Layer, pub Way);

/// What to do with an engine that is ready.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Next<T> {
    Start {
        area: Area,
        step: Step,
        /// Has to be set before the start if it is there.
        levels: Option<Pass>,
    },
    /// The ink of the order with this ticket stands still.
    Done(Option<T>),
    /// It takes far too long.
    Hangs,
}

/// Area that one engine takes through its steps.
#[derive(Clone, Copy)]
struct Change<T> {
    area: Area,
    ticket: Option<T>,
    next: &'static [Step],
    ends_us: u64,
}

/// What every engine does, and where the page has photos in grays.
///
/// The way back from grays needs the pictures that made them. So nothing may be loaded or shown in
/// an area before `make_room` says yes: it brings the photos there back to dots.
pub struct Changes<T> {
    running: [Option<Change<T>>; ENGINES],
    photos: [Option<Area>; MOST_PHOTOS],
    /// These turn gray again after a new table.
    paused: [Option<Area>; MOST_PHOTOS],
    /// Around all that may look different on the glass than in `Layer::Picture`.
    unshown: Option<Area>,
    /// What the bits mean for the next engine, missing when nobody is sure.
    levels: Option<Pass>,
    started_us: u64,
}

impl<T: Copy> Changes<T> {
    pub const NONE: Self = Self {
        running: [None; ENGINES],
        photos: [None; MOST_PHOTOS],
        paused: [None; MOST_PHOTOS],
        unshown: None,
        levels: None,
        started_us: 0,
    };

    pub fn is_running(&self) -> bool {
        self.running.iter().any(Option::is_some)
    }

    /// Returns whether an engine is free and nothing in the area is still changing.
    pub fn is_free(&self, area: Area) -> bool {
        self.running.iter().any(Option::is_none)
            && !self
                .running
                .iter()
                .flatten()
                .any(|change| change.area.overlaps(area))
    }

    /// Makes the next start set the levels again. For after a rest, when the chip may have lost them.
    pub fn forget_levels(&mut self) {
        self.levels = None;
    }

    /// Starts to bring photos in the area back to dots.
    ///
    /// Returns whether the area can change now. If not, ask again later.
    pub fn make_room(&mut self, area: Area) -> bool {
        let is_there = |photo: &mut Area| photo.overlaps(area);
        self.paused.iter_mut().for_each(|photo| {
            photo.take_if(is_there);
        });
        for i in 0..MOST_PHOTOS {
            if let Some(photo) = self.photos[i]
                && photo.overlaps(area)
                && self.is_free(photo)
            {
                self.photos[i] = None;
                self.run(photo, None, TO_DOTS);
            }
        }
        self.is_free(area) && !overlap_any(&self.photos, area)
    }

    /// Notes that the memory has something for the area that is not on the glass, or the glass
    /// something that is not in the memory.
    pub fn leave_unshown(&mut self, area: Area) {
        self.unshown = Some(self.unshown.map_or(area, |other| other.around(area)));
    }

    /// * `next` - steps for one engine; none if nothing has to be seen
    pub fn add(&mut self, area: Area, ticket: Option<T>, next: &'static [Step]) {
        if let Some(Step(Layer::Picture, _)) = next.last() {
            self.unshown.take_if(|unshown| area.covers(*unshown));
        }
        self.run(area, ticket, next);
    }

    /// Makes the dots of an area gray.
    pub fn turn_gray(&mut self, area: Area, ticket: Option<T>) {
        let is_sure = !overlap_any(&[self.unshown], area);
        let next = match self.photos.iter_mut().find(|photo| photo.is_none()) {
            Some(photo) => {
                *photo = Some(area);
                if is_sure { TO_GRAYS } else { SURELY_TO_GRAYS }
            }
            None => &[],
        };
        self.run(area, ticket, next);
    }

    /// Brings all photos back to dots until `resume_photos`, for a table with other pushes. Only
    /// while nothing runs.
    ///
    /// Returns whether there are any.
    pub fn pause_photos(&mut self) -> bool {
        let photos = core::mem::replace(&mut self.photos, [None; MOST_PHOTOS]);
        photos
            .into_iter()
            .flatten()
            .for_each(|photo| self.run(photo, None, TO_DOTS));
        let has_photos = photos.iter().any(Option::is_some);
        if has_photos {
            self.paused = photos;
        }
        has_photos
    }

    pub fn resume_photos(&mut self) {
        core::mem::replace(&mut self.paused, [None; MOST_PHOTOS])
            .into_iter()
            .flatten()
            .for_each(|photo| self.turn_gray(photo, None));
    }

    /// Returns when `look` may have something to do.
    pub fn next_look_us(&self, now_us: u64) -> Option<u64> {
        self.running
            .iter()
            .flatten()
            .map(|change| change.ends_us)
            .min()
            .map(|ends_us| ends_us.max(now_us + LOOK_AGAIN_US))
    }

    /// Lets one engine go on. What it returns has to be done at once.
    ///
    /// * `is_ready` - whether the engine stands still
    /// * `time_us` - told how far the ink goes
    pub fn look(
        &mut self,
        engine: Engine,
        is_ready: bool,
        now_us: u64,
        time_us: impl Fn(Way) -> u64,
    ) -> Option<Next<T>> {
        let slot = &mut self.running[engine.number()];
        let change = (*slot)?;
        if !is_ready {
            return (now_us > change.ends_us + PATIENCE_US).then_some(Next::Hangs);
        }
        let Some((&step, next)) = change.next.split_first() else {
            *slot = None;
            return Some(Next::Done(change.ticket));
        };
        let Step(layer, way) = step;
        let levels = (self.levels != Some(layer.pass())).then_some(layer.pass());
        if levels.is_some() && now_us < self.started_us + LEVELS_FREE_AFTER_US {
            return None;
        }
        self.levels = Some(layer.pass());
        self.started_us = now_us;
        *slot = Some(Change {
            next,
            ends_us: now_us + time_us(way),
            ..change
        });
        let area = change.area;
        Some(Next::Start { area, step, levels })
    }

    fn run(&mut self, area: Area, ticket: Option<T>, next: &'static [Step]) {
        if let Some(free) = self.running.iter_mut().find(|change| change.is_none()) {
            *free = Some(Change {
                area,
                ticket,
                next,
                ends_us: 0,
            });
        }
    }
}

fn overlap_any(areas: &[Option<Area>], area: Area) -> bool {
    areas.iter().flatten().any(|other| other.overlaps(area))
}
