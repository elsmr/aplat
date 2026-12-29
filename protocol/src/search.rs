//! Where a screen looks for its server, and when. The firmware only does what this says.
//!
//! What was found is only kept in memory. The settings are next to the password of the Wi-Fi and the
//! key, and who loses power while they are written needs the cable. A search costs less than a minute
//! after a start.

use core::{cmp::max, net::Ipv4Addr};

use heapless::Vec;

use crate::{Trouble, pause_after};

/// Each needs a socket, and all of them together have to fit in the memory next to the page.
pub const AT_ONCE: usize = 6;
/// Longer than a server needs to start again.
const PATIENCE_S: u64 = 15;
/// All of a usual network at home.
const A_ROUND: usize = 254;
/// Of a larger network only what is nearest.
const MOST: usize = 4 * A_ROUND;
/// So a server that only started again does not wait for the end of a round.
const KNOWN_EVERY: usize = 8;
/// Who answers but has no key takes seconds, so in one round only so many get the chance.
const MOST_STRANGERS: usize = 4;

/// Where a screen is itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Network {
    pub own: Ipv4Addr,
    pub prefix: u8,
}

impl Network {
    /// Returns the first and the last place for a device. Outside of a home there are none, because
    /// nobody there asked for our knocking.
    fn ends(self) -> Option<(u32, u32)> {
        let others = u32::MAX.checked_shr(self.prefix.into()).unwrap_or(0);
        let first = self.own.to_bits() & !others;
        (self.own.is_private() && others > 1).then_some((first + 1, first + others - 1))
    }

    fn has(self, address: Ipv4Addr) -> bool {
        self.ends()
            .is_some_and(|(first, last)| (first..=last).contains(&address.to_bits()))
    }

