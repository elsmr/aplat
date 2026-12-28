use core::{
    cell::{Cell, RefCell},
    convert::Infallible,
    future::pending,
    net::Ipv4Addr,
};

use edge_ws::{FrameHeader, FrameType};
use embassy_futures::select::{Either5, select, select5};
use embassy_net::{
    Stack,
    dns::DnsQueryType,
    tcp::{TcpReader, TcpSocket, TcpWriter},
};
use embassy_sync::{
    blocking_mutex::{
        Mutex,
        raw::{CriticalSectionRawMutex, NoopRawMutex},
    },
    channel::Channel,
    mutex::Mutex as Shared,
    pipe::Pipe,
    signal::Signal,
    zerocopy_channel::Sender,
};
use embassy_time::{Duration, Instant, Ticker, Timer, with_deadline, with_timeout};
use embedded_io_async::{ErrorType, Read, Write};
use esp_hal::rng::Rng;
use it8951::Area;
use log::info;
use protocol::{
    Bytes, Ear, FromServer, Hand, Invalid, MAX_FROM_SERVER, MAX_TO_SERVER, Settings, ToServer,
    Touches, Trouble,
};

use crate::{
    alone::{Keeper, Time},
    microphone::MICROPHONE,
    page::{Frame, Order, Ticket},
    speaker::SPEAKER,
    update::{self, Updates},
    wifi,
};

const ANSWER_WITHIN: Duration = Duration::from_secs(8);
/// The server pings after 15 seconds of silence.
const LONGEST_SILENCE: Duration = Duration::from_secs(45);
/// For what a person does, which has to reach the network sooner than the rest.
const ACKNOWLEDGE_WITHIN: Duration = Duration::from_secs(5);
/// Late, because nothing else can be sent during the check.
const CHECK_AFTER: Duration = Duration::from_secs(4);
/// At most 60 moves per second.
const MOVE_PAUSE: Duration = Duration::from_micros(16_700);
/// Short enough to know what to tell after 15 seconds.
const JOIN_WITHIN: Duration = Duration::from_secs(12);
const STATUS_EVERY: Duration = Duration::from_secs(60);
/// A new version stays when one connection lasts this long.
const PROVED_AFTER: Duration = Duration::from_secs(60);
/// For the last message before a restart.
const GOODBYE: Duration = Duration::from_secs(1);
const LONGEST_CONTROL: usize = 125;
const REQUEST: [&str; 3] = [
    "GET /screen HTTP/1.1\r\nHost: ",
    "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n",
    // The server has to prove itself with the key later, so this one may be the same every time.
    "Sec-WebSocket-Key: ZTEwMDMtc2NyZWVuLWluaw==\r\n\r\n",
];
const ACCEPTED: &[u8] = b"HTTP/1.1 101 ";
const LONGEST_ANSWER: usize = 1024;

/// For what comes from the server and for the digits.
type SharedKeeper<'a> = Shared<NoopRawMutex, &'a mut Keeper>;
pub type Frames = Sender<'static, CriticalSectionRawMutex, Frame>;
/// Room for every area that can be under way, and some touches.
pub type Events = Channel<CriticalSectionRawMutex, Event, 32>;
/// Pixels from the display chip, a little at a time.
pub type Copied = Pipe<CriticalSectionRawMutex, 512>;

/// What fingers do, on its way to the server.
pub struct Fingers {
    waiting: Mutex<CriticalSectionRawMutex, RefCell<Touches>>,
    has_news: Signal<CriticalSectionRawMutex, ()>,
}

impl Fingers {
    pub const fn new() -> Self {
        Self {
            waiting: Mutex::new(RefCell::new(Touches::new())),
            has_news: Signal::new(),
        }
    }

    pub fn push(&self, hand: Hand) {
        self.waiting.lock(|touches| touches.borrow_mut().push(hand));
        self.has_news.signal(());
    }

    fn clear(&self) {
        self.waiting.lock(|touches| touches.borrow_mut().clear());
    }

