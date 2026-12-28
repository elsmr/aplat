/// Why there is no page from the server.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trouble {
    NoSettings,
    /// Without Wi-Fi, and not sure why.
    NoWifi,
    /// Nobody sends under this name on 2.4 GHz. That the router only uses 5 GHz looks the same.
    NotFound,
    /// It is there, but does not do WPA2.
    Security,
    Password,
    NoAddress,
    NoServer,
    /// A server is there, but does not have our key.
    Stranger,
}

impl Trouble {
    pub const fn is_wifi(self) -> bool {
        matches!(
            self,
            Self::NoWifi | Self::NotFound | Self::Security | Self::Password | Self::NoAddress
        )
    }

    /// Returns what is wrong when the Wi-Fi says this. It knows better, and sooner.
    pub fn unless(self, wifi: Option<Self>) -> Self {
        match self {
            Self::NoSettings => self,
            _ => wifi.unwrap_or(if self.is_wifi() { Self::NoServer } else { self }),
        }
    }

    pub const fn notice(self) -> Notice {
        match self {
            Self::NoSettings => Notice::Setup,
            Self::NoWifi => Notice::Wifi,
            Self::NotFound => Notice::NotFound,
            Self::Security => Notice::Security,
            Self::Password => Notice::Password,
            Self::NoAddress => Notice::NoAddress,
            Self::NoServer => Notice::Server,
            Self::Stranger => Notice::Stranger,
        }
    }
}

/// Picture that the screen has of its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Notice {
    Setup,
    Connecting,
    Wifi,
    NotFound,
    Security,
    Password,
    NoAddress,
    Server,
    Stranger,
}

impl Notice {
    /// What is true, and the next step. The pictures say the same.
    pub const fn words(self) -> [&'static str; 2] {
        match self {
            Self::Setup => ["New here", "Plug me into a computer to set me up"],
            Self::Connecting => ["One moment", "Connecting to home"],
            Self::Wifi => ["No Wi-Fi", "Trying again"],
            Self::NotFound => [
                "I do not hear this Wi-Fi",
                "Is the router on, and is it 2.4 GHz?",
            ],
            Self::Security => [
                "I cannot join this Wi-Fi",
                "Let the router use WPA2, not only WPA3",
            ],
            Self::Password => [
                "Wrong Wi-Fi password",
                "Plug me into a computer, type it again",
            ],
            Self::NoAddress => ["I get no address", "Switch the router off and on again"],
            Self::Server => [
                "No connection to Aplat",
                "Is its computer on and in this network?",
            ],
            Self::Stranger => [
                "Aplat does not know me",
                "Plug me into a computer, add me again",
            ],
        }
    }
}

/// Enough for a page that was kept to come first.
const QUIET_S: u64 = 2;
const HOPEFUL_S: u64 = 15;

/// What is wrong now, and since when.
#[derive(Clone, Copy, Debug, Default)]
pub struct Troubles(Option<(Trouble, u64)>);

impl Troubles {
    /// * `now` - seconds since the start
    pub fn hear(&mut self, trouble: Option<Trouble>, now: u64) {
        self.0 = trouble.map(|trouble| match self.0 {
            Some((before, since)) if before.is_wifi() == trouble.is_wifi() => (trouble, since),
            _ => (trouble, now),
        });
    }

    /// * `has_page` - whether the panel shows a page; what is over that is up to `alone`
    /// * `shown` - what is on the panel now
    ///
    /// Returns what should be on the panel.
    pub fn notice(&self, now: u64, has_page: bool, shown: Option<Notice>) -> Option<Notice> {
        let trouble = self.0.map(|(trouble, since)| (trouble, now - since));
        match trouble {
            Some((Trouble::NoSettings, _)) => Some(Notice::Setup),
            _ if has_page => None,
            None => shown,
            Some((_, seconds)) if seconds < QUIET_S => shown,
            Some((Trouble::NoWifi | Trouble::NoServer, seconds)) if seconds < HOPEFUL_S => {
                Some(Notice::Connecting)
            }
            Some((trouble, _)) => Some(trouble.notice()),
        }
    }
}

