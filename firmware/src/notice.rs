use it8951::Area;
use protocol::{FromServer, Notice, Picture};

use crate::display::is_aligned;

/// Rows of the widest picture that are packed together.
pub const MAX_PART: usize = TEXT.width as usize / 8 * 16;

/// Where every notice is on the page.
pub const TEXT: Area = Area {
    x: 112,
    y: 585,
    width: 1664,
    height: 266,
};

const _: () = assert!(is_aligned(TEXT));

/// Returns the pixels of a notice, packed from top to bottom.
pub fn parts(notice: Notice) -> impl Iterator<Item = Picture<'static>> {
    let mut packed: &'static [u8] = match notice {
        Notice::Setup => include_bytes!("../notices/setup.areas"),
        Notice::Connecting => include_bytes!("../notices/connecting.areas"),
        Notice::Wifi => include_bytes!("../notices/wifi.areas"),
        Notice::NotFound => include_bytes!("../notices/notfound.areas"),
        Notice::Security => include_bytes!("../notices/security.areas"),
        Notice::Password => include_bytes!("../notices/password.areas"),
        Notice::NoAddress => include_bytes!("../notices/noaddress.areas"),
        Notice::Server => include_bytes!("../notices/server.areas"),
        Notice::Stranger => include_bytes!("../notices/stranger.areas"),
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
