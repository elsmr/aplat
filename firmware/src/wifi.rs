use core::{
    cmp::Reverse,
    future::pending,
    mem::replace,
    sync::atomic::{AtomicI8, Ordering},
};
use heap::vec::Vec;

use embassy_executor::Spawner;
use embassy_futures::select::{Either, select, select3};
use embassy_net::{Runner, Stack, StackResources};
use embassy_sync::{
    blocking_mutex::{Mutex, raw::CriticalSectionRawMutex},
    signal::Signal,
};
use embassy_time::{Duration, Timer, with_timeout};
use esp_hal::{peripherals::WIFI, rng::Rng};
use esp_radio::wifi::{
    AuthenticationMethod, AuthenticationMethodConfig, Config, ConnectionError, ControllerConfig,
    DisconnectReason, Interface, PowerSaveMode, Ssid, WifiController,
    scan::{AccessPointInfo, ScanConfig, ScanTypeConfig},
    sta::StationConfig,
};
use log::{info, warn};
use protocol::{
    AT_ONCE, Network, Settings, Tries, Trouble,
    cable::{Answer, Joined, Wifi},
};
use static_cell::StaticCell;

use crate::{cable::say, knock::Asking};

/// The address, the name lookup and as many as a search needs. The connection to the server is not
/// there during a search.
const SOCKETS: usize = 2 + AT_ONCE;
const RETRY_AFTER: Duration = Duration::from_secs(2);
const MEASURE_EVERY: Duration = Duration::from_secs(10);
const JOIN_WITHIN: Duration = Duration::from_secs(12);
const LEAVE_WITHIN: Duration = Duration::from_secs(2);
const ADDRESS_WITHIN: Duration = Duration::from_secs(12);
const SCAN_WITHIN: Duration = Duration::from_secs(10);
/// On each channel, at least and at most. Many routers answer later than the usual 20 ms.
const LISTEN: ScanTypeConfig = ScanTypeConfig::Active {
    min: esp_hal::time::Duration::from_millis(30),
    max: esp_hal::time::Duration::from_millis(120),
};
/// The chip of the cable holds little until the computer takes it.
const BETWEEN_LINES: Duration = Duration::from_millis(5);
const MOST_TRIES: usize = 4;
/// The computer waits a minute.
const TRY_WITHIN: Duration = Duration::from_secs(50);

static STRENGTH_DBM: AtomicI8 = AtomicI8::new(0);
static TROUBLE: Mutex<CriticalSectionRawMutex, Option<Trouble>> = Mutex::new(Some(Trouble::NoWifi));
static WISH: Signal<CriticalSectionRawMutex, Wish> = Signal::new();
static FULFILLED: Signal<CriticalSectionRawMutex, ()> = Signal::new();

/// What a computer on the cable wants to know. The answer goes there too.
pub enum Wish {
    Networks,
    /// It writes nothing, and then goes back to the network in the settings.
    Try(Wifi),
}

/// Returns how strong the Wi-Fi was a moment ago, or 0 if there was none.
pub fn strength_dbm() -> i8 {
    STRENGTH_DBM.load(Ordering::Relaxed)
}

/// Returns nothing without Wi-Fi.
pub fn network(stack: Stack<'_>) -> Option<Network> {
    let place = stack.config_v4()?.address;
    Some(Network {
        own: place.address(),
        prefix: place.prefix_len(),
    })
}

/// Returns why there is no Wi-Fi, or nothing if there is.
pub fn trouble() -> Option<Trouble> {
    TROUBLE.lock(|trouble| *trouble)
}

/// Asks the radio for something. Returns when that is answered.
pub async fn fulfil(wish: Wish) {
    FULFILLED.reset();
    WISH.signal(wish);
    FULFILLED.wait().await
}

