import { createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import lz4 from 'lz4-napi'
import type { Area, Sending, Showing } from './areas.ts'
import type { Air } from './air.ts'
import { POWERS } from './battery.ts'
import type { Reading } from './battery.ts'
import type { Size } from './panels/panel.ts'
import type { Turn } from './screens/picture.ts'
import { SOUNDS } from './things/kinds.ts'
import type { Sound } from './things/kinds.ts'
import type { Finger } from './touch.ts'

/** The first version that skips a message it does not know. An older screen closes the connection, so it never gets a new one. */
export const SKIPS_UNKNOWN = 4
/** From this version on a screen says after the welcome what is on its glass. Nothing is drawn before that. */
export const TELLS_GLASS = 5
/** From this version on it draws the digits of clocks while it is connected too, and knows the time to the millisecond. */
export const DRAWS_DIGITS = 6
/** From this version on it shows photos in grey, and brings them back to dots by itself before anything else changes there. */
export const SHOWS_GREYS = 7
/** The oldest version that a screen may speak. Any newer one is fine too: both sides skip what they do not know. */
const OLDEST = 3
const MOST_FINGERS = 5
const LOOKS = { plain: 0, flash: 2, grey: 3 }
const KINDS = { area: 4, greys: 25 }

/** Bytes at the end that prove a piece of sound, or that the server asks for it. */
const TAG = 16
const SOUND_HEAD = 9
/** Half a second. */
const MOST_SAMPLES = 8000

/** How many different clicks there are. */
export const CLICKS = 6

/** All fingers that are on the screen now. */
export type Touch = { kind: 'touch', fingers: Finger[] }
export type Button = { kind: 'button', which: 'left' | 'right' | 'green' }
export type ReadBack = Area & { kind: 'read', pixels: Buffer }
/** What a screen says about a new version, in the order of `Verdict` in `protocol/src/release.rs`. */
export const VERDICTS = ['on trial', 'passed', 'wrong signature', 'wrong size', 'not newer', 'cannot go back', 'damaged', 'not written'] as const
export type Verdict = typeof VERDICTS[number]
/** `below` is what is there under what the screen `drew` by itself. `name` is that of a kept page. */
export type Glass = { kind: 'glass', canStore: boolean, below: 'same' | 'white' | 'page', name: Buffer, drew: Area[] }
/** Minutes that the clocks here are ahead of UTC, and the next change of that, in seconds since 1970. */
export type Zone = { minutes: number, changesAt: number, minutesAfter: number }
/** What time the clock chip of the screen makes it, in milliseconds since 1970. `setFor` is how many seconds ago it was set, null when nobody knows. */
export type ClockReading = { kind: 'clock', shows: number, setFor: number | null, celsius: number | null }
/** A piece of what the microphone hears, for the listening with this number. `head` is what is not secret in it. */
export type Sealed = { kind: 'sound', listening: number, head: Buffer, count: number, sealed: Buffer }
export type FromScreen =
  | { kind: 'unknown' }
  | { kind: 'hello', speaks: number, session: number, id: string, firmware: string, nonce: Buffer, mac: Buffer }
  | { kind: 'done', number: number }
  | Touch
  | Button
  | ReadBack
  | { kind: 'status', uptime: number, free: number, lowestFree: number, wifi: number }
  | Reading & { kind: 'battery' }
  | { kind: 'wants', at: number }
  | { kind: 'update', verdict: Verdict }
  | Glass
  | { kind: 'wantsPage', at: number, count: number }
  | ClockReading
  | Air & { kind: 'air' }
  | Kept & { kind: 'charger' }
  | { kind: 'wifi', name: string }
  | { kind: 'ears' }
  | Sealed

/** What the charger of a screen was told: `written` when it did not have this limit any more, `off` when it did not take it, so it does not charge. */
const OUTCOMES = ['right', 'written', 'off'] as const
/** `limit` in volts. The registers 1, 2, 4, 5, 8 and 9 of the charger as they were `found` and as they are `now`, in hex. */
export type Kept = { outcome: typeof OUTCOMES[number], limit: number, found: string, now: string }

export const newNonce = () => randomBytes(32)

export const macOf = (from: 'screen' | 'server' | 'voice', key: Buffer, first: Buffer, second: Buffer) =>
  createHmac('sha256', key).update(from).update(first).update(second).digest()

/** Did this hello come from someone who has the key? */
export const isGenuine = (key: Buffer, challenged: Buffer, hello: { nonce: Buffer, mac: Buffer }) =>
  timingSafeEqual(hello.mac, macOf('screen', key, challenged, hello.nonce))

/** The sound of one connection has a key of its own. Nobody else on the network can make it from what they saw. */
export const voiceKey = (key: Buffer, challenged: Buffer, nonce: Buffer) => macOf('voice', key, challenged, nonce)

/** The samples in it, or null when it is not from this connection, or changed on the way. */
export const unsealed = (key: Buffer, { head, count, sealed }: Sealed): Int16Array | null => {
  const iv = Buffer.alloc(12)
  iv.writeUInt32LE(count)
  const cipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG }).setAAD(head).setAuthTag(sealed.subarray(-TAG))
  try {
    const plain = Buffer.concat([cipher.update(sealed.subarray(0, -TAG)), cipher.final()])
    return Int16Array.from({ length: plain.length / 2 }, (_, i) => plain.readInt16LE(i * 2))
  } catch {
    return null
  }
}

