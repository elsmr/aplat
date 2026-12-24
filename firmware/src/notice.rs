use embedded_graphics::{
    geometry::{OriginDimensions, Point},
    image::GetPixel,
    mono_font::{MonoFont, ascii::FONT_10X20},
    pixelcolor::BinaryColor,
};
use it8951::Area;

use crate::{canvas::Canvas, page::Frame};

const FONT: MonoFont = FONT_10X20;
const SCALE: u16 = 3;
const LETTER_WIDTH: u16 = FONT.character_size.width as u16 * SCALE;
const TEXT: Area = Area {
    x: 192,
    y: 660,
    width: 1488,
    height: FONT.character_size.height as u16 * SCALE,
};
const SIGN: Area = Area {
    x: 1792,
    y: 16,
    width: 64,
    height: 64,
};

/// Fills a frame with one line of text in the middle of the page.
///
/// * `text` - at most 49 letters of ASCII
pub fn write(frame: &mut Frame, text: &str) {
    let mut canvas = blank(frame, TEXT);
    let glyphs = FONT.image.size().width as u16 / FONT.character_size.width as u16;
    let from = TEXT.width.saturating_sub(text.len() as u16 * LETTER_WIDTH) / 2;
    text.chars()
        .zip((from..TEXT.width - LETTER_WIDTH).step_by(LETTER_WIDTH.into()))
        .for_each(|(letter, x)| {
            let index = FONT.glyph_mapping.index(letter) as u16;
            let (column, row) = (index % glyphs, index / glyphs);
            let letter = Area {
                x,
                y: 0,
                width: LETTER_WIDTH,
                height: TEXT.height,
            };
            canvas.draw(letter, |x, y| {
                let x = column * FONT.character_size.width as u16 + x / SCALE;
                let y = row * FONT.character_size.height as u16 + y / SCALE;
                FONT.image.pixel(Point::new(x.into(), y.into())) == Some(BinaryColor::On)
            });
        });
}

/// Fills a frame with a small exclamation mark for the corner of the page.
pub fn write_sign(frame: &mut Frame) {
    let mut canvas = blank(frame, SIGN);
    let part = |x, y, width, height| Area {
        x,
        y,
        width,
        height,
    };
    canvas.fill(part(8, 8, 48, 48), 24, true);
    canvas.fill(part(29, 17, 6, 18), 3, false);
    canvas.fill(part(29, 40, 6, 6), 3, false);
}

fn blank(frame: &mut Frame, area: Area) -> Canvas<'_> {
    frame.area = area;
    frame.is_clean = false;
    frame.ticket = None;
    let mut canvas = Canvas::new(&mut frame.bits, area.width);
    canvas.clear();
    canvas
}
