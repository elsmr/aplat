//! What the screen says by itself, over any page: small signs in the corner, and at what was touched
//! why it did nothing.

use heapless::{String, Vec};
use it8951::Area;

use super::letters::{self, Sign, stamp};
use crate::{HEIGHT, Level, WIDTH};

/// As long as a label of the page can be.
pub const MOST_LETTERS: usize = 40;
pub type Words = String<MOST_LETTERS>;

/// Where every page of Home has its own signs.
pub const CORNER: Area = Area {
    x: 1264,
    y: 48,
    width: 512,
    height: letters::HEIGHT,
};
/// Where Home has the sign of the battery, as the page sees it. High enough for the place of that
/// sign on a page with a field at the top too, so nothing of it is left. Home leaves this free on the
/// pages that a screen keeps (`.kept` in `dashboards/home/style.css`).
const BATTERY_SIZE: u16 = 96;
const BATTERY_HEIGHT: u16 = 88;
const FROM_EDGE: u16 = 96;
/// Of an upright page: the server makes that a multiple of 8.
const UPRIGHT: u16 = HEIGHT / 8 * 8;
const SMALL: u16 = 48;
const LARGE: u16 = 72;
const WIFI_OFF: Sign = Sign::new(SMALL, include_bytes!("signs/wifi-off.bin"));
const CLOUD_OFF: Sign = Sign::new(SMALL, include_bytes!("signs/cloud-off.bin"));
const HISTORY: Sign = Sign::new(SMALL, include_bytes!("signs/history.bin"));
/// Drawn like `batteryMark` in `dashboards/home/parts.ts`, but without a number: nobody measured one
/// that is worth saying.
const BATTERY_LOW: Sign = Sign::new(BATTERY_SIZE, include_bytes!("signs/battery-low.bin"));
const BATTERY_EMPTY: Sign = Sign::new(BATTERY_SIZE, include_bytes!("signs/battery-empty.bin"));
const ALERT: Sign = Sign::new(LARGE, include_bytes!("signs/circle-alert.bin"));

/// Between the signs, and between the last one and the edge.
const BETWEEN: u16 = 28;
const AFTER_HISTORY: u16 = 8;
const AT_EDGE: u16 = 16;

/// An area starts and ends at these columns, else the display chip shows it somewhere else.
const COLUMN: u16 = 32;
const FIRST_COLUMN: u16 = WIDTH % COLUMN;
const LEFTMOST: u16 = 80;
const RIGHTMOST: u16 = 1776;
const BOX_HEIGHT: u16 = 160;
/// One that fits in a frame.
const MOST_WIDTH: u16 = 1600;
const BEFORE_WORDS: u16 = 144;
const AFTER_WORDS: u16 = 48;
const TIP_WIDTH: u16 = 96;
const TIP_HEIGHT: u16 = 24;
const BEFORE_FINGER: u16 = 160;
const FROM_BUTTON: u16 = 32;
/// Above a button that begins below this, else below it.
const ROOM_ABOVE: u16 = 420;

/// What stands on the page for as long as there is no connection.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Line {
    Corner {
        /// Missing if nobody knows the time.
        updated: Option<String<16>>,
        has_wifi: bool,
    },
    /// Only white when the battery is fine.
    Battery { level: Level, turn: Turn },
}

/// How far the page hangs clockwise on the glass, in quarters.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Turn(u8);

impl Turn {
    pub const fn new(quarters: u8) -> Self {
        Self(quarters % 4)
    }

    /// Returns where a pixel of the sign of the battery is on the glass.
    fn on_glass(self, x: u16, y: u16) -> [u16; 2] {
        let width = if self.0.is_multiple_of(2) {
            WIDTH
        } else {
            UPRIGHT
        };
        let [x, y] = [width - FROM_EDGE - BATTERY_SIZE + x, FROM_EDGE + y];
        match self.0 {
            0 => [x, y],
            1 => [WIDTH - 1 - y, x],
            2 => [WIDTH - 1 - x, HEIGHT - 1 - y],
            _ => [y, UPRIGHT - 1 - x],
        }
    }

