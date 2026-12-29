//! What a computer and a screen say to each other over the cable, while someone sets the screen up.
//! It is the cable of the log, with 460,800 bits a second.
//!
//! One line each, and the computer waits for the answer before the next one: the chip only holds 128
//! bytes that nobody fetched yet. Any line can get damaged on the way, so each has a checksum:
//! `>` from the computer or `<` from the screen, the CRC-32 of the words as in zlib in 8 small hex
//! digits, a space, the words, and a line end. The screen writes its lines in its log, so other text
//! may be around them. Without an answer in time the computer says the same line again; that never
//! hurts. Right after `networks` or `try` it may already say `hello`: the screen does one thing after
//! the other, so when `ready` comes first, the answer got lost.
//!
//! | The computer says | The screen answers | Within |
//! |---|---|---|
//! | `hello` | `ready 1 set`, or `ready 1 new` when a setting is missing or wrong. 1 is the version of all this. It also says it by itself after a start | 1 s |
//! | `networks` | `network -52 yes My home` for each, the strongest first: how strong in dBm, `yes` or `no` for whether it can join it, its name. Then `networks 7`, how many that were | 15 s |
//! | `set wifi=My home` | `noted wifi`. The names are those of the settings: `wifi`, `password`, `server`, `id`, `key`, `battery`, `charge`. Without a value a setting is taken away | 1 s |
//! | `try` | `tried joined 192.168.0.20`, or `tried` and why not. It uses `wifi` and `password` as they were set, or else as they are kept. It writes nothing | 60 s |
//! | `keep` | `kept` when all is right and written, else `wrong server` with the first setting that is missing or wrong, or `failed`. What was not set stays. It counts from the next start | 2 s |
//!
//! To anything it answers `again` when the checksum is wrong, and `unknown` when it does not know the
//! words.
//!
//! Why not: `password` is wrong, `not-found`, `security` when the network does not do WPA2, as with only
//! WPA3, `no-address` from the router, or `failed` when it cannot tell. By itself the screen says the
//! same about the Wi-Fi in its settings whenever that changes: `wifi joined 192.168.0.20`,
//! `wifi password`.
//!
//! For example `>d9b9b42b networks`. No answer has a password or a key in it.

use core::{
    fmt::{self, Display, Write},
    net::Ipv4Addr,
};

use heapless::{String, Vec};

use crate::{MAX_SETTINGS, Settings, Trouble, settings::wifi_in};

const VERSION: u8 = 1;
/// Fits in the 128 bytes of the chip.
const MOST_LINE: usize = 120;
const NAMES: [&str; 7] = [
    "wifi", "password", "server", "id", "key", "battery", "charge",
];

/// Without `Debug`, because a value can be a password.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Command<'a> {
    Hello,
    Networks,
    Set { name: &'static str, value: &'a str },
    Try,
    Keep,
}

impl<'a> Command<'a> {
    fn parse(line: &'a [u8]) -> Result<Self, Answer<'static>> {
        let words = line
            .split_at_checked(8)
            .and_then(|(sum, rest)| {
                let sum = u32::from_str_radix(str::from_utf8(sum).ok()?, 16).ok()?;
                let words = str::from_utf8(rest).ok()?.strip_prefix(' ')?;
                (sum == checksum(words)).then_some(words)
            })
            .ok_or(Answer::Again)?;
        match words {
            "hello" => Ok(Self::Hello),
            "networks" => Ok(Self::Networks),
            "try" => Ok(Self::Try),
            "keep" => Ok(Self::Keep),
            _ => words
                .strip_prefix("set ")
                .and_then(|setting| setting.split_once('='))
                .filter(|(_, value)| !value.contains(char::is_control))
                .and_then(|(name, value)| {
                    let &name = NAMES.iter().find(|&&known| known == name)?;
                    Some(Self::Set { name, value })
                })
                .ok_or(Answer::Unknown),
        }
    }
}

/// Puts the bytes from the cable together to lines.
#[derive(Default)]
pub struct Lines {
    bytes: Vec<u8, MOST_LINE>,
    is_over: bool,
    is_too_long: bool,
}

impl Lines {
    /// Returns what is said once the line is complete, or what to answer when that is no command.
    /// Anything that does not begin like one is not for us.
    pub fn hear(&mut self, byte: u8) -> Option<Result<Command<'_>, Answer<'static>>> {
        if core::mem::take(&mut self.is_over) {
            self.bytes.clear();
            self.is_too_long = false;
        }
        if byte != b'\n' {
            self.is_too_long |= self.bytes.push(byte).is_err();
            return None;
        }
        self.is_over = true;
        let start = self.bytes.iter().position(|&byte| byte == b'>')?;
        if self.is_too_long {
            return Some(Err(Answer::Again));
        }
        let line = &self.bytes[start + 1..];
        Some(Command::parse(line.strip_suffix(b"\r").unwrap_or(line)))
    }
}

/// Where a screen is with a Wi-Fi.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Joined {
    At(Ipv4Addr),
    Not(Trouble),
}