    /// Returns the next picture of the hand to send.
    ///
    /// * `next_move` - when a hand that only moved may be sent
    pub async fn next(&self, next_move: Instant) -> Hand {
        loop {
            let may_move = Instant::now() >= next_move;
            let (hand, is_empty) = self.waiting.lock(|touches| {
                let mut touches = touches.borrow_mut();
                (touches.next(may_move), touches.is_empty())
            });
            match hand {
                Some(hand) => return hand,
                None if is_empty => self.has_news.wait().await,
                None => {
                    select(self.has_news.wait(), Timer::at(next_move)).await;
                }
            }
        }
    }
}

impl Default for Fingers {
    fn default() -> Self {
        Self::new()
    }
}

/// Something that the server wants to know.
#[derive(Clone, Copy, Debug)]
pub enum Event {
    Done(Ticket),
    Input(ToServer<'static>),
    /// The pixels of this area follow in `Copied`, for the connection with this number.
    Read {
        connection: u32,
        area: Area,
    },
    /// A piece of sound with so many bytes follows in `MICROPHONE`.
    Sound(usize),
}

/// Why there is no connection.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lost {
    NoWifi,
    NoServer,
    Refused,
    WrongKey,
    Silent,
    /// The network did not take what was sent.
    Unanswered,
    Closed,
    Invalid(Invalid),
    /// A new version is there, which starts after a restart.
    Replaced,
}