    /// Returns the smallest area around that sign that the display chip can show.
    fn battery(self) -> Area {
        let corners = [
            self.on_glass(0, 0),
            self.on_glass(BATTERY_SIZE - 1, BATTERY_HEIGHT - 1),
        ];
        let [[x0, y0], [x1, y1]] = [0, 1].map(|which: usize| {
            [0, 1].map(|axis: usize| {
                let [a, b] = corners.map(|corner| corner[axis]);
                if which == 0 { a.min(b) } else { a.max(b) }
            })
        });
        let x = column(x0);
        Area {
            x,
            y: y0,
            width: (x1 + 1 - x).next_multiple_of(COLUMN),
            height: y1 + 1 - y0,
        }
    }
}

impl Line {
    pub fn area(&self) -> Area {
        match self {
            Self::Corner { .. } => CORNER,
            Self::Battery { turn, .. } => turn.battery(),
        }
    }

    /// Draws it, black on white.
    pub fn draw(&self, bits: &mut [u8]) {
        let area = self.area();
        fill(area, 0xFF, bits);
        let (updated, has_wifi) = match self {
            Self::Corner { updated, has_wifi } => (updated, has_wifi),
            Self::Battery { level, turn } => {
                let sign = match level {
                    Level::Fine => return,
                    Level::Low => &BATTERY_LOW,
                    Level::Empty => &BATTERY_EMPTY,
                };
                for [x, y] in sign.ink() {
                    let [x, y] = turn.on_glass(x, y);
                    let [x, y] = [x - area.x, y - area.y].map(usize::from);
                    bits[y * usize::from(area.width / 8) + x / 8] &= !(0x80 >> (x % 8));
                }
                return;
            }
        };
        let mut right = area.width - AT_EDGE;
        let mut put = |sign: &Sign, after| {
            right -= SMALL;
            stamp(sign, (right, 0), area.width, false, bits);
            right -= after;
        };
        put(if *has_wifi { &CLOUD_OFF } else { &WIFI_OFF }, BETWEEN);
        if let Some(words) = updated {
            right -= letters::width(words);
            letters::write(words, (right, 0), area.width, false, bits);
            right -= AFTER_HISTORY;
        }
        stamp(&HISTORY, (right - SMALL, 0), area.width, false, bits);
    }
}

/// Two lines in a black box, for a while.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Message {
    lines: [Words; 2],
    /// The box, and the tip that points from there to what was touched.
    pub areas: Vec<Area, 2>,
    points_up: bool,
    pub until: u64,
}

impl Message {
    /// * `button` - what it is about, always partly on the page
    /// * `finger` - the column where it was touched, missing if nothing on the page was
    pub fn new(lines: [&str; 2], button: Area, finger: Option<u16>, until: u64) -> Self {
        let most = MOST_WIDTH - BEFORE_WORDS - AFTER_WORDS;
        let lines = lines.map(|line| letters::cut(line, most));
        let longest = lines.iter().map(|line| letters::width(line)).max();
        let width = (longest.unwrap_or(0) + BEFORE_WORDS + AFTER_WORDS).next_multiple_of(COLUMN);

        let end = button.y.saturating_add(button.height);
        let is_below = button.y < ROOM_ABOVE;
        let y = match is_below {
            true => (end + FROM_BUTTON).min(HEIGHT - BOX_HEIGHT),
            false => button.y - FROM_BUTTON - BOX_HEIGHT,
        };
        let at = finger.unwrap_or(button.x + button.width);
        let x = column(
            at.saturating_sub(BEFORE_FINGER)
                .clamp(LEFTMOST, RIGHTMOST - width),
        );
        let area = Area {
            x,
            y,
            width,
            height: BOX_HEIGHT,
        };
        let middle = at.clamp(x + TIP_WIDTH / 2, x + width - TIP_WIDTH / 2);
        let tip = Area {
            x: column(middle - TIP_WIDTH / 2 + COLUMN / 2),
            y: if is_below {
                y - TIP_HEIGHT
            } else {
                y + BOX_HEIGHT
            },
            width: TIP_WIDTH,
            height: TIP_HEIGHT,
        };
        let has_tip = finger.is_some() && (!is_below || end + FROM_BUTTON == y);
        Self {
            lines,
            areas: [area].into_iter().chain(has_tip.then_some(tip)).collect(),
            points_up: is_below,
            until,
        }
    }

