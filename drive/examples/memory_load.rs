use drive::{Pixels, Scans};

const WIDTH: usize = 1872;
const HEIGHT: usize = 1404;
const COLUMNS: usize = WIDTH / 16;
const TILE_ROWS: usize = 16;
const FRAMES: usize = 40;
const PLANES_READ: f64 = 5.0;
const PLANES_WRITTEN: f64 = 4.0;

type Scene = fn(x: usize, y: usize, frame: usize) -> bool;

struct Chip {
    read_mb_per_s: f64,
    write_mb_per_s: f64,
}

const S3_AND_P4: [Chip; 2] = [
    Chip {
        read_mb_per_s: 84.0,
        write_mb_per_s: 49.0,
    },
    Chip {
        read_mb_per_s: 181.0,
        write_mb_per_s: 180.0,
    },
];

const SCENES: [(&str, Scene); 7] = [
    ("growing bar", |x, y, f| {
        !(x < 200 + 8 * f && inside(x, y, 200, 600, WIDTH, 40))
    }),
    ("card 584x376 slides", |x, y, f| {
        let left = 100 + 12 * f;
        !inside(x, y, left, 400, 584, 376)
            || inside(x, y, left + 4, 404, 576, 368) && !text(x - left, y - 400)
    }),
    ("page wipe", |_, y, f| y >= 24 * f),
    ("dithered video 854x480", |x, y, f| {
        !inside(x, y, 500, 300, 854, 480) || video(x, y, f)
    }),
    ("text scroll 600x800", |x, y, f| {
        !inside(x, y, 600, 300, 600, 800) || !text(x, y + 6 * f)
    }),
    ("text scroll full screen", |x, y, f| !text(x, y + 6 * f)),
    ("dithered video full", video),
];

fn inside(x: usize, y: usize, left: usize, top: usize, width: usize, height: usize) -> bool {
    (left..left + width).contains(&x) && (top..top + height).contains(&y)
}

fn text(x: usize, y: usize) -> bool {
    let (line, row, letter, column) = (y / 40, y % 40, x / 14, x % 14);
    let glyph = (line * 7919 + letter * 104_729).wrapping_mul(2_654_435_761) >> 8;
    row < 26 && column < 12 && glyph >> (column / 3 + row / 5 * 4) & 1 == 1
}

fn video(x: usize, y: usize, frame: usize) -> bool {
    const BAYER: [[f64; 4]; 4] = [
        [0., 8., 2., 10.],
        [12., 4., 14., 6.],
        [3., 11., 1., 9.],
        [15., 7., 13., 5.],
    ];
    let wave = |v: usize, length: f64| (v as f64 / length).sin() / 4.0;
    0.5 + wave(x + 7 * frame, 90.0) + wave(y + 5 * frame + x / 3, 70.0)
        > (BAYER[y % 4][x % 4] + 0.5) / 16.0
}

fn draw(scene: Scene, frame: usize) -> Vec<u16> {
    (0..HEIGHT * COLUMNS)
        .map(|i| {
            let (y, left) = (i / COLUMNS, i % COLUMNS * 16);
            (0..16).fold(0, |word, bit| {
                word | u16::from(scene(left + bit, y, frame)) << bit
            })
        })
        .collect()
}

/// Returns how many 16-pixel words were processed.
fn scan(
    pixels: &mut [Pixels<u16>],
    image: &[u16],
    scans: Scans,
    rows: impl Fn(usize) -> bool,
) -> usize {
    pixels
        .chunks_mut(COLUMNS * TILE_ROWS)
        .zip(image.chunks(COLUMNS * TILE_ROWS))
        .map(|(pixels, image)| {
            (0..COLUMNS)
                .map(|column| {
                    let words = || (column..image.len()).step_by(COLUMNS);
                    if words().all(|i| pixels[i].is_settled(image[i])) {
                        return 0;
                    }
                    words()
                        .enumerate()
                        .filter(|(row, _)| rows(*row))
                        .map(|(_, i)| pixels[i] = pixels[i].scan(image[i], scans).0)
                        .count()
                })
                .sum::<usize>()
        })
        .sum()
}

/// Returns the average share of the screen processed per scan.
fn share_processed(scene: Scene, interlaced: bool) -> f64 {
    let scans = Scans::new(if interlaced { 4 } else { 7 }).expect("between 1 and 7");
    let mut pixels: Vec<_> = draw(scene, 0).into_iter().map(Pixels::at_rest).collect();
    let words: usize = (1..=FRAMES)
        .map(|frame| {
            scan(&mut pixels, &draw(scene, frame), scans, |row| {
                !interlaced || (row + frame) % 2 == 0
            })
        })
        .sum();
    words as f64 / (FRAMES * pixels.len()) as f64
}

fn load(chip: &Chip, share: f64) -> f64 {
    let plane_mb_per_s = share * (WIDTH * HEIGHT / 8 * 60) as f64 / 1e6;
    plane_mb_per_s * (PLANES_READ / chip.read_mb_per_s + PLANES_WRITTEN / chip.write_mb_per_s)
}

fn main() {
    println!(
        "{:26}{:>8}{:>8}{:>16}{:>16}",
        "60 images/s", "S3", "P4", "S3 interlaced", "P4 interlaced"
    );
    for (name, scene) in SCENES {
        let shares = [false, true].map(|interlaced| share_processed(scene, interlaced));
        let loads = shares.map(|share| S3_AND_P4.each_ref().map(|chip| 100.0 * load(chip, share)));
        let [[s3, p4], [s3_interlaced, p4_interlaced]] = loads;
        println!("{name:26}{s3:>7.0}%{p4:>7.0}%{s3_interlaced:>15.0}%{p4_interlaced:>15.0}%");
    }
}