impl Lost {
    pub const fn trouble(self) -> Trouble {
        match self {
            Self::NoWifi => Trouble::NoWifi,
            Self::Refused | Self::WrongKey => Trouble::Stranger,
            _ => Trouble::NoServer,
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
    pub from_network: [u8; 16 * 1024],
    /// Sound is 32 kB a second, and what is on its way stays here until the server has it.
    to_network: [u8; 6 * 1024],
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
    pub connection: u32,
    /// Number that the server gave; it changes with a new welcome.
    pub session: &'a mut u32,
    pub stack: Stack<'static>,
    pub settings: &'a Settings<'a>,
    /// Where to look, if not at the address in the settings.
    pub address: Option<Ipv4Addr>,
    pub keeper: &'a mut Keeper,
    pub events: &'a Events,
    pub fingers: &'a Fingers,
    pub copied: &'a Copied,
    pub updates: &'a RefCell<Updates>,
    pub time: &'a Time,
}

impl Session<'_> {
    /// Connects and serves the server until the connection is lost.
    ///
    /// * `welcomed` - called once both sides know each other
    pub async fn run(self, buffers: &mut Buffers, welcomed: impl AsyncFnOnce()) -> Lost {
        let Err(lost) = self.serve(buffers, welcomed).await;
        lost
    }

    async fn serve(
        self,
        buffers: &mut Buffers,
        welcomed: impl AsyncFnOnce(),
    ) -> Result<Infallible, Lost> {
        let Buffers {
            from_network,
            to_network,
            message,
        } = buffers;
        let Self {
            connection,
            session,
            stack,
            settings,
            address,
            keeper,
            events,
            fingers,
            copied,
            updates,
            time,
        } = self;
        keeper
            .until(with_timeout(JOIN_WITHIN, stack.wait_config_up()))
            .await
            .map_err(|_| Lost::NoWifi)?;
        let mut socket = TcpSocket::new(stack, from_network, to_network);
        socket.set_nagle_enabled(false);
        keeper
            .until(with_timeout(
                ANSWER_WITHIN,
                connect(stack, settings, address, &mut socket),
            ))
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
        let last = keeper.session(*session);
        let (welcome, ear) = with_timeout(
            ANSWER_WITHIN,
            greet(settings, last, &mut reader, &mut writer, message),
        )
        .await
        .unwrap_or(Err(Lost::Silent))?;
        *session = welcome;
        events.clear();
        MICROPHONE.meet_server(ear);
        fingers.clear();
        updates.borrow_mut().stop();
        welcomed().await;
        info!("connected");

        let glass = keeper.meet();
        info!("on the glass: {glass:?}");
        let name = ToServer::Wifi(settings.wifi);
        for message in [
            Some(ToServer::Glass(&glass)),
            time.tell(),
            Some(name),
            Some(ToServer::HasMicrophone),
        ]
        .into_iter()
        .flatten()
        {
            if let Err(lost) = send_message(&mut writer, message).await {
                keeper.lose();
                return Err(lost);
            }
        }
        let (shared, has_news) = (Shared::new(&mut *keeper), Signal::new());
        let (Either5::First(end)
        | Either5::Second(end)
        | Either5::Third(end)
        | Either5::Fourth(end)
        | Either5::Fifth(end)) = select5(
            receive(
                &mut reader,
                message,
                &shared,
                &has_news,
                events,
                updates,
                connection,
            ),
            send(
                &mut writer,
                events,
                fingers,
                copied,
                updates,
                &pong,
                connection,
            ),
            watch(&heard),
            prove(updates, events),
            run_digits(&shared, &has_news),
        )
        .await;
        keeper.lose();
        end
    }
}

async fn connect(
    stack: Stack<'static>,
    settings: &Settings<'_>,
    address: Option<Ipv4Addr>,
    socket: &mut TcpSocket<'_>,
) -> Result<(), Lost> {
    let Settings { host, port, .. } = *settings;
    let address = match address {
        Some(address) => address.into(),
        None => {
            let addresses = stack.dns_query(host, DnsQueryType::A).await;
            let addresses = addresses.map_err(|_| Lost::NoServer)?;
            *addresses.first().ok_or(Lost::NoServer)?
        }
    };
    socket
        .connect((address, port))
        .await
        .map_err(|_| Lost::NoServer)
}

/// Opens the WebSocket, then lets both sides prove that they have the key.
///
/// * `last` - the session to go on with
///
/// Returns the session that it is now.
async fn greet(
    settings: &Settings<'_>,
    last: u32,
    reader: &mut Reader<'_>,
    writer: &mut TcpWriter<'_>,
    buffer: &mut [u8],
) -> Result<(u32, Ear), Lost> {
    let Settings { host, id, key, .. } = settings;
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
        session: last,
        id,
        firmware: update::VERSION,
        nonce: screen,
        proof: key.screen_proof(&server, &screen),
    };
    send_message(writer, hello).await?;
    match reader.next(buffer).await {
        Ok(FromServer::Welcome { session, proof }) if key.is_server(&server, &screen, &proof) => {
            Ok((session, Ear::new(key, &server, &screen)))
        }
        Ok(FromServer::Welcome { .. }) => Err(Lost::WrongKey),
        Err(Lost::Closed) => Err(Lost::Refused),
        Ok(_) => Err(Invalid::Message.into()),
        Err(lost) => Err(lost),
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

    /// Skips what a newer server says that this version does not know.
    async fn next<'b>(&mut self, buffer: &'b mut [u8]) -> Result<FromServer<'b>, Lost> {
        let size = loop {
            let size = self.next_message(buffer).await?;
            match FromServer::parse(&buffer[..size]) {
                Err(Invalid::Unknown(kind)) => info!("skipped a message of kind {kind}"),
                _ => break size,
            }
        };
        Ok(FromServer::parse(&buffer[..size])?)
    }

    /// Returns its size.
    async fn next_message(&mut self, buffer: &mut [u8]) -> Result<usize, Lost> {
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
        Ok(message.len())
    }
}

