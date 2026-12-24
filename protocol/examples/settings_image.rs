//! Turns settings on stdin into the contents of the settings partition on stdout.

use std::io::{Read, Write, stdin, stdout};

use protocol::{MAX_SETTINGS, Settings};

const PARTITION_BYTES: usize = 0x4000;
const ERASED: u8 = 0xFF;

fn main() -> Result<(), String> {
    let mut text = Vec::new();
    stdin()
        .read_to_end(&mut text)
        .map_err(|error| error.to_string())?;
    if text.len() > MAX_SETTINGS {
        return Err(format!("the text is longer than {MAX_SETTINGS} bytes"));
    }
    Settings::parse(&text).map_err(|name| format!("setting {name} is missing or wrong"))?;
    text.resize(PARTITION_BYTES, ERASED);
    stdout().write_all(&text).map_err(|error| error.to_string())
}
