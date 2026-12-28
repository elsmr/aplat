use core::sync::atomic::{AtomicBool, AtomicI8, Ordering};

use embassy_executor::Spawner;
use embassy_futures::select::select;
use embassy_net::{Runner, Stack, StackResources};
use embassy_time::{Duration, Timer};
use esp_hal::{peripherals::WIFI, rng::Rng};
use esp_radio::wifi::{
    AuthenticationMethodConfig, Config, ControllerConfig, Interface, PowerSaveMode, WifiController,
    sta::StationConfig,
};
use log::{info, warn};
use protocol::{AT_ONCE, Network, Settings};
use static_cell::StaticCell;

use crate::knock::Asking;

/// The address, the name lookup and as many as a search needs. The connection to the server is not
/// there during a search.
const SOCKETS: usize = 2 + AT_ONCE;
const RETRY_AFTER: Duration = Duration::from_secs(2);
const MEASURE_EVERY: Duration = Duration::from_secs(10);

static STRENGTH_DBM: AtomicI8 = AtomicI8::new(0);
static IS_JOINED: AtomicBool = AtomicBool::new(false);

pub fn is_joined() -> bool {
    IS_JOINED.load(Ordering::Relaxed)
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

/// Joins the Wi-Fi and stays in it from now on.
pub fn join(spawner: Spawner, wifi: WIFI<'static>, settings: &Settings) -> Stack<'static> {
    let station = StationConfig::default()
        .with_ssid(settings.wifi.try_into().expect("name too long"))
        .with_authentication(AuthenticationMethodConfig::Wpa2Personal(
            settings.password.0.try_into().expect("password too long"),
        ));
    let mut controller = WifiController::new(
        wifi,
        ControllerConfig::default().with_initial_config(Config::Station(station)),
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
    spawner.spawn(stay_connected(controller).expect("started once"));
    spawner.spawn(run(runner).expect("started once"));
    stack
}

#[embassy_executor::task]
async fn stay_connected(mut controller: WifiController<'static>) {
    loop {
        match controller.connect_async().await {
            Ok(_) => {
                info!("Wi-Fi joined");
                IS_JOINED.store(true, Ordering::Relaxed);
                measure_until_lost(&controller).await;
                IS_JOINED.store(false, Ordering::Relaxed);
                STRENGTH_DBM.store(0, Ordering::Relaxed);
                warn!("Wi-Fi lost");
            }
            Err(_) => warn!("Wi-Fi not joined"),
        }
        Timer::after(RETRY_AFTER).await;
    }
}

async fn measure_until_lost(controller: &WifiController<'static>) {
    let measure = async {
        while controller.is_connected() {
            let dbm = controller.rssi().ok().and_then(|dbm| dbm.try_into().ok());
            STRENGTH_DBM.store(dbm.unwrap_or(0), Ordering::Relaxed);
            Timer::after(MEASURE_EVERY).await;
        }
    };
    select(controller.wait_for_disconnect_async(), measure).await;
}

#[embassy_executor::task]
async fn run(mut runner: Runner<'static, Asking<Interface>>) {
    runner.run().await
}