impl Display for Joined {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::At(address) => write!(f, "joined {address}"),
            Self::Not(Trouble::Password) => f.write_str("password"),
            Self::Not(Trouble::NotFound) => f.write_str("not-found"),
            Self::Not(Trouble::Security) => f.write_str("security"),
            Self::Not(Trouble::NoAddress) => f.write_str("no-address"),
            Self::Not(_) => f.write_str("failed"),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Answer<'a> {
    Ready {
        has_settings: bool,
    },
    Network {
        dbm: i8,
        can_join: bool,
        name: &'a str,
    },
    Networks(usize),
    Noted(&'static str),
    Tried(Joined),
    /// About the network in the settings.
    Wifi(Joined),
    Kept,
    Wrong(&'static str),
    Failed,
    Again,
    Unknown,
}

impl Display for Answer<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mut words = String::<MOST_LINE>::new();
        match self {
            Self::Ready { has_settings } => {
                let state = if *has_settings { "set" } else { "new" };
                write!(words, "ready {VERSION} {state}")
            }
            Self::Network {
                dbm,
                can_join,
                name,
            } => {
                let can_join = if *can_join { "yes" } else { "no" };
                write!(words, "network {dbm} {can_join} {name}")
            }
            Self::Networks(count) => write!(words, "networks {count}"),
            Self::Noted(name) => write!(words, "noted {name}"),
            Self::Tried(joined) => write!(words, "tried {joined}"),
            Self::Wifi(joined) => write!(words, "wifi {joined}"),
            Self::Kept => words.write_str("kept"),
            Self::Wrong(name) => write!(words, "wrong {name}"),
            Self::Failed => words.write_str("failed"),
            Self::Again => words.write_str("again"),
            Self::Unknown => words.write_str("unknown"),
        }?;
        write!(f, "<{:08x} {words}", checksum(&words))
    }
}

/// CRC-32 as in zlib.
fn checksum(words: &str) -> u32 {
    !words.bytes().fold(u32::MAX, |sum, byte| {
        (0..8).fold(sum ^ u32::from(byte), |sum, _| {
            (sum >> 1) ^ (0xEDB8_8320 & 0_u32.wrapping_sub(sum & 1))
        })
    })
}

/// Settings that were said and not written yet.
#[derive(Default)]
pub struct Draft(String<MAX_SETTINGS>);

impl Draft {
    /// Returns nothing if there is no room for it.
    pub fn set(&mut self, name: &str, value: &str) -> Option<()> {
        let mut lines = without(&self.0, |other| other == name)?;
        writeln!(lines, "{name}={value}").ok()?;
        self.0 = lines;
        Some(())
    }