    /// Draws the area with this number, white on black. Next to the tip it is white.
    pub fn draw(&self, which: usize, bits: &mut [u8]) {
        let Some(&area) = self.areas.get(which) else {
            return;
        };
        if which == 1 {
            fill(area, 0xFF, bits);
            let rows = bits.chunks_exact_mut(usize::from(area.width / 8));
            for (y, row) in (0..area.height).zip(rows) {
                let from_point = if self.points_up {
                    y
                } else {
                    area.height - 1 - y
                };
                let middle = area.width / 2;
                (middle - from_point..middle + from_point)
                    .for_each(|x| row[usize::from(x / 8)] &= !(0x80 >> (x % 8)));
            }
            return;
        }
        fill(area, 0, bits);
        let above = (BOX_HEIGHT - LARGE) / 2;
        stamp(&ALERT, (40, above), area.width, true, bits);
        for (line, top) in self.lines.iter().zip([24, 88]) {
            letters::write(line, (BEFORE_WORDS, top), area.width, true, bits);
        }
    }
}

/// Returns the last column before this one where an area can start.
fn column(x: u16) -> u16 {
    (x - FIRST_COLUMN) / COLUMN * COLUMN + FIRST_COLUMN
}

fn fill(area: Area, value: u8, bits: &mut [u8]) {
    bits.iter_mut()
        .take(usize::from(area.width / 8) * usize::from(area.height))
        .for_each(|cell| *cell = value);
}

/// Returns whether a finger at this pixel is on the area.
pub fn is_on(area: Area, x: u16, y: u16) -> bool {
    area.overlaps(Area {
        x,
        y,
        width: 1,
        height: 1,
    })
}

#[cfg(test)]
mod tests {
    use sha2::{Digest, Sha256};

    use super::*;
    use crate::MAX_BITS;

    fn button(x: u16, y: u16, width: u16, height: u16) -> Area {
        Area {
            x,
            y,
            width,
            height,
        }
    }

    fn message(button: Area, finger: u16) -> Message {
        Message::new(
            ["Cooking did not start", "No connection to Aplat"],
            button,
            Some(finger),
            0,
        )
    }

    /// Returns the ink of the sign as the page sees it, counted from its top right corner.
    fn ink(level: Level, quarters: u8) -> std::vec::Vec<(u16, u16)> {
        let turn = Turn::new(quarters);
        let line = Line::Battery { level, turn };
        let area = line.area();
        assert!((WIDTH - area.x - area.width).is_multiple_of(32), "{area:?}");
        assert!(area.x + area.width <= WIDTH && area.y + area.height <= HEIGHT);
        let mut bits = vec![0; usize::from(area.width / 8) * usize::from(area.height)];
        line.draw(&mut bits);
        let has_ink = |&(x, y): &(u16, u16)| {
            let at = usize::from(y) * usize::from(area.width / 8) + usize::from(x / 8);
            bits[at] & 0x80 >> (x % 8) == 0
        };
        let mut ink: std::vec::Vec<_> = (0..area.height)
            .flat_map(|y| (0..area.width).map(move |x| (x, y)))
            .filter(has_ink)
            .map(|(x, y)| (area.x + x, area.y + y))
            .map(|(x, y)| match quarters {
                0 => (WIDTH - 1 - x, y),
                1 => (UPRIGHT - 1 - y, WIDTH - 1 - x),
                2 => (x, HEIGHT - 1 - y),
                _ => (y, x),
            })
            .collect();
        ink.sort_unstable();
        ink
    }

