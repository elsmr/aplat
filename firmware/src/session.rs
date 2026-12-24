use core::{cell::Cell, convert::Infallible};

use edge_ws::{FrameHeader, FrameType};
use embassy_futures::select::{Either3, select3};
use embassy_net::{
    Stack,
    dns::DnsQueryType,
    tcp::{TcpReader, TcpSocket, TcpWriter},
};
use embassy_sync::{
    blocking_mutex::raw::{CriticalSectionRawMutex, NoopRawMutex},
    channel::Channel,
    signal::Signal,
    zerocopy_channel::Sender,
};
use embassy_time::{Duration, Instant, Ticker, Timer, with_timeout};
use embedded_io_async::{ErrorType, Read, Write};
use esp_hal::rng::Rng;
use log::info;
use protocol::{
    Bytes, FromServer, Invalid, MAX_FROM_SERVER, MAX_TO_SERVER, Settings, ToServer, Touch,
};

use crate::{
    page::{Frame, Ticket},
    wifi,
};

const FIRMWARE: &str = env!("CARGO_PKG_VERSION");
const ANSWER_WITHIN: Duration = Duration::from_secs(8);
/// The server pings after 15 seconds of silence.
const LONGEST_SILENCE: Duration = Duration::from_secs(45);
/// For what a person does, which has to reach the network sooner than the rest.
const ACKNOWLEDGE_WITHIN: Duration = Duration::from_secs(5);
const JOIN_WITHIN: Duration = Duration::from_secs(20);
const STATUS_EVERY: Duration = Duration::from_secs(60);
const LONGEST_CONTROL: usize = 125;
const REQUEST: [&str; 3] = [
    "GET /screen HTTP/1.1\r\nHost: ",
    "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n",
    // The server has to prove itself with the key later, so this one may be the same every time.
    "Sec-WebSocket-Key: ZTEwMDMtc2NyZWVuLWluaw==\r\n\r\n",
];
const ACCEPTED: &[u8] = b"HTTP/1.1 101 ";
const LONGEST_ANSWER: usize = 1024;

pub type Frames = Sender<'static, CriticalSectionRawMutex, Frame>;
/// Room for every area that can be under way, and some touches.
pub type Events = Channel<CriticalSectionRawMutex, Event, 32>;

/// Something that the server wants to know.
#[derive(Clone, Copy, Debug)]
pub enum Event {
    Done(Ticket),
    Input(ToServer<'static>),
}

/// Why there is no connection.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lost {
    NoWifi,
    NoServer,
    Refused,
    WrongKey,
    Silent,
    Closed,
    Invalid(Invalid),
}

impl Lost {
    pub const fn text(self) -> &'static str {
        match self {
            Self::NoWifi => "Cannot join the Wi-Fi",
            Self::NoServer => "Cannot reach the server",
            Self::Refused => "The server does not know this screen",
            Self::WrongKey => "The server has another key",
            Self::Silent | Self::Closed => "Lost the server",
            Self::Invalid(_) => "The server speaks another language",
        }
    }
}

impl From<Invalid> for Lost {
    fn from(invalid: Invalid) -> Self {
        Self::Invalid(invalid)
    }
}

/// Buffers for the connection, used again by the next one.
pub struct Buffers {
    from_network: [u8; 16 * 1024],
    to_network: [u8; 2 * 1024],
    message: [u8; MAX_FROM_SERVER],
}

impl Buffers {
    pub const EMPTY: Self = Self {
        from_network: [0; _],
        to_network: [0; _],
        message: [0; _],
    };
}

pub struct Session<'a> {
    pub number: u32,
    pub stack: Stack<'static>,
    pub settings: &'a Settings<'a>,
    pub frames: &'a mut Frames,
    pub events: &'a Events,
}

