use crate::{Key, charger::Limit};

/// Longest text that is read from the settings partition.
pub const MAX_SETTINGS: usize = 1024;
const MAX_NAME: usize = 64;
const ERASED: u8 = 0xFF;

/// What a screen has to know before it can connect.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Settings<'a> {
    pub wifi: &'a str,
    pub password: Password<'a>,
    /// Name or address of the server.
    pub host: &'a str,
    pub port: u16,
    pub id: &'a str,
    pub key: Key,
    /// False only with the line `battery=none`.
    pub has_battery: bool,
    /// The lowest one with the line `charge=half`, for a screen that is on USB all day. A version that
    /// does not know this line skips it.
    pub charges_to: Limit,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Password<'a>(pub &'a str);

impl core::fmt::Debug for Password<'_> {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str("Password")
    }
}

impl<'a> Settings<'a> {
    /// * `stored` - lines of `name=value`, up to the first erased byte
    ///
    /// Returns the name of the first setting that is missing or wrong otherwise.
    pub fn parse(stored: &'a [u8]) -> Result<Self, &'static str> {
        let end = stored.iter().position(|&byte| byte == ERASED);
        let text = core::str::from_utf8(&stored[..end.unwrap_or(stored.len())]).unwrap_or("");
        let find = |name, is_valid| find(text, name, is_valid);
        let (wifi, password) = wifi_in(text)?;
        let server = find("server", |_| true)?;
        let (host, port) = server
            .rsplit_once(':')
            .and_then(|(host, port)| Some((host, port.parse().ok()?)))
            .filter(|(host, _)| (1..=MAX_NAME).contains(&host.len()))
            .ok_or("server")?;
        let id = find("id", |value| (1..=MAX_NAME).contains(&value.len()))?;
        let key = find("key", |_| true).and_then(|hex| Key::from_hex(hex).ok_or("key"))?;
        let has_battery = match text.lines().find_map(|line| line.strip_prefix("battery=")) {
            None => true,
            Some("none") => false,
            Some(_) => return Err("battery"),
        };
        let charges_to = match text.lines().find_map(|line| line.strip_prefix("charge=")) {
            None => Limit::USUAL,
            Some("half") => Limit::HALF,
            Some(_) => return Err("charge"),
        };
        Ok(Self {
            wifi,
            password,
            host,
            port,
            id,
            key,
            has_battery,
            charges_to,
        })
    }
}

/// Returns the name and the password of the network, also when the rest is missing.
pub(crate) fn wifi_in(text: &str) -> Result<(&str, Password<'_>), &'static str> {
    let wifi = find(text, "wifi", |value| (1..=32).contains(&value.len()))?;
    let password = find(text, "password", |value| (8..=63).contains(&value.len()))?;
    Ok((wifi, Password(password)))
}

fn find<'a>(
    text: &'a str,
    name: &'static str,
    is_valid: fn(&str) -> bool,
) -> Result<&'a str, &'static str> {
    text.lines()
        .filter_map(|line| line.split_once('='))
        .find_map(|(found, value)| (found == name).then_some(value))
        .filter(|value| is_valid(value))
        .ok_or(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = "wifi=My home\npassword=a=b#c d!\nserver=ink.local:8080\nid=kitchen\n\
        key=0000000000000000000000000000000000000000000000000000000000000001\n";

    #[test]
    fn reads_up_to_the_first_erased_byte() {
        let stored = [TEXT.as_bytes(), &[0xFF; 8], b"id=other\n"].concat();
        let settings = Settings::parse(&stored).unwrap();
        assert_eq!((settings.wifi, settings.id), ("My home", "kitchen"));
        assert_eq!(settings.password, Password("a=b#c d!"));
        assert_eq!((settings.host, settings.port), ("ink.local", 8080));
    }

    #[test]
    fn accepts_windows_line_ends() {
        let text = TEXT.replace('\n', "\r\n");
        assert_eq!(
            Settings::parse(text.as_bytes()),
            Settings::parse(TEXT.as_bytes())
        );
    }

    #[test]
    fn names_what_is_wrong() {
        let without = |line: &str| Settings::parse(TEXT.replace(line, "").as_bytes()).unwrap_err();
        assert_eq!(Settings::parse(&[0xFF; 64]), Err("wifi"));
        assert_eq!(Settings::parse(&[0x00, 0xC3]), Err("wifi"));
        assert_eq!(without("password=a=b#c d!"), "password");
        assert_eq!(without(":8080"), "server");
        assert_eq!(without("id=kitchen"), "id");
        assert_eq!(without("0001"), "key");
    }

    #[test]
    fn has_a_battery_unless_it_says_none() {
        let with = |line: &str| {
            Settings::parse([TEXT, line].concat().as_bytes()).map(|settings| settings.has_battery)
        };
        assert_eq!(with(""), Ok(true));
        assert_eq!(with("battery=none\n"), Ok(false));
        assert_eq!(with("battery=no"), Err("battery"));
    }

    #[test]
    fn charges_as_the_chip_does_unless_it_says_half() {
        let with = |line: &str| {
            Settings::parse([TEXT, line].concat().as_bytes()).map(|settings| settings.charges_to)
        };
        assert_eq!(with(""), Ok(Limit::USUAL));
        assert_eq!(with("charge=half\n"), Ok(Limit::HALF));
        assert_eq!(with("charge=4.2\n"), Err("charge"));
    }

    #[test]
    fn hides_secrets_from_the_log() {
        let shown = format!("{:?}", Settings::parse(TEXT.as_bytes()));
        assert!(!shown.contains("a=b") && !shown.contains("01"));
    }
}