    /// Returns the name and the password to try, or which of them is missing or wrong.
    ///
    /// * `kept` - what the settings partition has now
    pub fn wifi(&self, kept: &[u8]) -> Result<Wifi, &'static str> {
        let all = self.over(kept).ok_or("wifi")?;
        let (name, password) = wifi_in(&all)?;
        Ok(Wifi {
            name: name.try_into().map_err(|_| "wifi")?,
            password: password.0.try_into().map_err(|_| "password")?,
        })
    }

    /// Returns what to write, or the first setting that is missing or wrong.
    pub fn settings(&self, kept: &[u8]) -> Result<String<MAX_SETTINGS>, &'static str> {
        let all = self.over(kept).ok_or("size")?;
        Settings::parse(all.as_bytes())?;
        Ok(all)
    }

    /// Lines that a newer version wrote stay too.
    fn over(&self, kept: &[u8]) -> Option<String<MAX_SETTINGS>> {
        let end = kept.iter().position(|&byte| byte == 0xFF);
        let kept = str::from_utf8(&kept[..end.unwrap_or(kept.len())]).unwrap_or("");
        let is_said = |name: &str| self.0.lines().any(|line| name_of(line) == name);
        let mut all = without(kept, is_said)?;
        self.0
            .lines()
            .filter(|line| name_of(line).len() + 1 < line.len())
            .try_for_each(|line| writeln!(all, "{line}"))
            .ok()?;
        Some(all)
    }
}

/// A network to try. Without `Debug`, because of the password.
#[derive(Clone, PartialEq, Eq)]
pub struct Wifi {
    pub name: String<32>,
    pub password: String<63>,
}

fn name_of(line: &str) -> &str {
    line.split_once('=').map_or(line, |(name, _)| name)
}