impl Session<'_> {
    /// Connects and serves the server until the connection is lost.
    ///
    /// * `welcomed` - called once both sides know each other
    pub async fn run(self, buffers: &mut Buffers, welcomed: impl FnOnce()) -> Lost {
        let Err(lost) = self.serve(buffers, welcomed).await;
        lost
    }

    async fn serve(
        self,
        buffers: &mut Buffers,
        welcomed: impl FnOnce(),
    ) -> Result<Infallible, Lost> {
        let Buffers {
            from_network,
            to_network,
            message,
        } = buffers;
        with_timeout(JOIN_WITHIN, self.stack.wait_config_up())
            .await
            .map_err(|_| Lost::NoWifi)?;
        let mut socket = TcpSocket::new(self.stack, from_network, to_network);
        socket.set_nagle_enabled(false);
        with_timeout(ANSWER_WITHIN, self.connect(&mut socket))
            .await
            .unwrap_or(Err(Lost::NoServer))?;

        let (reader, mut writer) = socket.split();
        let heard = Cell::new(Instant::now());
        let pong = Signal::new();
        let mut reader = Reader {
            tcp: reader,
            heard: &heard,
            pong: &pong,
        };
        with_timeout(ANSWER_WITHIN, self.greet(&mut reader, &mut writer, message))
            .await
            .unwrap_or(Err(Lost::Silent))?;
        self.events.clear();
        welcomed();
        info!("connected");

        let Self {
            number,
            frames,
            events,
            ..
        } = self;
        let (Either3::First(end) | Either3::Second(end) | Either3::Third(end)) = select3(
            receive(&mut reader, message, frames, number),
            send(&mut writer, events, &pong, number),
            watch(&heard),
        )
        .await;
        end
    }

    async fn connect(&self, socket: &mut TcpSocket<'_>) -> Result<(), Lost> {
        let Settings { host, port, .. } = *self.settings;
        let addresses = self
            .stack
            .dns_query(host, DnsQueryType::A)
            .await
            .map_err(|_| Lost::NoServer)?;
        let &address = addresses.first().ok_or(Lost::NoServer)?;
        socket
            .connect((address, port))
            .await
            .map_err(|_| Lost::NoServer)
    }

    /// Opens the WebSocket, then lets both sides prove that they have the key.
    async fn greet(
        &self,
        reader: &mut Reader<'_>,
        writer: &mut TcpWriter<'_>,
        buffer: &mut [u8],
    ) -> Result<(), Lost> {
        let Settings { host, id, key, .. } = self.settings;
        let [before_host, after_host, end] = REQUEST;
        for part in [before_host, host, after_host, end] {
            writer
                .write_all(part.as_bytes())
                .await
                .map_err(|_| Lost::Closed)?;
        }
        reader.read_answer(&mut buffer[..LONGEST_ANSWER]).await?;

        let FromServer::Challenge(server) = reader.next(buffer).await? else {
            return Err(Invalid::Message.into());
        };
        let screen = random();
        let hello = ToServer::Hello {
            id,
            firmware: FIRMWARE,
            nonce: screen,
            proof: key.screen_proof(&server, &screen),
        };
        send_message(writer, hello).await?;
        match reader.next(buffer).await {
            Ok(FromServer::Welcome(proof)) if key.is_server(&server, &screen, &proof) => Ok(()),
            Ok(FromServer::Welcome(_)) => Err(Lost::WrongKey),
            Err(Lost::Closed) => Err(Lost::Refused),
            Ok(_) => Err(Invalid::Message.into()),
            Err(lost) => Err(lost),
        }
    }
}

/// Incoming half of the connection.
struct Reader<'a> {
    tcp: TcpReader<'a>,
    /// When the last bytes came in.
    heard: &'a Cell<Instant>,
    /// What to answer to the last ping.
    pong: &'a Signal<NoopRawMutex, Bytes>,
}

impl ErrorType for Reader<'_> {
    type Error = embassy_net::tcp::Error;
}

impl Read for Reader<'_> {
    async fn read(&mut self, bytes: &mut [u8]) -> Result<usize, Self::Error> {
        let count = self.tcp.read(bytes).await?;
        self.heard.set(Instant::now());
        Ok(count)
    }
}

impl Reader<'_> {
    /// Reads up to the empty line that ends the answer to the request.
    async fn read_answer(&mut self, buffer: &mut [u8]) -> Result<(), Lost> {
        for end in 1..=buffer.len() {
            self.read_exact(&mut buffer[end - 1..end])
                .await
                .map_err(|_| Lost::Closed)?;
            if buffer[..end].ends_with(b"\r\n\r\n") {
                return match buffer.starts_with(ACCEPTED) {
                    true => Ok(()),
                    false => Err(Lost::NoServer),
                };
            }
        }
        Err(Lost::NoServer)
    }

    async fn next<'b>(&mut self, buffer: &'b mut [u8]) -> Result<FromServer<'b>, Lost> {
        let header = loop {
            let header = FrameHeader::recv(&mut *self)
                .await
                .map_err(|_| Lost::Closed)?;
            match header.frame_type {
                FrameType::Binary(false) => break header,
                FrameType::Ping | FrameType::Pong => {
                    let mut room = [0; LONGEST_CONTROL];
                    let payload = header
                        .recv_payload(&mut *self, &mut room)
                        .await
                        .map_err(|_| Lost::Closed)?;
                    if header.frame_type == FrameType::Ping {
                        self.pong
                            .signal(Bytes::from_slice(payload).unwrap_or_default());
                    }
                }
                FrameType::Close => return Err(Lost::Closed),
                _ => return Err(Invalid::Message.into()),
            }
        };
        if header.payload_len > buffer.len() as u64 {
            return Err(Invalid::Message.into());
        }
        let message = header
            .recv_payload(&mut *self, buffer)
            .await
            .map_err(|_| Lost::Closed)?;
        Ok(FromServer::parse(message)?)
    }
}