async fn receive(
    reader: &mut Reader<'_>,
    buffer: &mut [u8],
    keeper: &SharedKeeper<'_>,
    has_news: &Signal<NoopRawMutex, ()>,
    events: &Events,
    updates: &RefCell<Updates>,
    connection: u32,
) -> Result<Infallible, Lost> {
    loop {
        let answer = match reader.next(buffer).await? {
            FromServer::Offer(sealed) => Some(updates.borrow_mut().offer(sealed)),
            FromServer::Part { at, data } => updates.borrow_mut().take(at, data),
            message @ (FromServer::Area(_)
            | FromServer::Grays(_)
            | FromServer::Show { .. }
            | FromServer::ReadBack(_)) => {
                pass_on(message, *keeper.lock().await, connection).await?;
                None
            }
            message @ (FromServer::Click(_) | FromServer::Sound(_) | FromServer::Ticks(_)) => {
                SPEAKER.hear(message);
                None
            }
            message @ (FromServer::Listen(_) | FromServer::Enough(_)) => {
                MICROPHONE.hear(message);
                None
            }
            message => {
                let answer = keeper.lock().await.hear(message);
                has_news.signal(());
                answer
            }
        };
        let Some(answer) = answer else { continue };
        events.send(Event::Input(answer)).await;
        if updates.borrow().is_ready() {
            Timer::after(GOODBYE).await;
            return Err(Lost::Replaced);
        }
    }
}

/// Draws the digits that the server leaves to us.
async fn run_digits(
    keeper: &SharedKeeper<'_>,
    has_news: &Signal<NoopRawMutex, ()>,
) -> Result<Infallible, Lost> {
    loop {
        let next_look = {
            let mut keeper = keeper.lock().await;
            keeper.draw().await;
            keeper.next_look()
        };
        select(has_news.wait(), Timer::at(next_look)).await;
    }
}

/// Gives an order to the display once there is room for it.
async fn pass_on(
    message: FromServer<'_>,
    keeper: &mut Keeper,
    connection: u32,
) -> Result<(), Lost> {
    let Keeper { frames, alone, .. } = keeper;
    if !matches!(message, FromServer::ReadBack(_)) {
        alone.server_draws();
    }
    let mut frame = frames.send().await;
    let (order, area, number) = match message {
        FromServer::Area(picture) => {
            picture.unpack(&mut frame.bits)?;
            alone.write_digits(picture.area, &mut frame.bits);
            let order = if picture.waits {
                Order::Wait
            } else {
                Order::Change
            };
            (order, picture.area, picture.number)
        }
        FromServer::Grays(picture) => {
            picture.unpack(&mut frame.bits)?;
            (Order::Grays, picture.area, picture.number)
        }
        FromServer::Show { number, area, look } => (Order::Show(look), area, number),
        FromServer::ReadBack(area) => (Order::ReadBack, area, 0),
        _ => return Err(Invalid::Message.into()),
    };
    frame.order = order;
    frame.area = area;
    frame.ticket = Some(Ticket { connection, number });
    frame.send_done();
    Ok(())
}

async fn send(
    writer: &mut TcpWriter<'_>,
    events: &Events,
    fingers: &Fingers,
    copied: &Copied,
    updates: &RefCell<Updates>,
    pong: &Signal<NoopRawMutex, Bytes>,
    connection: u32,
) -> Result<Infallible, Lost> {
    let mut status = Ticker::every(STATUS_EVERY);
    let mut next_move = Instant::MIN;
    let mut check = None;
    loop {
        let is_time_to_check = async {
            match check {
                Some(at) => Timer::at(at).await,
                None => pending().await,
            }
        };
        match select5(
            pong.wait(),
            fingers.next(next_move),
            events.receive(),
            status.next(),
            is_time_to_check,
        )
        .await
        {
            Either5::First(payload) => send_frame(writer, FrameType::Pong, &payload).await?,
            Either5::Second(hand) => {
                send_message(writer, ToServer::Touch(hand)).await?;
                let now = Instant::now();
                next_move = now + MOVE_PAUSE;
                check = check.or(Some(now + CHECK_AFTER));
            }
            Either5::Third(Event::Input(message)) => {
                send_message(writer, message).await?;
                if let ToServer::Button(_) = message {
                    next_move = Instant::now();
                    check = check.or(Some(next_move + CHECK_AFTER));
                }
            }
            Either5::Third(Event::Done(ticket)) if ticket.connection == connection => {
                updates.borrow_mut().has_drawn();
                let number = ticket.number;
                send_message(writer, ToServer::Done { number }).await?
            }
            Either5::Third(Event::Read {
                connection: asked,
                area,
            }) if asked == connection => {
                let start = ToServer::Read(area).to_bytes().ok_or(Invalid::Message)?;
                let size = usize::from(area.width / 8) * usize::from(area.height);
                send_piped(writer, &start, size, copied).await?;
            }
            Either5::Third(Event::Sound(size)) => {
                send_piped(writer, &[], size, MICROPHONE.sealed()).await?;
            }
            Either5::Third(Event::Done(_) | Event::Read { .. }) => {}
            Either5::Fourth(()) => send_message(writer, state()).await?,
            Either5::Fifth(()) => {
                with_deadline(next_move + ACKNOWLEDGE_WITHIN, writer.flush())
                    .await
                    .map_err(|_| Lost::Unanswered)?
                    .map_err(|_| Lost::Closed)?;
                check = None;
            }
        }
    }
}