fn without(lines: &str, is_out: impl Fn(&str) -> bool) -> Option<String<MAX_SETTINGS>> {
    let mut left = String::new();
    lines
        .lines()
        .filter(|line| !is_out(name_of(line)))
        .try_for_each(|line| writeln!(left, "{line}"))
        .ok()?;
    Some(left)
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEPT: &str = "wifi=Old\npassword=old password\nserver=192.168.0.5:4180\nid=kitchen\n\
        key=0000000000000000000000000000000000000000000000000000000000000001\nbattery=none\nnew=1\n";

    fn kept() -> std::vec::Vec<u8> {
        [KEPT.as_bytes(), &[0xFF; 9]].concat()
    }

    fn line(words: &str) -> String<200> {
        let mut line = String::new();
        writeln!(line, ">{:08x} {words}", checksum(words)).unwrap();
        line
    }

    /// Returns the answer when it is no command.
    fn hear(lines: &mut Lines, bytes: &[u8]) -> std::vec::Vec<Option<Answer<'static>>> {
        bytes
            .iter()
            .filter_map(|&byte| lines.hear(byte).map(Result::err))
            .collect()
    }

    /// Expected value: `node -p "zlib.crc32('networks').toString(16)"`.
    #[test]
    fn sums_like_zlib() {
        assert_eq!(checksum("123456789"), 0xCBF4_3926);
        assert_eq!(line("networks"), ">d9b9b42b networks\n");
    }

    #[test]
    fn understands_each_command() {
        let is = |words: &str, right: Command<'_>| {
            let mut lines = Lines::default();
            let line = line(words);
            let (last, before) = line.as_bytes().split_last().unwrap();
            assert!(before.iter().all(|&byte| lines.hear(byte).is_none()));
            assert!(lines.hear(*last) == Some(Ok(right)), "{words}");
        };
        is("hello", Command::Hello);
        is("networks", Command::Networks);
        is("try", Command::Try);
        is("keep", Command::Keep);
        let (name, value) = ("wifi", "Café >=1 ");
        is("set wifi=Café >=1 ", Command::Set { name, value });
        let (name, value) = ("battery", "");
        is("set battery=", Command::Set { name, value });
    }

    #[test]
    fn the_longest_setting_fits_in_the_chip() {
        let longest = [
            ("wifi", 32),
            ("password", 63),
            ("server", 70),
            ("id", 64),
            ("key", 64),
        ];
        for (name, most) in longest {
            let mut words = String::<200>::new();
            write!(words, "set {name}={:x<most$}", "").unwrap();
            assert_eq!(hear(&mut Lines::default(), line(&words).as_bytes()), [None]);
        }
    }

    #[test]
    fn asks_again_for_what_got_damaged_and_goes_on_after_it() {
        let mut lines = Lines::default();
        let good = line("set password=secret words");
        let lost = good.replace("cr", "r");
        assert_eq!(hear(&mut lines, lost.as_bytes()), [Some(Answer::Again)]);
        assert_eq!(hear(&mut lines, b">\n>zz\n"), [Some(Answer::Again); 2]);
        assert_eq!(
            hear(&mut lines, &[&[b'>'; 500], &b"\n"[..]].concat()),
            [Some(Answer::Again)]
        );
        assert_eq!(hear(&mut lines, &[0xFF; 500]), []);
        assert_eq!(hear(&mut lines, b"\nls -l\r\n\n"), []);
        assert_eq!(hear(&mut lines, good.as_bytes()), [None]);
        assert_eq!(
            hear(&mut lines, good.replace('\n', "\r\n").as_bytes()),
            [None]
        );
    }

    #[test]
    fn refuses_words_that_it_does_not_know() {
        for words in ["", "erase", "set name=x", "set wifi", "set wifi=a\tb"] {
            assert_eq!(
                hear(&mut Lines::default(), line(words).as_bytes()),
                [Some(Answer::Unknown)],
                "{words}"
            );
        }
    }

    #[test]
    fn answers_in_words() {
        let words = |answer: Answer| {
            let mut said = String::<200>::new();
            write!(said, "{answer}").unwrap();
            let (sum, words) = said.strip_prefix('<').unwrap().split_once(' ').unwrap();
            assert_eq!(sum.len(), 8);
            assert_eq!(u32::from_str_radix(sum, 16), Ok(checksum(words)));
            words.parse::<String<200>>().unwrap()
        };
        let name = "x".repeat(32);
        let network = Answer::Network {
            dbm: -100,
            can_join: false,
            name: &name,
        };
        assert_eq!(words(network), format!("network -100 no {name}").as_str());
        assert_eq!(words(Answer::Ready { has_settings: true }), "ready 1 set");
        let here = Joined::At(Ipv4Addr::new(192, 168, 0, 20));
        assert_eq!(words(Answer::Tried(here)), "tried joined 192.168.0.20");
        let not = Joined::Not(Trouble::Password);
        assert_eq!(words(Answer::Wifi(not)), "wifi password");
        let not = Joined::Not(Trouble::NoWifi);
        assert_eq!(words(Answer::Tried(not)), "tried failed");
        assert_eq!(words(Answer::Wrong("server")), "wrong server");
    }

    #[test]
    fn keeps_what_was_not_said() {
        let mut draft = Draft::default();
        draft.set("wifi", "Wrong").unwrap();
        draft.set("wifi", "New").unwrap();
        draft.set("password", "ends with =").unwrap();
        draft.set("battery", "").unwrap();
        let all = draft.settings(&kept()).unwrap();
        let settings = Settings::parse(all.as_bytes()).unwrap();
        assert_eq!((settings.wifi, settings.id), ("New", "kitchen"));
        assert_eq!(settings.password.0, "ends with =");
        assert!(settings.has_battery && all.contains("new=1\n"));
        assert_eq!(all.matches("wifi=").count(), 1);
    }

    #[test]
    fn writes_nothing_that_a_screen_could_not_start_with() {
        let mut draft = Draft::default();
        assert_eq!(draft.settings(&[0xFF; 64]), Err("wifi"));
        draft.set("wifi", "New").unwrap();
        draft.set("password", "short").unwrap();
        assert_eq!(draft.settings(&kept()), Err("password"));
        assert!(draft.wifi(&kept()) == Err("password"));
        draft.set("password", "long enough").unwrap();
        assert_eq!(draft.settings(&[0xFF; 64]), Err("server"));
        let wifi = draft.wifi(&[0xFF; 64]).ok().unwrap();
        assert!(wifi.name == "New" && wifi.password == "long enough");
    }
}