export const challenge = (nonce: Buffer) => Buffer.concat([Buffer.of(1, OLDEST), nonce])

export const welcome = (session: number, key: Buffer, challenged: Buffer, nonce: Buffer) => {
  const head = Buffer.of(3, 0, 0, 0, 0)
  head.writeUInt32LE(session, 1)
  return Buffer.concat([head, macOf('server', key, nonce, challenged)])
}

export const areaMessage = ({ kind, number, x, y, width, height, waits, pixels }: Sending) => {
  const packed = lz4.compressSync(pixels).subarray(4)
  const isSmaller = packed.length < pixels.length
  const head = Buffer.alloc(15)
  head.writeUInt8(KINDS[kind], 0)
  head.writeUInt32LE(number, 1);
  [x, y, width, height].forEach((value, i) => head.writeUInt16LE(value, 5 + i * 2))
  head.writeUInt8(waits ? 1 : 0, 13)
  head.writeUInt8(isSmaller ? 1 : 0, 14)
  return Buffer.concat([head, isSmaller ? packed : pixels])
}

export const showMessage = ({ number, x, y, width, height, look }: Showing) => {
  const message = Buffer.alloc(14)
  message.writeUInt8(11, 0)
  message.writeUInt32LE(number, 1);
  [x, y, width, height].forEach((value, i) => message.writeUInt16LE(value, 5 + i * 2))
  message.writeUInt8(LOOKS[look], 13)
  return message
}

export const readBackMessage = ({ x, y, width, height }: Area) => {
  const message = Buffer.of(9, 0, 0, 0, 0, 0, 0, 0, 0);
  [x, y, width, height].forEach((value, i) => message.writeUInt16LE(value, 1 + i * 2))
  return message
}

export const offerMessage = (sealed: Buffer) => Buffer.concat([Buffer.of(13), sealed])

export const partMessage = (at: number, data: Buffer) => {
  const head = Buffer.of(14, 0, 0, 0, 0)
  head.writeUInt32LE(at, 1)
  return Buffer.concat([head, data])
}

/** A `size` of 0 empties the place. */
export const keepMessage = (place: number, name: Buffer, size: number) => {
  const head = Buffer.of(17, place, 0, 0, 0, 0)
  head.writeUInt32LE(size, 2)
  return Buffer.concat([head, name])
}

export const pagePartMessage = (at: number, data: Buffer) => {
  const head = Buffer.of(18, 0, 0, 0, 0)
  head.writeUInt32LE(at, 1)
  return Buffer.concat([head, data])
}

export const timeMessage = (now: Date, { minutes, changesAt, minutesAfter }: Zone) => {
  const message = Buffer.alloc(15)
  message.writeUInt8(22, 0)
  message.writeUInt32LE(Math.floor(now.getTime() / 1000), 1)
  message.writeUInt16LE(now.getMilliseconds(), 5)
  message.writeInt16LE(minutes, 7)
  message.writeUInt32LE(changesAt, 9)
  message.writeInt16LE(minutesAfter, 13)
  return message
}