async fn receive(
    reader: &mut Reader<'_>,
    buffer: &mut [u8],
    frames: &mut Frames,
    session: u32,
) -> Result<Infallible, Lost> {
    loop {
        let FromServer::Area(picture) = reader.next(buffer).await? else {
            return Err(Invalid::Message.into());
        };
        let mut frame = frames.send().await;
        picture.unpack(&mut frame.bits)?;
        frame.area = picture.area;
        frame.is_clean = picture.is_clean;
        frame.ticket = Some(Ticket {
            session,
            number: picture.number,
        });
        frame.send_done();
    }
}

async fn send(
    writer: &mut TcpWriter<'_>,
    events: &Events,
    pong: &Signal<NoopRawMutex, Bytes>,
    session: u32,
) -> Result<Infallible, Lost> {
    let mut status = Ticker::every(STATUS_EVERY);
    loop {
        match select3(pong.wait(), events.receive(), status.next()).await {
            Either3::First(payload) => send_frame(writer, FrameType::Pong, &payload).await?,
            Either3::Second(Event::Input(message)) => {
                send_message(writer, message).await?;
                if matches!(message, ToServer::Touch(Touch::Up(_))) {
                    in_time(writer.flush()).await?;
                }
            }
            Either3::Second(Event::Done(ticket)) if ticket.session == session => {
                let number = ticket.number;
                send_message(writer, ToServer::Done { number }).await?
            }
            Either3::Second(Event::Done(_)) => {}
            Either3::Third(()) => send_message(writer, state()).await?,
        }
    }
}

async fn watch(heard: &Cell<Instant>) -> Result<Infallible, Lost> {
    while heard.get().elapsed() < LONGEST_SILENCE {
        Timer::at(heard.get() + LONGEST_SILENCE).await;
    }
    Err(Lost::Silent)
}

fn state() -> ToServer<'static> {
    let heap = esp_alloc::HEAP.stats();
    let state = ToServer::Status {
        uptime_s: Instant::now().as_secs() as u32,
        free_heap: (heap.size - heap.current_usage) as u32,
        lowest_free_heap: (heap.size - heap.max_usage) as u32,
        wifi_dbm: wifi::strength_dbm(),
    };
    info!("{state:?}");
    state
}

async fn send_message(writer: &mut TcpWriter<'_>, message: ToServer<'_>) -> Result<(), Lost> {
    let bytes = message.to_bytes().ok_or(Invalid::Message)?;
    send_frame(writer, FrameType::Binary(false), &bytes).await
}

/// Sends header and payload in one packet.
async fn send_frame(
    writer: &mut TcpWriter<'_>,
    frame_type: FrameType,
    payload: &[u8],
) -> Result<(), Lost> {
    let header = FrameHeader {
        frame_type,
        payload_len: payload.len() as u64,
        mask_key: Some(Rng::new().random()),
    };
    let mut packet = [0; FrameHeader::MAX_LEN + MAX_TO_SERVER];
    let start = header.serialize(&mut packet).map_err(|_| Lost::Closed)?;
    let end = start + payload.len();
    let body = &mut packet[start..end];
    body.copy_from_slice(payload);
    header.mask(body, 0);
    in_time(writer.write_all(&packet[..end])).await
}

async fn in_time<E>(sent: impl Future<Output = Result<(), E>>) -> Result<(), Lost> {
    with_timeout(ACKNOWLEDGE_WITHIN, sent)
        .await
        .map_err(|_| Lost::Silent)?
        .map_err(|_| Lost::Closed)
}

fn random() -> [u8; 32] {
    let mut bytes = [0; 32];
    Rng::new().read(&mut bytes);
    bytes
}
