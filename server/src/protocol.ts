import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import lz4 from 'lz4-napi'
import { HEIGHT, WIDTH } from './areas.ts'
import type { Sending } from './areas.ts'

const VERSION = 1

export type Touch = { kind: 'touch', phase: 'down' | 'move' | 'up', fingers: number, x: number, y: number }
export type Button = { kind: 'button', which: 'left' | 'right' | 'green' }
export type FromScreen =
  | { kind: 'hello', id: string, firmware: string, nonce: Buffer, mac: Buffer }
  | { kind: 'done', number: number }
  | Touch
  | Button
  | { kind: 'status', uptime: number, free: number, lowestFree: number, wifi: number }

export const newNonce = () => randomBytes(32)

export const macOf = (from: 'screen' | 'server', key: Buffer, first: Buffer, second: Buffer) =>
  createHmac('sha256', key).update(from).update(first).update(second).digest()

/** Did this hello come from someone who has the key? */
export const isGenuine = (key: Buffer, challenged: Buffer, hello: { nonce: Buffer, mac: Buffer }) =>
  timingSafeEqual(hello.mac, macOf('screen', key, challenged, hello.nonce))

export const challenge = (nonce: Buffer) => Buffer.concat([Buffer.of(1, VERSION), nonce])

export const welcome = (key: Buffer, challenged: Buffer, nonce: Buffer) =>
  Buffer.concat([Buffer.of(3), macOf('server', key, nonce, challenged)])

export const areaMessage = ({ number, x, y, width, height, clean, pixels }: Sending) => {
  const packed = lz4.compressSync(pixels).subarray(4)
  const isSmaller = packed.length < pixels.length
  const head = Buffer.alloc(15)
  head.writeUInt8(4, 0)
  head.writeUInt32LE(number, 1);
  [x, y, width, height].forEach((value, i) => head.writeUInt16LE(value, 5 + i * 2))
  head.writeUInt8(clean ? 1 : 0, 13)
  head.writeUInt8(isSmaller ? 1 : 0, 14)
  return Buffer.concat([head, isSmaller ? packed : pixels])
}

const readHello = (data: Buffer): FromScreen | null => {
  if (data.length < 3 || data[1] !== VERSION) return null
  const idEnd = 3 + data[2]
  if (data.length <= idEnd) return null
  const firmwareEnd = idEnd + 1 + data[idEnd]
  if (data.length !== firmwareEnd + 64) return null
  return {
    kind: 'hello',
    id: data.toString('utf8', 3, idEnd),
    firmware: data.toString('utf8', idEnd + 1, firmwareEnd),
    nonce: data.subarray(firmwareEnd, firmwareEnd + 32),
    mac: data.subarray(firmwareEnd + 32),
  }
}

const readTouch = (data: Buffer): FromScreen | null => {
  const phase = (['down', 'move', 'up'] as const)[data[1]]
  const [x, y] = [data.readUInt16LE(3), data.readUInt16LE(5)]
  return phase && x < WIDTH && y < HEIGHT ? { kind: 'touch', phase, fingers: data[2], x, y } : null
}

const readButton = (data: Buffer): FromScreen | null => {
  const which = (['left', 'right', 'green'] as const)[data[1]]
  return which ? { kind: 'button', which } : null
}

/** Null when the message is broken or not part of this version. */
export const read = (data: Buffer): FromScreen | null => {
  if (data[0] === 2) return readHello(data)
  if (data[0] === 5 && data.length === 5) return { kind: 'done', number: data.readUInt32LE(1) }
  if (data[0] === 6 && data.length === 7) return readTouch(data)
  if (data[0] === 7 && data.length === 2) return readButton(data)
  if (data[0] === 8 && data.length === 14) {
    return { kind: 'status', uptime: data.readUInt32LE(1), free: data.readUInt32LE(5), lowestFree: data.readUInt32LE(9), wifi: data.readInt8(13) }
  }
  return null
}