/** The same for version 5, in whole seconds. */
export const oldTimeMessage = (now: Date, zone: Zone) => {
  const message = timeMessage(new Date(Math.round(now.getTime() / 1000) * 1000), zone)
  return Buffer.concat([Buffer.of(19), message.subarray(1, 5), message.subarray(7)])
}

/** For version 5: the digits of the parts with this name are on the glass, and only go on when we are away. */
export const showsMessage = (name: Buffer) => Buffer.concat([Buffer.of(20), name])

/** From now on the screen draws the digits of the parts with this name, and what we send has their place empty. All zeros ends that. */
export const runsMessage = (name: Buffer) => Buffer.concat([Buffer.of(21), name])

/** From now on a tap sounds like this, 0 for nothing. */
export const clickMessage = (number: number) => Buffer.of(23, number)
/** Soft ticks of the buzzer, each of some pushes like the third click has them: how long those are in microseconds, how many, and the rest after them in milliseconds. */
export type Ticks = readonly (readonly [push: number, count: number, rest: number])[]
/** What a gesture sounds like. The screen skips what is louder than the third click or longer than 80 ms, see `Ticks` in `protocol/src/sound.rs`. */
export const ticksMessage = (ticks: Ticks) => {
  const message = Buffer.alloc(1 + ticks.length * 4)
  message.writeUInt8(28, 0)
  ticks.forEach(([push, count, rest], i) => { message.writeUInt8(push, 1 + i * 4); message.writeUInt8(count, 2 + i * 4); message.writeUInt16LE(Math.round(rest * 1000), 3 + i * 4) })
  return message
}
/** How the page hangs on the glass, for what the screen draws by itself. */
export const hangsMessage = (turn: Turn) => Buffer.of(29, turn / 90)
export const soundMessage = (sound: Sound) => Buffer.of(24, SOUNDS.indexOf(sound) + 1)

const numbered = (kind: number, number: number) => {
  const message = Buffer.of(kind, 0, 0, 0, 0)
  message.writeUInt32LE(number, 1)
  return message
}
/**
 * A screen begins with a new `listening` only when a finger was on the glass just before, and goes on for 2 seconds after each of these.
 * `turn` counts them on this connection, so that nobody else can say an old one again.
 */
export const listenMessage = (key: Buffer, listening: number, turn: number) => {
  const head = Buffer.concat([numbered(26, listening), Buffer.alloc(4)])
  head.writeUInt32LE(turn, 5)
  return Buffer.concat([head, createHmac('sha256', key).update('listen').update(head).digest().subarray(0, TAG)])
}
export const deafMessage = (listening: number) => numbered(27, listening)

/** Its layout is the same in every version. */
const readHello = (data: Buffer): FromScreen | null => {
  if (data.length < 7 || data[1] < OLDEST) return null
  const idEnd = 7 + data[6]
  if (data.length <= idEnd) return null
  const firmwareEnd = idEnd + 1 + data[idEnd]
  if (data.length !== firmwareEnd + 64) return null
  return {
    kind: 'hello',
    speaks: data[1],
    session: data.readUInt32LE(2),
    id: data.toString('utf8', 7, idEnd),
    firmware: data.toString('utf8', idEnd + 1, firmwareEnd),
    nonce: data.subarray(firmwareEnd, firmwareEnd + 32),
    mac: data.subarray(firmwareEnd + 32),
  }
}

const readTouch = (data: Buffer, size: Size): FromScreen | null => {
  if (data.length < 2 || data[1] > MOST_FINGERS || data.length !== 2 + data[1] * 6) return null
  const fingers = Array.from({ length: data[1] }, (_, i) => {
    const at = 2 + i * 6
    return { id: data[at], x: data.readUInt16LE(at + 1), y: data.readUInt16LE(at + 3), size: data[at + 5] }
  })
  return fingers.every(({ x, y }) => x < size.width && y < size.height) ? { kind: 'touch', fingers } : null
}

const readButton = (data: Buffer): FromScreen | null => {
  const which = (['left', 'right', 'green'] as const)[data[1]]
  return which ? { kind: 'button', which } : null
}

