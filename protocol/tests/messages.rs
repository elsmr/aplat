//! The messages of `messages.txt`, which the server tests too, in `server/test/protocol.test.ts`.

use std::collections::{BTreeMap, BTreeSet};

use it8951::Area;
use protocol::{
    Air, Battery, Contact, FromServer, Hand, Key, Listen, Look, MAX_BITS, Power, Sound, ToServer,
    Verdict,
    alone::{Base, Glass, Turn, Zone},
    charger::{Kept, Limit, Outcome},
};

const SERVER: [u8; 32] = [2; 32];
const SCREEN: [u8; 32] = [3; 32];
const NAME: [u8; 8] = [1, 2, 3, 4, 5, 6, 7, 8];
const AREA: Area = Area {
    x: 16,
    y: 3,
    width: 32,
    height: 1,
};
const ZONE: Zone = Zone {
    minutes: 60,
    changes_at: 1_806_195_600,
    minutes_after: 120,
};
const NOW: u32 = 1_798_379_126;

fn key() -> Key {
    Key::from_hex(&"01".repeat(32)).unwrap()
}

fn examples() -> BTreeMap<&'static str, Vec<u8>> {
    let is_example = |line: &&str| !line.is_empty() && !line.starts_with('#');
    let read = |line: &'static str| {
        let (name, hex) = line.split_once(' ').unwrap();
        let digits: Vec<char> = hex.chars().filter(|&one| one != ' ').collect();
        let byte = |two: &[char]| u8::from_str_radix(&String::from_iter(two), 16).unwrap();
        (name, digits.chunks(2).map(byte).collect())
    };
    include_str!("messages.txt")
        .lines()
        .filter(is_example)
        .map(read)
        .collect()
}

fn written() -> BTreeMap<&'static str, Vec<u8>> {
    let finger = |id, x| Contact {
        id,
        x,
        y: 1286,
        size: 40,
    };
    let glass = Glass {
        can_store: true,
        base: Base::Page(NAME),
        drawn: [AREA].into_iter().collect(),
    };
    let bytes = |message: ToServer| message.to_bytes().unwrap().to_vec();
    [
        (
            "hello",
            bytes(ToServer::Hello {
                session: 7,
                id: "hall",
                firmware: "0.1",
                nonce: SCREEN,
                proof: key().screen_proof(&SERVER, &SCREEN),
            }),
        ),
        ("done", bytes(ToServer::Done { number: 258 })),
        (
            "touch",
            bytes(ToServer::Touch(Hand::new([finger(3, 258), finger(1, 772)]))),
        ),
        ("button", bytes(ToServer::Button(2))),
        (
            "status",
            bytes(ToServer::Status {
                uptime_s: 1,
                free_heap: 2,
                lowest_free_heap: 3,
                wifi_dbm: -60,
            }),
        ),
        (
            "read",
            [&bytes(ToServer::Read(AREA))[..], &[9, 8, 7, 6]].concat(),
        ),
        (
            "battery",
            bytes(ToServer::Battery(Battery {
                power: Power::Charging,
                millivolts: 4012,
            })),
        ),
        ("wants", bytes(ToServer::Wants(4096))),
        ("update", bytes(ToServer::Update(Verdict::NotWritten))),
        ("glass", bytes(ToServer::Glass(&glass))),
        (
            "wants-page",
            bytes(ToServer::WantsPage { at: 4048, count: 9 }),
        ),
        (
            "clock",
            bytes(ToServer::Clock {
                now: 1,
                ms: 500,
                set_s: Some(3600),
                centi_celsius: Some(-150),
            }),
        ),
        (
            "air",
            bytes(ToServer::Air(Air {
                centi_celsius: -150,
                centi_percent: 4550,
            })),
        ),
        ("wifi", bytes(ToServer::Wifi("Home"))),
        ("microphone", bytes(ToServer::HasMicrophone)),
        (
            "charger",
            bytes(ToServer::Charger(Kept {
                limit: Limit::HALF,
                outcome: Outcome::Written,
                found: [1, 2, 3, 4, 5, 6],
                now: [7, 8, 9, 10, 11, 12],
            })),
        ),
    ]
    .into()
}

/// What a message of the server means, or nothing if this is not an example from the server.
fn is_understood(name: &str, message: &[u8]) -> Option<bool> {
    let parsed = FromServer::parse(message);
    let is = |expected| parsed == Ok(expected);
    let has = |area, waits, pixels: &[u8]| match parsed {
        Ok(FromServer::Area(picture) | FromServer::Grays(picture)) => {
            (picture.number, picture.area, picture.waits) == (9, area, waits)
                && picture.unpack(&mut [0; MAX_BITS]) == Ok(pixels)
        }
        _ => false,
    };
    Some(match name {
        "challenge" => is(FromServer::Challenge(SERVER)),
        "welcome" => matches!(
            parsed,
            Ok(FromServer::Welcome { session: 7, proof }) if key().is_server(&SERVER, &SCREEN, &proof)
        ),
        "area" => message[0] == 4 && has(AREA, true, &[1, 2, 3, 4]),
        "packed-area" => {
            let area = Area {
                height: 128,
                ..AREA
            };
            message[0] == 4 && has(area, false, &[255; 512])
        }
        "grays" => message[0] == 25 && has(AREA, true, &NAME),
        "show" => is(FromServer::Show {
            number: 9,
            area: AREA,
            look: Look::Flash,
        }),
        "read-back" => is(FromServer::ReadBack(AREA)),
        "offer" => is(FromServer::Offer(&[5; 136])),
        "part" => is(FromServer::Part {
            at: 4096,
            data: &[7, 8],
        }),
        "keep" => is(FromServer::Keep {
            place: 2,
            name: NAME,
            size: 258,
        }),
        "page-part" => is(FromServer::PagePart {
            at: 4096,
            data: &[7, 8],
        }),
        "time" => is(FromServer::Time {
            now: NOW,
            ms: 250,
            zone: ZONE,
        }),
        "old-time" => is(FromServer::Time {
            now: NOW,
            ms: 0,
            zone: ZONE,
        }),
        "runs" => is(FromServer::Runs(NAME)),
        "click" => is(FromServer::Click(3)),
        "sound" => is(FromServer::Sound(Sound::Timer)),
        "hangs" => is(FromServer::Hangs(Turn::new(3))),
        "ticks" => {
            matches!(parsed, Ok(FromServer::Ticks(ticks)) if (ticks.parts().count(), ticks.lasts_us()) == (4, 17_480))
        }
        "listen" => matches!(
            parsed,
            Ok(FromServer::Listen(Listen {
                listening: 5,
                turn: 6,
                ..
            }))
        ),
        "enough" => is(FromServer::Enough(5)),
        _ => return None,
    })
}

#[test]
fn the_screen_writes_and_reads_the_examples_that_the_server_reads_and_writes() {
    let examples = examples();
    let written = written();
    for (name, bytes) in &written {
        assert_eq!(examples.get(name), Some(bytes), "{name}");
    }
    let from_server: BTreeSet<_> = examples
        .iter()
        .filter(|(name, _)| !written.contains_key(*name))
        .collect();
    for (name, message) in &from_server {
        assert_eq!(is_understood(name, message), Some(true), "{name}");
    }
    assert_eq!((written.len(), from_server.len()), (16, 20));
}
