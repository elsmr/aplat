import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import lz4 from 'lz4-napi'
import type { Area, Sending, Showing } from './areas.ts'
import { POWERS } from './battery.ts'
import type { Reading } from './battery.ts'
import type { Size } from './panels/panel.ts'
import type { Finger } from './touch.ts'

const VERSION = 3
const MOST_FINGERS = 5
const LOOKS = { plain: 0, refresh: 1, flash: 2 }

/** All fingers that are on the screen now. */
export type Touch = { kind: 'touch', fingers: Finger[] }
export type Button = { kind: 'button', which: 'left' | 'right' | 'green' }
export type ReadBack = Area & { kind: 'read', pixels: Buffer }
export type FromScreen =
  | { kind: 'hello', session: number, id: string, firmware: string, nonce: Buffer, mac: Buffer }
  | { kind: 'done', number: number }
  | Touch
  | Button
  | ReadBack
  | { kind: 'status', uptime: number, free: number, lowestFree: number, wifi: number }
  | Reading & { kind: 'battery' }

export const newNonce = () => randomBytes(32)

export const macOf = (from: 'screen' | 'server', key: Buffer, first: Buffer, second: Buffer) =>
  createHmac('sha256', key).update(from).update(first).update(second).digest()

/** Did this hello come from someone who has the key? */
export const isGenuine = (key: Buffer, challenged: Buffer, hello: { nonce: Buffer, mac: Buffer }) =>
  timingSafeEqual(hello.mac, macOf('screen', key, challenged, hello.nonce))

export const challenge = (nonce: Buffer) => Buffer.concat([Buffer.of(1, VERSION), nonce])

export const welcome = (session: number, key: Buffer, challenged: Buffer, nonce: Buffer) => {
  const head = Buffer.of(3, 0, 0, 0, 0)
  head.writeUInt32LE(session, 1)
  return Buffer.concat([head, macOf('server', key, nonce, challenged)])
}

export const areaMessage = ({ number, x, y, width, height, waits, pixels }: Sending) => {
  const packed = lz4.compressSync(pixels).subarray(4)
  const isSmaller = packed.length < pixels.length
  const head = Buffer.alloc(15)
  head.writeUInt8(4, 0)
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

const readHello = (data: Buffer): FromScreen | null => {
  if (data.length < 7 || data[1] !== VERSION) return null
  const idEnd = 7 + data[6]
  if (data.length <= idEnd) return null
  const firmwareEnd = idEnd + 1 + data[idEnd]
  if (data.length !== firmwareEnd + 64) return null
  return {
    kind: 'hello',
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

/** Comes in a pong, because older servers refuse a message that they do not know. */
const readBattery = (data: Buffer): FromScreen | null => {
  const power = POWERS[data[1]]
  return power && data.length === 4 ? { kind: 'battery', power, volts: power === 'none' ? null : data.readUInt16LE(2) / 1000 } : null
}

/** Null when the message is broken or not part of this version. Until the hello nobody knows the size, so nothing with a place is read. */
export const read = (data: Buffer, size: Size = { width: 0, height: 0 }): FromScreen | null => {
  if (data[0] === 2) return readHello(data)
  if (data[0] === 5 && data.length === 5) return { kind: 'done', number: data.readUInt32LE(1) }
  if (data[0] === 6) return readTouch(data, size)
  if (data[0] === 7 && data.length === 2) return readButton(data)
  if (data[0] === 10) return readReadBack(data, size)
  if (data[0] === 12) return readBattery(data)
  if (data[0] === 8 && data.length === 14) {
    return { kind: 'status', uptime: data.readUInt32LE(1), free: data.readUInt32LE(5), lowestFree: data.readUInt32LE(9), wifi: data.readInt8(13) }
  }
  return null
}