    /// Returns all others, the nearest first: a router often gives a number close to the one before.
    fn around(self, center: Ipv4Addr) -> impl Iterator<Item = Ipv4Addr> + Clone {
        let center = center.to_bits();
        self.ends().into_iter().flat_map(move |(first, last)| {
            (1..=last - first)
                .flat_map(move |away| [center.checked_add(away), center.checked_sub(away)])
                .flatten()
                .filter(move |place| (first..=last).contains(place))
                .map(Ipv4Addr::from_bits)
                .filter(move |&place| place != self.own)
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Next {
    /// Connect to this address, or to the one in the settings, and let it prove that it has the key.
    Meet(Option<Ipv4Addr>),
    /// Find out which of these take a connection, and tell `answered`.
    Knock(Vec<Ipv4Addr, AT_ONCE>),
    /// So many seconds.
    Wait(u64),
}

#[derive(Debug, Default)]
struct Round {
    knocks: usize,
    looked_at: usize,
    /// They answered, and did not have to prove themselves yet.
    open: Vec<Ipv4Addr, AT_ONCE>,
    strangers: Vec<Ipv4Addr, { MOST_STRANGERS + AT_ONCE }>,
}

#[derive(Debug, Default)]
pub struct Search {
    /// Missing if the settings have a name instead of a number.
    written: Option<Ipv4Addr>,
    /// The last one that proved the key, if it is not the one in the settings.
    found: Option<Ipv4Addr>,
    asked: Option<Ipv4Addr>,
    failures: u32,
    /// A server without our key was there, since the last round.
    is_refused: bool,
    away_since: Option<u64>,
    must_wait: bool,
    round: Option<Round>,
    rounds: u32,
    rests_until: u64,
    /// Where the next round goes on.
    place: usize,
}

impl Search {
    /// * `host` - from the settings
    pub fn new(host: &str) -> Self {
        Self {
            written: host.parse().ok(),
            ..Self::default()
        }
    }

    /// * `now` - seconds since the start
    /// * `network` - missing without Wi-Fi
    pub fn next(&mut self, now: u64, network: Option<Network>, has_cable: bool) -> Next {
        if let Some(round) = &mut self.round {
            if !round.open.is_empty() {
                let next = round.open.remove(0);
                return self.meet(Some(next));
            }
            if let Some(addresses) = network.and_then(|network| self.addresses(network)) {
                return Next::Knock(addresses);
            }
            self.round = None;
            self.rounds += 1;
            self.rests_until = now + rest(self.rounds, has_cable);
            self.must_wait = false;
        }
        let is_due = self
            .away_since
            .is_some_and(|since| now >= max(since + PATIENCE_S, self.rests_until));
        if is_due && network.is_some_and(|network| network.ends().is_some()) {
            self.round = Some(Round::default());
            self.is_refused = false;
            return self.next(now, network, has_cable);
        }
        if self.must_wait {
            self.must_wait = false;
            return Next::Wait(pause_after(self.failures.saturating_sub(1)));
        }
        self.meet(self.found.filter(|_| !self.failures.is_multiple_of(2)))
    }

    /// * `open` - those of the last knock that take a connection
    pub fn answered(&mut self, open: Vec<Ipv4Addr, AT_ONCE>) {
        if let Some(round) = &mut self.round {
            round.open = open;
        }
    }

    /// The one that we met last has the key.
    pub fn proved(&mut self) {
        *self = Self {
            written: self.written,
            found: self.asked.filter(|_| self.asked != self.written),
            asked: self.asked,
            ..Self::default()
        };
    }

    /// There is no connection, or no more. Returns what to say about it: a server that refused us is
    /// worth more than an address where nobody is.
    pub fn lost(&mut self, trouble: Trouble, now: u64) -> Trouble {
        if trouble.is_wifi() {
            *self = Self {
                written: self.written,
                found: self.found,
                failures: self.failures + 1,
                must_wait: true,
                ..Self::default()
            };
            return trouble;
        }
        self.is_refused |= trouble == Trouble::Stranger;
        self.away_since.get_or_insert(now);
        match (&mut self.round, self.asked) {
            (Some(round), Some(stranger)) => round.strangers.push(stranger).unwrap_or(()),
            _ => {
                self.failures += 1;
                self.must_wait = true;
            }
        }
        match self.is_refused {
            true => Trouble::Stranger,
            false => trouble,
        }
    }

    fn meet(&mut self, address: Option<Ipv4Addr>) -> Next {
        self.asked = address;
        Next::Meet(address)
    }

    /// Returns nothing at the end of a round.
    fn addresses(&mut self, network: Network) -> Option<Vec<Ipv4Addr, AT_ONCE>> {
        let round = self.round.as_mut()?;
        let known = [self.found, self.written].map(|one| one.filter(|&one| network.has(one)));
        let center = known[0].or(known[1]).unwrap_or(network.own);
        let others = network
            .around(center)
            .filter(|&one| !known.contains(&Some(one)))
            .take(MOST);
        let count = others.clone().count();
        let left = count.min(A_ROUND).saturating_sub(round.looked_at);
        if left == 0 || round.strangers.len() >= MOST_STRANGERS {
            return None;
        }
        let mut addresses: Vec<_, AT_ONCE> = known
            .into_iter()
            .flatten()
            .filter(|one| {
                round.knocks.is_multiple_of(KNOWN_EVERY) && !round.strangers.contains(one)
            })
            .collect();
        let more = left.min(AT_ONCE - addresses.len());
        addresses.extend(others.cycle().skip(self.place).take(more));
        self.place = (self.place + more) % count;
        round.looked_at += more;
        round.knocks += 1;
        Some(addresses)
    }
}

/// How many seconds to search nothing after so many rounds. At first often, because a server that
/// starts together with the router takes some minutes. On a battery hardly, because each round keeps
/// the radio awake for half a minute.
fn rest(rounds: u32, has_cable: bool) -> u64 {
    match (has_cable, rounds) {
        (true, 0..=10) => 60,
        (true, _) => 5 * 60,
        (false, 0..=3) => 10 * 60,
        (false, _) => 60 * 60,
    }
}

/// Returns the question to everybody in the network which device has an address (RFC 826).
pub fn who_has(target: Ipv4Addr, own: Ipv4Addr, device: [u8; 6]) -> [u8; 42] {
    let mut frame = [0; 42];
    let parts: [&[u8]; 7] = [
        &[0xFF; 6],
        &device,
        &[0x08, 0x06, 0, 1, 0x08, 0, 6, 4, 0, 1],
        &device,
        &own.octets(),
        &[0; 6],
        &target.octets(),
    ];
    for (to, &from) in frame.iter_mut().zip(parts.into_iter().flatten()) {
        *to = from;
    }
    frame
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOME: Network = Network {
        own: Ipv4Addr::new(192, 168, 0, 20),
        prefix: 24,
    };
    const OLD: Ipv4Addr = at(5);
    const KNOCK_S: u64 = 1;
    const DEAF_S: u64 = 8;

    const fn at(last: u8) -> Ipv4Addr {
        Ipv4Addr::new(192, 168, 0, last)
    }

    #[derive(Default)]
    struct Told {
        now: u64,
        met: Vec<(u64, Option<Ipv4Addr>), 256>,
        knocked: std::vec::Vec<(u64, Ipv4Addr)>,
    }

    /// Lets time pass until the server proved itself, or `until`. Nobody else than the server and the
    /// strangers takes a connection.
    fn live(
        search: &mut Search,
        network: Network,
        has_cable: bool,
        server: Option<Ipv4Addr>,
        strangers: &[Ipv4Addr],
        until: u64,
    ) -> Told {
        let mut told = Told::default();
        while told.now < until {
            match search.next(told.now, Some(network), has_cable) {
                Next::Wait(seconds) => told.now += seconds,
                Next::Knock(addresses) => {
                    told.knocked
                        .extend(addresses.iter().map(|&one| (told.now, one)));
                    told.now += KNOCK_S;
                    let is_open = |one: &Ipv4Addr| server == Some(*one) || strangers.contains(one);
                    search.answered(addresses.into_iter().filter(is_open).collect());
                }
                Next::Meet(address) => {
                    told.met.push((told.now, address)).unwrap_or(());
                    if server.is_some() && address.or(Some(OLD)) == server {
                        search.proved();
                        return told;
                    }
                    told.now += DEAF_S;
                    search.lost(Trouble::NoServer, told.now);
                }
            }
        }
        told
    }

    fn lost() -> Search {
        let mut search = Search::new("192.168.0.5");
        search.next(0, Some(HOME), true);
        search.proved();
        search.lost(Trouble::NoServer, 0);
        search
    }

    fn hosts(told: &Told) -> std::collections::BTreeSet<Ipv4Addr> {
        told.knocked.iter().map(|&(_, one)| one).collect()
    }

    #[test]
    fn finds_every_other_address_before_the_two_minutes_are_over() {
        const NOTICED_AFTER_S: u64 = 45;
        for has_cable in [true, false] {
            for last in (1..=254).filter(|&last| ![5, 20].contains(&last)) {
                let mut search = lost();
                let told = live(&mut search, HOME, has_cable, Some(at(last)), &[], 999);
                assert!(NOTICED_AFTER_S + told.now < 120, "{last}: {}", told.now);
                assert_eq!(search.found, Some(at(last)));
            }
        }
    }

    #[test]
    fn asks_the_known_address_first_and_searches_only_after_a_while() {
        let told = live(&mut lost(), HOME, true, None, &[], 60);
        assert_eq!(told.met[..2], [(1, None), (11, None)]);
        assert!(told.knocked.iter().all(|&(now, _)| now >= PATIENCE_S));
        assert_eq!(
            told.knocked[..3]
                .iter()
                .map(|&(_, one)| one)
                .collect::<std::vec::Vec<_>>(),
            [OLD, at(6), at(4)]
        );
    }

    #[test]
    fn a_server_that_starts_again_is_back_during_a_round() {
        let mut search = lost();
        let told = live(&mut search, HOME, true, None, &[], 25);
        assert!(!told.knocked.is_empty());
        let told = live(&mut search, HOME, true, Some(OLD), &[], 99);
        assert!(told.now <= KNOWN_EVERY as u64 * KNOCK_S);
        assert_eq!(search.found, None);
    }

    #[test]
    fn a_round_is_everybody_once_and_then_it_rests() {
        let told = live(&mut lost(), HOME, true, None, &[], 100);
        assert_eq!(hosts(&told).len(), 253);
        assert!(!hosts(&told).contains(&HOME.own));
        let others = told.knocked.iter().filter(|&&(_, one)| one != OLD);
        assert_eq!(others.count(), 252);
    }

    #[test]
    fn searches_less_with_a_battery_and_after_a_while() {
        let knocks = |has_cable, until| {
            live(&mut lost(), HOME, has_cable, None, &[], until)
                .knocked
                .len()
                / 253
        };
        const DAY: u64 = 24 * 3600;
        assert_eq!((knocks(true, 3600), knocks(false, 3600)), (18, 4));
        assert_eq!((knocks(true, DAY), knocks(false, DAY)), (260, 27));
    }

    #[test]
    fn who_cannot_prove_it_is_left_and_gets_no_place() {
        let mut search = lost();
        let stranger = at(6);
        let told = live(&mut search, HOME, true, Some(at(9)), &[stranger, OLD], 999);
        assert!(told.met.contains(&(20, Some(OLD))));
        assert_eq!(
            told.met
                .iter()
                .filter(|&&(_, one)| one == Some(stranger))
                .count(),
            1
        );
        assert_eq!(search.found, Some(at(9)));
    }

    #[test]
    fn strangers_everywhere_do_not_hide_the_server_for_ever() {
        let mut search = lost();
        let strangers: std::vec::Vec<_> = (1..=60).map(at).collect();
        live(&mut search, HOME, true, Some(at(77)), &strangers, 3600);
        assert_eq!(search.found, Some(at(77)));
    }

    #[test]
    fn a_found_address_comes_before_the_one_in_the_settings_which_stays() {
        let mut search = lost();
        live(&mut search, HOME, true, Some(at(77)), &[], 999);
        search.lost(Trouble::NoServer, 0);
        let told = live(&mut search, HOME, true, None, &[], 19);
        assert_eq!(told.met[..2], [(1, Some(at(77))), (11, None)]);
        live(&mut search, HOME, true, Some(OLD), &[], 999);
        assert_eq!((search.found, search.written), (None, Some(OLD)));
    }

    #[test]
    fn says_that_a_server_does_not_know_us_until_the_next_round_finds_none() {
        let mut search = lost();
        assert_eq!(search.lost(Trouble::Stranger, 1), Trouble::Stranger);
        assert_eq!(search.lost(Trouble::NoServer, 2), Trouble::Stranger);
        live(&mut search, HOME, true, None, &[], 60);
        assert_eq!(search.lost(Trouble::NoServer, 60), Trouble::NoServer);
        search.lost(Trouble::Stranger, 61);
        search.proved();
        assert_eq!(search.lost(Trouble::NoServer, 62), Trouble::NoServer);
    }

    #[test]
    fn begins_again_when_the_wifi_was_away() {
        let mut search = lost();
        live(&mut search, HOME, true, None, &[], 3600);
        search.lost(Trouble::NoWifi, 3600);
        assert_eq!((search.rounds, search.away_since), (0, None));
        assert!(matches!(search.next(3600, None, true), Next::Wait(_)));
        assert_eq!(search.next(3610, None, true), Next::Meet(None));
    }

    #[test]
    fn stays_in_a_network_at_home() {
        let count = |own, prefix| {
            let network = Network { own, prefix };
            hosts(&live(&mut lost(), network, true, None, &[], 3600)).len()
        };
        assert_eq!(count(Ipv4Addr::new(192, 168, 1, 2), 30), 1);
        assert_eq!(count(Ipv4Addr::new(192, 168, 1, 2), 31), 0);
        assert_eq!(count(Ipv4Addr::new(192, 168, 1, 2), 32), 0);
        assert_eq!(count(Ipv4Addr::new(192, 168, 1, 2), 24), 253);
        assert_eq!(count(Ipv4Addr::new(10, 1, 2, 3), 8), MOST);
        assert_eq!(count(Ipv4Addr::new(8, 8, 8, 9), 24), 0);
        assert_eq!(count(Ipv4Addr::new(192, 168, 1, 2), 16), MOST + 1);
    }

    #[test]
    fn a_name_in_the_settings_is_no_reason_not_to_search() {
        let mut search = Search::new("aplat.home");
        live(&mut search, HOME, true, Some(at(77)), &[], 999);
        assert_eq!(search.found, Some(at(77)));
    }

    #[test]
    fn asks_like_any_device() {
        let frame = who_has(at(77), at(20), [2, 0, 0, 0, 0, 1]);
        let hex: String = frame.iter().map(|byte| format!("{byte:02x}")).collect();
        assert_eq!(
            hex,
            "ffffffffffff020000000001080600010800060400010200000000 01c0a80014000000000000c0a8004d"
                .replace(' ', "")
        );
    }
}
