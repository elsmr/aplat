/// Why there is no page from the server.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trouble {
    NoSettings,
    NoWifi,
    NoServer,
}

/// Picture that the screen has of its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Notice {
    Setup,
    Connecting,
    Wifi,
    Server,
    /// Small, over a page that is still there.
    Sign,
}

const HOPEFUL_S: u64 = 15;
const UNNOTICED_S: u64 = 60;

/// * `trouble` - what is wrong now, if anything is
/// * `seconds` - how long there has been no connection
/// * `has_page` - whether the panel shows a page from the server
/// * `shown` - what is on the panel now
///
/// Returns what should be on the panel.
pub fn notice(
    trouble: Option<Trouble>,
    seconds: u64,
    has_page: bool,
    shown: Option<Notice>,
) -> Option<Notice> {
    match trouble {
        Some(Trouble::NoSettings) => Some(Notice::Setup),
        None if has_page => None,
        None => shown,
        Some(_) if has_page => (seconds >= UNNOTICED_S).then_some(Notice::Sign),
        Some(_) if seconds < HOPEFUL_S => Some(Notice::Connecting),
        Some(Trouble::NoWifi) => Some(Notice::Wifi),
        Some(Trouble::NoServer) => Some(Notice::Server),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_what_is_wrong_after_a_while() {
        let start = |trouble, seconds| notice(Some(trouble), seconds, false, None);
        assert_eq!(start(Trouble::NoServer, 0), Some(Notice::Connecting));
        assert_eq!(start(Trouble::NoServer, 15), Some(Notice::Server));
        assert_eq!(start(Trouble::NoWifi, 15), Some(Notice::Wifi));
        assert_eq!(start(Trouble::NoSettings, 0), Some(Notice::Setup));
    }

    #[test]
    fn a_short_dropout_goes_unnoticed() {
        let lost = |seconds| notice(Some(Trouble::NoWifi), seconds, true, None);
        assert_eq!(
            [lost(0), lost(59), lost(60)],
            [None, None, Some(Notice::Sign)]
        );
        assert_eq!(notice(None, 0, true, Some(Notice::Sign)), None);
    }

    #[test]
    fn a_notice_stays_until_the_page_is_there() {
        let shown = Some(Notice::Server);
        assert_eq!(notice(None, 0, false, shown), shown);
    }
}
