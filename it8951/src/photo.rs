use crate::{Gray, Push, Pushes, plain};

const MOVED: Gray = Gray(5);
const STAYED: Gray = Gray(10);
const DARK: Gray = Gray(6);
const LIGHT: Gray = Gray(9);

/// What an engine leaves behind. A photo goes from dots to grays and back in two passes, one at a
/// time, in the table of the everyday page.
///
/// An engine reads one bit per pixel, so after a pass the display chip only knows one bit. What a
/// pixel was before is in the picture of the pass before, and that picture brings it back.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pass {
    /// Black and white, like all of the page.
    Dots,
    /// Every pixel with a 0 is on its way from black or white, those with a 1 stayed.
    Middle,
    /// What was on its way is dark for a 0 and light for a 1.
    Grays,
}

impl Pass {
    /// Returns the levels that the bits 0 and 1 stand for.
    pub const fn levels(self) -> [Gray; 2] {
        match self {
            Self::Dots => [Gray::BLACK, Gray::WHITE],
            Self::Middle => [MOVED, STAYED],
            Self::Grays => [DARK, LIGHT],
        }
    }
}

/// Waveform rule of the page: black and white as in `plain`, and photos in grays beside them.
///
/// A gray is made with few pushes from the black or white that the pixel has, so nothing flashes.
pub fn plain_and_photo(pushes: Pushes) -> impl Fn(Gray, Gray, usize) -> Push + Copy {
    let few = usize::from(pushes.gray);
    move |old, new, scan| {
        let (push, count) = match (old, new) {
            (Gray::BLACK, MOVED) | (MOVED, Gray::WHITE) => (Push::White, 2 * few),
            (Gray::WHITE, MOVED) | (MOVED, Gray::BLACK) => (Push::Black, 2 * few),
            (MOVED, LIGHT) | (DARK, MOVED) => (Push::White, few),
            (MOVED, DARK) | (LIGHT, MOVED) => (Push::Black, few),
            _ => return plain(pushes)(old, new, scan),
        };
        if scan < count { push } else { Push::Nothing }
    }
}