/// Switches the radio on. With settings it joins that Wi-Fi and stays in it from now on.
pub fn start(spawner: Spawner, wifi: WIFI<'static>, settings: Option<&Settings>) -> Stack<'static> {
    let home = settings.map(|settings| Wifi {
        name: settings.wifi.try_into().expect("name too long"),
        password: settings.password.0.try_into().expect("password too long"),
    });
    let mut controller = WifiController::new(
        wifi,
        ControllerConfig::default().with_initial_config(station(home.as_ref())),
    )
    .expect("no Wi-Fi");
    controller
        .set_power_saving(PowerSaveMode::None)
        .expect("no Wi-Fi");

    static RESOURCES: StaticCell<StackResources<SOCKETS>> = StaticCell::new();
    let rng = Rng::new();
    let (stack, runner) = embassy_net::new(
        Asking(Interface::station()),
        embassy_net::Config::dhcpv4(Default::default()),
        RESOURCES.init(StackResources::new()),
        u64::from(rng.random()) << 32 | u64::from(rng.random()),
    );
    spawner.spawn(use_radio(controller, stack, home).expect("started once"));
    spawner.spawn(run(runner).expect("started once"));
    stack
}

fn station(wifi: Option<&Wifi>) -> Config {
    let nowhere = StationConfig::default();
    Config::Station(match wifi {
        None => nowhere,
        Some(Wifi { name, password }) => nowhere
            .with_ssid(name.as_str().try_into().expect("name too long"))
            .with_authentication(AuthenticationMethodConfig::Wpa2Personal(
                password.as_str().try_into().expect("password too long"),
            )),
    })
}

#[embassy_executor::task]
async fn use_radio(
    mut controller: WifiController<'static>,
    stack: Stack<'static>,
    home: Option<Wifi>,
) {
    loop {
        let stay = async {
            match &home {
                Some(home) => stay_connected(&mut controller, stack, &home.name).await,
                None => pending().await,
            }
        };
        let wish = match select(stay, WISH.wait()).await {
            Either::First(never) => never,
            Either::Second(wish) => wish,
        };
        leave(&mut controller, stack).await;
        match wish {
            Wish::Networks => say_networks(&mut controller).await,
            Wish::Try(wifi) => {
                let joined = match controller.set_config(&station(Some(&wifi))) {
                    Ok(()) => {
                        let join = try_to_join(&mut controller, stack, &wifi.name);
                        with_timeout(TRY_WITHIN, join).await.ok()
                    }
                    Err(_) => None,
                };
                say(Answer::Tried(
                    joined.unwrap_or(Joined::Not(Trouble::NoWifi)),
                ));
                leave(&mut controller, stack).await;
                if let Err(error) = controller.set_config(&station(home.as_ref())) {
                    warn!("Wi-Fi not as before: {error:?}");
                }
            }
        }
        FULFILLED.signal(());
    }
}

async fn stay_connected(
    controller: &mut WifiController<'static>,
    stack: Stack<'static>,
    name: &str,
) -> ! {
    let mut tries = Tries::default();
    loop {
        match join(controller, name).await {
            Ok(()) => {
                info!("Wi-Fi joined");
                tries = Tries::default();
                stay_joined(controller, stack).await;
                STRENGTH_DBM.store(0, Ordering::Relaxed);
                warn!("Wi-Fi lost");
                tell(Joined::Not(Trouble::NoWifi));
            }
            Err(why) => {
                warn!("Wi-Fi not joined");
                tell(Joined::Not(tries.fail(why)));
            }
        }
        Timer::after(RETRY_AFTER).await;
    }
}

/// Returns as soon as it is sure.
async fn try_to_join(
    controller: &mut WifiController<'static>,
    stack: Stack<'static>,
    name: &str,
) -> Joined {
    let mut tries = Tries::default();
    for _ in 0..MOST_TRIES {
        match join(controller, name).await {
            Ok(()) => {
                let address = with_timeout(ADDRESS_WITHIN, stack.wait_config_up()).await;
                return match (address, network(stack)) {
                    (Ok(()), Some(network)) => Joined::At(network.own),
                    _ => Joined::Not(Trouble::NoAddress),
                };
            }
            Err(why) => match tries.fail(why) {
                Trouble::NoWifi => {}
                sure => return Joined::Not(sure),
            },
        }
    }
    Joined::Not(Trouble::NoWifi)
}

/// Returns what looks like the reason if that fails.
async fn join(controller: &mut WifiController<'static>, name: &str) -> Result<(), Trouble> {
    let reason = match with_timeout(JOIN_WITHIN, controller.connect_async()).await {
        Ok(Ok(_)) => return Ok(()),
        Ok(Err(ConnectionError::Failed(info))) => info.reason,
        _ => {
            let _ = with_timeout(LEAVE_WITHIN, controller.disconnect_async()).await;
            return Err(Trouble::NoWifi);
        }
    };
    info!("the Wi-Fi says {reason:?}");
    if let DisconnectReason::FourWayHandshakeTimeout
    | DisconnectReason::HandshakeTimeout
    | DisconnectReason::MicFailure = reason
    {
        return Err(Trouble::Password);
    }
    // What the reasons for the others mean depends on the router, so it looks for itself.
    let heard = scan(controller, name.try_into().ok()).await;
    Err(match heard.as_deref() {
        Some([]) => Trouble::NotFound,
        Some(all) if !all.iter().any(does_wpa2) => Trouble::Security,
        _ => Trouble::NoWifi,
    })
}

/// Returns nothing if that fails.
///
/// * `name` - to hear only this one, also when it is hidden
async fn scan(
    controller: &mut WifiController<'static>,
    name: Option<Ssid>,
) -> Option<Vec<AccessPointInfo>> {
    let config = ScanConfig::default().with_scan_type(LISTEN);
    let config = match name {
        Some(name) => config.with_ssid(name),
        None => config,
    };
    with_timeout(SCAN_WITHIN, controller.scan_async(&config))
        .await
        .ok()?
        .ok()
}

/// For a wish, which needs the radio for itself.
async fn leave(controller: &mut WifiController<'static>, stack: Stack<'static>) {
    let _ = with_timeout(LEAVE_WITHIN, controller.disconnect_async()).await;
    let _ = with_timeout(LEAVE_WITHIN, stack.wait_config_down()).await;
    STRENGTH_DBM.store(0, Ordering::Relaxed);
    TROUBLE.lock(|trouble| *trouble = Some(Trouble::NoWifi));
}

async fn say_networks(controller: &mut WifiController<'static>) {
    let Some(mut found) = scan(controller, None).await else {
        return say(Answer::Failed);
    };
    found.sort_unstable_by_key(|network| Reverse(network.signal_strength));
    let mut count = 0;
    for (i, network) in found.iter().enumerate() {
        let Some(name) = readable(&network.ssid) else {
            continue;
        };
        // One name can come from several access points. The strongest is said already.
        if found[..i].iter().any(|other| other.ssid == network.ssid) {
            continue;
        }
        let can_join = found
            .iter()
            .any(|other| other.ssid == network.ssid && does_wpa2(other));
        say(Answer::Network {
            dbm: network.signal_strength,
            can_join,
            name,
        });
        count += 1;
        Timer::after(BETWEEN_LINES).await;
    }
    say(Answer::Networks(count));
}

/// Returns a name that the settings can have.
fn readable(ssid: &Ssid) -> Option<&str> {
    str::from_utf8(ssid.as_bytes())
        .ok()
        .filter(|name| !name.is_empty() && !name.contains(char::is_control))
}

fn does_wpa2(network: &AccessPointInfo) -> bool {
    matches!(
        network.auth_method,
        Some(
            AuthenticationMethod::Wpa2Personal
                | AuthenticationMethod::WpaWpa2Personal
                | AuthenticationMethod::Wpa2Wpa3Personal
        )
    )
}

/// Tells the display, and the computer if there is one.
fn tell(joined: Joined) {
    let trouble = match joined {
        Joined::At(_) => None,
        Joined::Not(trouble) => Some(trouble),
    };
    if TROUBLE.lock(|last| replace(last, trouble)) != trouble {
        say(Answer::Wifi(joined));
    }
}

async fn stay_joined(controller: &WifiController<'static>, stack: Stack<'static>) {
    let measure = async {
        while controller.is_connected() {
            let dbm = controller.rssi().ok().and_then(|dbm| dbm.try_into().ok());
            STRENGTH_DBM.store(dbm.unwrap_or(0), Ordering::Relaxed);
            Timer::after(MEASURE_EVERY).await;
        }
    };
    let get_address = async {
        if with_timeout(ADDRESS_WITHIN, stack.wait_config_up())
            .await
            .is_err()
        {
            tell(Joined::Not(Trouble::NoAddress));
            stack.wait_config_up().await;
        }
        if let Some(network) = network(stack) {
            tell(Joined::At(network.own));
        }
        pending::<()>().await
    };
    select3(controller.wait_for_disconnect_async(), measure, get_address).await;
}

#[embassy_executor::task]
async fn run(mut runner: Runner<'static, Asking<Interface>>) {
    runner.run().await
}
