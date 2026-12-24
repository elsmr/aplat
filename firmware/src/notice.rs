use it8951::Area;
use protocol::{FromServer, Notice, Picture};

use crate::display::is_aligned;

/// Rows of the widest picture that are packed together.
pub const MAX_PART: usize = TEXT.width as usize / 8 * 16;

const TEXT: Area = Area {
    x: 112,
    y: 585,
    width: 1664,
    height: 266,
};
const SIGN: Area = Area {
    x: 784,
    y: 33,
    width: 320,
    height: 27,
};

const _: () = assert!(is_aligned(TEXT) && is_aligned(SIGN));

/// Returns where a notice is on the page.
pub const fn area(notice: Notice) -> Area {
    match notice {
        Notice::Sign => SIGN,
        _ => TEXT,
    }
}

/// Returns the pixels of a notice, packed from top to bottom.
pub fn parts(notice: Notice) -> impl Iterator<Item = Picture<'static>> {
    let mut packed: &'static [u8] = match notice {
        Notice::Setup => include_bytes!("../notices/setup.areas"),
        Notice::Connecting => include_bytes!("../notices/connecting.areas"),
        Notice::Wifi => include_bytes!("../notices/wifi.areas"),
        Notice::Server => include_bytes!("../notices/server.areas"),
        Notice::Sign => include_bytes!("../notices/sign.areas"),
    };
    core::iter::from_fn(move || {
        let (&size, rest) = packed.split_first_chunk()?;
        let (message, rest) = rest.split_at_checked(u16::from_le_bytes(size).into())?;
        packed = rest;
        match FromServer::parse(message) {
            Ok(FromServer::Area(picture)) => Some(picture),
            _ => None,
        }
    })
}
