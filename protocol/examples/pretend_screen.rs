//! A screen on a cable that is not there, for the tests of `installer/`: it takes the commands and
//! answers with the same code as the firmware, in a home that is made up.
//!
//! `cargo run --example pretend_screen <file with the settings> [milliseconds for each look or try]`

use std::{
    env, fs,
    io::{Read, Write, stdin, stdout},
    net::Ipv4Addr,
    thread::sleep,
    time::Duration,
};

use protocol::{
    Settings, Trouble,
    cable::{Answer, Command, Draft, Joined, Lines},
};

struct Network {
    name: &'static str,
    dbm: i8,
    /// Missing if the screen cannot join it.
    password: Option<&'static str>,
}

const HOME: [Network; 4] = [
    Network {
        name: "Kastanje",
        dbm: -48,
        password: Some("under the tree"),
    },
    Network {
        name: "Café <De Linde>",
        dbm: -67,
        password: Some("two espressi"),
    },
    Network {
        name: "Buren",
        dbm: -71,
        password: None,
    },
    Network {
        name: "Full house",
        dbm: -80,
        password: Some(NO_ADDRESS),
    },
];
const NO_ADDRESS: &str = "no room left";
const SERVER: (&str, u16) = ("192.168.1.10", 4180);
const KNOWN_ID: &str = "kitchen";

fn main() {
    let arguments: Vec<_> = env::args().skip(1).collect();
    let file = arguments.first().expect("a file for the settings");
    let patience = arguments.get(1).and_then(|text| text.parse().ok());
    let patience = Duration::from_millis(patience.unwrap_or(0));
    let kept = fs::read(file).unwrap_or_default();
    let settings = Settings::parse(&kept);
    let ready = Answer::Ready {
        has_settings: settings.is_ok(),
    };

    log("BOOT screen, version pretend 2026-12-29 01:00");
    say(ready);
    if let Ok(settings) = settings {
        sleep(patience);
        connect(&settings);
    }
    let (mut lines, mut draft) = (Lines::default(), Draft::default());
    for byte in stdin().lock().bytes().map_while(Result::ok) {
        let answer = match lines.hear(byte) {
            None => continue,
            Some(Err(answer)) => answer,
            Some(Ok(Command::Hello)) => ready,
            Some(Ok(Command::Set { name, value })) => match draft.set(name, value) {
                Some(()) => Answer::Noted(name),
                None => Answer::Failed,
            },
            Some(Ok(Command::Networks)) => {
                sleep(patience);
                for &Network {
                    name,
                    dbm,
                    password,
                } in &HOME
                {
                    let can_join = password.is_some();
                    say(Answer::Network {
                        dbm,
                        can_join,
                        name,
                    });
                }
                Answer::Networks(HOME.len())
            }
            Some(Ok(Command::Try)) => match draft.wifi(&kept) {
                Ok(wifi) => {
                    sleep(patience);
                    Answer::Tried(join(&wifi.name, &wifi.password))
                }
                Err(name) => Answer::Wrong(name),
            },
            Some(Ok(Command::Keep)) => match draft.settings(&kept) {
                Ok(settings) => match fs::write(file, settings.as_bytes()) {
                    Ok(()) => Answer::Kept,
                    Err(_) => Answer::Failed,
                },
                Err(name) => Answer::Wrong(name),
            },
        };
        say(answer);
    }
}

fn join(name: &str, password: &str) -> Joined {
    let network = HOME.iter().find(|network| network.name == name);
    match network.map(|network| network.password) {
        None => Joined::Not(Trouble::NotFound),
        Some(None) => Joined::Not(Trouble::Security),
        Some(Some(right)) if right != password => Joined::Not(Trouble::Password),
        Some(Some(NO_ADDRESS)) => Joined::Not(Trouble::NoAddress),
        Some(Some(_)) => Joined::At(Ipv4Addr::new(192, 168, 1, 20)),
    }
}

/// What the firmware logs after a start with settings.
fn connect(settings: &Settings<'_>) {
    let joined = join(settings.wifi, settings.password.0);
    say(Answer::Wifi(joined));
    let end = match joined {
        Joined::Not(_) => "no connection: NoWifi",
        Joined::At(_) if (settings.host, settings.port) != SERVER => {
            log("no connection: NoServer");
            log("no connection: NoServer");
            log("knocks at [192.168.1.11, 192.168.1.9]");
            "no connection: NoServer"
        }
        Joined::At(_) if settings.id != KNOWN_ID => {
            log("no connection: Refused");
            "no connection: Refused"
        }
        Joined::At(_) => "connected",
    };
    log(end);
}

fn say(answer: Answer<'_>) {
    log(&answer.to_string());
}

fn log(line: &str) {
    println!("INFO - {line}");
    stdout().flush().expect("nobody listens");
}
