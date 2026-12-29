//! Finds out who in the network takes a connection. Which addresses is up to `protocol::Search`.

use core::{array, future::pending, net::Ipv4Addr, task::Context};

use embassy_futures::{
    join::join_array,
    select::{Either, select},
};
use embassy_net::{
    Stack,
    driver::{Capabilities, Driver, HardwareAddress, LinkState, TxToken},
    tcp::TcpSocket,
};
use embassy_sync::{blocking_mutex::raw::CriticalSectionRawMutex, channel::Channel};
use embassy_time::{Duration, Timer, with_timeout};
use protocol::{AT_ONCE, who_has};

/// A device that sleeps between beacons hears the question up to 0.3 s later.
const ANSWER_WITHIN: Duration = Duration::from_millis(800);
/// The access point repeats the question to its devices, and nobody tells it when they miss it.
const QUESTIONS_EACH: usize = 2;
const ASK_AGAIN: Duration = Duration::from_millis(250);
/// Nothing is said, so it only has to exist.
const ROOM: usize = 64;

struct Question {
    target: Ipv4Addr,
    own: Ipv4Addr,
}

static QUESTIONS: Channel<CriticalSectionRawMutex, Question, AT_ONCE> = Channel::new();

/// The way to the network, which also asks who has an address. The network stack does that itself, but
/// at most once a second for all sockets together, so a search would take more than four minutes. It
/// does take the answers to our questions.
pub struct Asking<D>(pub D);

impl<D: Driver> Asking<D> {
    fn ask(&mut self, cx: &mut Context<'_>) {
        let HardwareAddress::Ethernet(device) = self.0.hardware_address() else {
            return;
        };
        while QUESTIONS.poll_ready_to_receive(cx).is_ready()
            && let Some(token) = self.0.transmit(cx)
            && let Ok(Question { target, own }) = QUESTIONS.try_receive()
        {
            let frame = who_has(target, own, device);
            token.consume(frame.len(), |to| to.copy_from_slice(&frame));
        }
    }
}

impl<D: Driver> Driver for Asking<D> {
    type RxToken<'a>
        = D::RxToken<'a>
    where
        Self: 'a;
    type TxToken<'a>
        = D::TxToken<'a>
    where
        Self: 'a;

    fn receive(&mut self, cx: &mut Context) -> Option<(Self::RxToken<'_>, Self::TxToken<'_>)> {
        self.ask(cx);
        self.0.receive(cx)
    }

    fn transmit(&mut self, cx: &mut Context) -> Option<Self::TxToken<'_>> {
        self.0.transmit(cx)
    }

    fn link_state(&mut self, cx: &mut Context) -> LinkState {
        self.0.link_state(cx)
    }

    fn capabilities(&self) -> Capabilities {
        self.0.capabilities()
    }

    fn hardware_address(&self) -> HardwareAddress {
        self.0.hardware_address()
    }
}

/// Returns who takes a connection. It is closed again at once.
///
/// * `room` - for the connections, at least `2 * ROOM` bytes for each address
pub async fn knock(
    stack: Stack<'_>,
    port: u16,
    addresses: &[Ipv4Addr],
    room: &mut [u8],
) -> [Option<Ipv4Addr>; AT_ONCE] {
    let Some(network) = stack.config_v4() else {
        return [None; AT_ONCE];
    };
    let ask = async {
        for _ in 0..QUESTIONS_EACH {
            for &target in addresses {
                let own = network.address.address();
                QUESTIONS.send(Question { target, own }).await;
            }
            Timer::after(ASK_AGAIN).await;
        }
        pending().await
    };
    let mut rooms = room.as_chunks_mut::<{ 2 * ROOM }>().0.iter_mut();
    let tries = array::from_fn(|i| {
        let place = addresses.get(i).copied().zip(rooms.next());
        async move {
            let (address, room) = place?;
            let (from_network, to_network) = room.split_at_mut(ROOM);
            let mut socket = TcpSocket::new(stack, from_network, to_network);
            with_timeout(ANSWER_WITHIN, socket.connect((address, port)))
                .await
                .ok()?
                .ok()?;
            socket.abort();
            with_timeout(ANSWER_WITHIN, socket.flush()).await.ok();
            Some(address)
        }
    });
    match select(join_array(tries), ask).await {
        Either::First(open) => open,
        Either::Second(never) => never,
    }
}