    #[test]
    fn a_low_battery_looks_as_the_server_draws_it() {
        let hashes = [0, 1, 2, 3].map(|quarters| {
            let line = Line::Battery {
                level: Level::Low,
                turn: Turn::new(quarters),
            };
            let area = line.area();
            let mut bits = vec![0; usize::from(area.width / 8) * usize::from(area.height)];
            line.draw(&mut bits);
            u64::from_be_bytes(Sha256::digest(bits)[..8].try_into().unwrap())
        });
        let expected = [
            0xff75_4efa_19d5_052c,
            0xea04_a6dd_a6c0_d6ba,
            0x6a2d_60dc_faa4_af36,
            0x5da9_91d4_1d3f_99be,
        ];
        assert_eq!(hashes, expected, "the same as in server/test/alone.test.ts");
    }

    #[test]
    fn the_battery_stands_where_home_has_it_however_the_page_hangs() {
        for level in [Level::Low, Level::Empty] {
            let upright = ink(level, 0);
            assert!((1..4).all(|quarters| ink(level, quarters) == upright));
            let [right, left] = [upright[0].0, upright[upright.len() - 1].0];
            let rows = upright.iter().map(|&(_, y)| y);
            let [top, bottom] = [rows.clone().min(), rows.max()].map(Option::unwrap);
            assert!((96..=98).contains(&right) && (180..=184).contains(&left));
            assert!((103..=105).contains(&top) && (142..=145).contains(&bottom));
        }
        assert_ne!(ink(Level::Low, 0), ink(Level::Empty, 0));
        assert!(ink(Level::Fine, 0).is_empty());
    }

    #[test]
    fn a_box_is_always_on_the_page_where_the_chip_can_show_it() {
        let long = "W".repeat(MOST_LETTERS);
        for x in (0..WIDTH).step_by(7) {
            for y in (0..HEIGHT).step_by(13) {
                let height = 60.min(HEIGHT - y);
                for line in ["i", "Cooking did not start", &long] {
                    let message = Message::new([line, "x"], button(x, y, 1, height), Some(x), 0);
                    let [area, rest @ ..] = &message.areas[..] else {
                        panic!("no box")
                    };
                    for one in &message.areas {
                        assert!((WIDTH - one.x - one.width).is_multiple_of(32), "{one:?}");
                        assert!(one.x + one.width <= WIDTH && one.y + one.height <= HEIGHT);
                        assert!(usize::from(one.width / 8) * usize::from(one.height) <= MAX_BITS);
                    }
                    assert!(area.x >= LEFTMOST && area.x + area.width <= RIGHTMOST);
                    let is_beside = |one: &Area| !one.overlaps(button(x, y, 1, height));
                    assert!(rest.is_empty() || message.areas.iter().all(is_beside));
                }
            }
        }
    }

    #[test]
    fn the_box_is_above_a_low_button_and_below_a_high_one() {
        let low = message(button(114, 1094, 280, 196), 256);
        let expected = [button(80, 902, 608, 160), button(208, 1062, 96, 24)];
        assert_eq!(low.areas, expected);
        let high = message(button(1264, 48, 512, 48), 1700);
        let expected = [button(1168, 128, 608, 160), button(1648, 104, 96, 24)];
        assert_eq!(high.areas, expected);
        let whole = message(button(0, 0, WIDTH, HEIGHT), 900);
        assert_eq!(whole.areas.len(), 1, "there is no room to point");
    }

    #[test]
    fn a_line_never_covers_the_signs_next_to_it() {
        let width = letters::width("Updated 28 Dec");
        let signs = AT_EDGE + 3 * SMALL + 2 * BETWEEN + AFTER_HISTORY;
        assert!(width + signs <= CORNER.width);
    }
}