const readReadBack = (data: Buffer, size: Size): FromScreen | null => {
  if (data.length < 9) return null
  const [x, y, width, height] = [1, 3, 5, 7].map((at) => data.readUInt16LE(at))
  const fits = x % 8 === 0 && width % 8 === 0 && x + width <= size.width && y + height <= size.height
  return fits && data.length === 9 + width / 8 * height ? { kind: 'read', x, y, width, height, pixels: data.subarray(9) } : null
}

const readBattery = (data: Buffer): FromScreen | null => {
  const power = POWERS[data[1]]
  return power && data.length === 4 ? { kind: 'battery', power, volts: power === 'none' ? null : data.readUInt16LE(2) / 1000 } : null
}

const readKept = (data: Buffer): FromScreen | null => {
  const outcome = OUTCOMES[data[1]]
  return outcome && data.length === 16 ? { kind: 'charger', outcome, limit: data.readUInt16LE(2) / 1000, found: data.toString('hex', 4, 10), now: data.toString('hex', 10) } : null
}

const readVerdict = (data: Buffer): FromScreen | null => {
  const verdict = VERDICTS[data[1]]
  return verdict && data.length === 2 ? { kind: 'update', verdict } : null
}

const readGlass = (data: Buffer): FromScreen | null => {
  const below = (['same', 'white', 'page'] as const)[data[2]]
  if (!below || data.length !== 12 + data[11] * 8) return null
  const drew = Array.from({ length: data[11] }, (_, i) => {
    const [x, y, width, height] = [0, 2, 4, 6].map((at) => data.readUInt16LE(12 + i * 8 + at))
    return { x, y, width, height }
  })
  return { kind: 'glass', canStore: data[1] === 1, below, name: data.subarray(3, 11), drew }
}

const readClock = (data: Buffer): FromScreen | null => {
  if (data.length !== 13) return null
  const [setFor, celsius] = [data.readUInt32LE(7), data.readInt16LE(11)]
  return { kind: 'clock', shows: data.readUInt32LE(1) * 1000 + data.readUInt16LE(5), setFor: setFor === 0xffffffff ? null : setFor, celsius: celsius === -32768 ? null : celsius / 100 }
}

const readSound = (data: Buffer): FromScreen | null => {
  const bytes = data.length - SOUND_HEAD - TAG
  if (bytes < 0 || bytes % 2 || bytes > MOST_SAMPLES * 2) return null
  return { kind: 'sound', listening: data.readUInt32LE(1), count: data.readUInt32LE(5), head: data.subarray(0, SOUND_HEAD), sealed: data.subarray(SOUND_HEAD) }
}

/** Null when the message is broken. Until the hello nobody knows the size, so nothing with a place is read. */
export const read = (data: Buffer, size: Size = { width: 0, height: 0 }): FromScreen | null => {
  switch (data[0]) {
    case undefined: return null
    case 2: return readHello(data)
    case 5: return data.length === 5 ? { kind: 'done', number: data.readUInt32LE(1) } : null
    case 6: return readTouch(data, size)
    case 7: return data.length === 2 ? readButton(data) : null
    case 8: return data.length === 14
      ? { kind: 'status', uptime: data.readUInt32LE(1), free: data.readUInt32LE(5), lowestFree: data.readUInt32LE(9), wifi: data.readInt8(13) }
      : null
    case 10: return readReadBack(data, size)
    case 12: return readBattery(data)
    case 15: return data.length === 5 ? { kind: 'wants', at: data.readUInt32LE(1) } : null
    case 16: return readVerdict(data)
    case 17: return data.length < 12 ? null : readGlass(data)
    case 18: return data.length === 7 ? { kind: 'wantsPage', at: data.readUInt32LE(1), count: data.readUInt16LE(5) } : null
    case 19: return readClock(data)
    case 20: return data.length === 5 ? { kind: 'air', celsius: data.readInt16LE(1) / 100, humidity: data.readUInt16LE(3) / 100 } : null
    case 21: return data.length > 1 && data.length <= 33 ? { kind: 'wifi', name: data.toString('utf8', 1) } : null
    case 22: return data.length === 1 ? { kind: 'ears' } : null
    case 23: return readSound(data)
    case 24: return readKept(data)
    default: return { kind: 'unknown' }
  }
}