async fn watch(heard: &Cell<Instant>) -> Result<Infallible, Lost> {
    while heard.get().elapsed() < LONGEST_SILENCE {
        Timer::at(heard.get() + LONGEST_SILENCE).await;
    }
    Err(Lost::Silent)
}

async fn prove(updates: &RefCell<Updates>, events: &Events) -> Result<Infallible, Lost> {
    loop {
        Timer::after(PROVED_AFTER).await;
        let passed = updates.borrow_mut().pass();
        if let Some(passed) = passed {
            events.send(Event::Input(passed)).await;
        }
    }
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

async fn send_frame(
    writer: &mut TcpWriter<'_>,
    frame_type: FrameType,
    payload: &[u8],
) -> Result<(), Lost> {
    start_frame(writer, frame_type, payload, payload.len())
        .await
        .map(|_| ())
}

/// Passes on what comes out of a pipe, like pixels of the display chip while it reads them.
///
/// * `size` - of what comes after `start`
async fn send_piped<const N: usize>(
    writer: &mut TcpWriter<'_>,
    start: &[u8],
    size: usize,
    pipe: &Pipe<CriticalSectionRawMutex, N>,
) -> Result<(), Lost> {
    let size = start.len() + size;
    let header = start_frame(writer, FrameType::Binary(false), start, size).await?;
    let (mut sent, mut room) = (start.len(), [0; 256]);
    while sent < size {
        let most = room.len().min(size - sent);
        let count = with_timeout(ACKNOWLEDGE_WITHIN, pipe.read(&mut room[..most]))
            .await
            .map_err(|_| Lost::Silent)?;
        header.mask(&mut room[..count], sent);
        in_time(writer.write_all(&room[..count])).await?;
        sent += count;
    }
    Ok(())
}

/// Sends a header and the start of a payload in one packet.
///
/// * `size` - of the whole payload
///
/// Returns the header, to mask the rest with.
async fn start_frame(
    writer: &mut TcpWriter<'_>,
    frame_type: FrameType,
    start: &[u8],
    size: usize,
) -> Result<FrameHeader, Lost> {
    let header = FrameHeader {
        frame_type,
        payload_len: size as u64,
        mask_key: Some(Rng::new().random()),
    };
    let mut packet = [0; FrameHeader::MAX_LEN + MAX_TO_SERVER];
    let from = header.serialize(&mut packet).map_err(|_| Lost::Closed)?;
    let end = from + start.len();
    let body = &mut packet[from..end];
    body.copy_from_slice(start);
    header.mask(body, 0);
    in_time(writer.write_all(&packet[..end])).await?;
    Ok(header)
}

async fn in_time<E>(sent: impl Future<Output = Result<(), E>>) -> Result<(), Lost> {
    with_timeout(ACKNOWLEDGE_WITHIN, sent)
        .await
        .map_err(|_| Lost::Unanswered)?
        .map_err(|_| Lost::Closed)
}

fn random() -> [u8; 32] {
    let mut bytes = [0; 32];
    Rng::new().read(&mut bytes);
    bytes
}