/// Finds out why the Wi-Fi does not take us. One failure can be bad luck, also in a good network with
/// the right password, so a reason counts when it comes twice.
#[derive(Clone, Copy, Debug, Default)]
pub struct Tries {
    last: Option<Trouble>,
    sure: Option<Trouble>,
}

impl Tries {
    /// * `why` - as it looks this time, `Trouble::NoWifi` if that says nothing
    pub fn fail(&mut self, why: Trouble) -> Trouble {
        if why != Trouble::NoWifi {
            if self.last == Some(why) {
                self.sure = self.last;
            }
            self.last = Some(why);
        }
        self.sure.unwrap_or(Trouble::NoWifi)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WIFI: [Trouble; 5] = [
        Trouble::NoWifi,
        Trouble::NotFound,
        Trouble::Security,
        Trouble::Password,
        Trouble::NoAddress,
    ];

    fn after(trouble: Trouble, seconds: u64) -> Option<Notice> {
        let mut troubles = Troubles::default();
        troubles.hear(Some(trouble), 100);
        troubles.notice(100 + seconds, false, None)
    }

    #[test]
    fn says_what_is_wrong_after_a_while() {
        assert_eq!(after(Trouble::NoServer, 0), None);
        assert_eq!(after(Trouble::NoServer, 2), Some(Notice::Connecting));
        assert_eq!(after(Trouble::NoServer, 15), Some(Notice::Server));
        assert_eq!(after(Trouble::NoWifi, 14), Some(Notice::Connecting));
        assert_eq!(after(Trouble::NoWifi, 15), Some(Notice::Wifi));
        assert_eq!(after(Trouble::NoSettings, 0), Some(Notice::Setup));
    }

    #[test]
    fn says_at_once_what_it_is_sure_of() {
        assert_eq!(after(Trouble::Password, 2), Some(Notice::Password));
        assert_eq!(after(Trouble::NotFound, 2), Some(Notice::NotFound));
        assert_eq!(after(Trouble::Stranger, 2), Some(Notice::Stranger));
    }

    #[test]
    fn hopes_again_once_the_wifi_is_there() {
        let mut troubles = Troubles::default();
        troubles.hear(Some(Trouble::NoWifi), 0);
        troubles.hear(Some(Trouble::NotFound), 30);
        let shown = troubles.notice(30, false, Some(Notice::Connecting));
        assert_eq!(shown, Some(Notice::NotFound));
        troubles.hear(Some(Trouble::NoServer), 60);
        assert_eq!(troubles.notice(61, false, shown), shown);
        troubles.hear(None, 61);
        assert_eq!(troubles.notice(99, false, shown), shown);
        assert_eq!(troubles.notice(99, true, shown), None);
    }

    #[test]
    fn a_page_takes_the_place_of_a_notice() {
        let mut troubles = Troubles::default();
        troubles.hear(Some(Trouble::NoServer), 0);
        assert_eq!(troubles.notice(99, true, Some(Notice::Server)), None);
    }

    #[test]
    fn the_wifi_comes_before_the_server() {
        for trouble in WIFI {
            assert_eq!(Trouble::Stranger.unless(Some(trouble)), trouble);
            assert_eq!(
                Trouble::NoSettings.unless(Some(trouble)),
                Trouble::NoSettings
            );
            assert_eq!(trouble.unless(None), Trouble::NoServer);
        }
        assert_eq!(Trouble::Stranger.unless(None), Trouble::Stranger);
    }

    #[test]
    fn is_sure_when_it_fails_twice_in_the_same_way() {
        let mut tries = Tries::default();
        let said = [
            (Trouble::Password, Trouble::NoWifi),
            (Trouble::NoWifi, Trouble::NoWifi),
            (Trouble::Password, Trouble::Password),
            (Trouble::NotFound, Trouble::Password),
            (Trouble::NoWifi, Trouble::Password),
            (Trouble::NotFound, Trouble::NotFound),
        ];
        for (why, sure) in said {
            assert_eq!(tries.fail(why), sure);
        }
    }
}
