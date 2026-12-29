import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import { macOf } from '../server/src/protocol.ts'
import { fromServer } from './aplat.ts'
import type { Aplat } from './aplat.ts'

const { WebSocket } = fromServer('ws')
const lz4 = fromServer('lz4-napi')

/** A reTerminal E1003, which has a bit for each pixel, 1 for white. */
export const [WIDTH, HEIGHT] = [1872, 1404]
const ROW = WIDTH / 8
/** The version of `protocol/`. */
const SPEAKS = 8
/** A screen that lost its server looks for it all the time. */
const PAUSE = 50

export type Area = { x: number, y: number, width: number, height: number }
export type Picture = Buffer
type Hears = (data: Buffer) => readonly Buffer[]

const rowsOf = ({ x, y, width, height }: Area) => Array.from({ length: height }, (_, i) => ({ from: (y + i) * ROW + x / 8, count: width / 8 }))
export const cutOut = (picture: Picture, area: Area) => Buffer.concat(rowsOf(area).map(({ from, count }) => picture.subarray(from, from + count)))
export const isWhite = (picture: Picture) => picture.every((byte) => byte === 0xff)
const paste = (picture: Picture, area: Area, pixels: Buffer) => {
  const next = Buffer.from(picture)
  rowsOf(area).forEach(({ from, count }, i) => pixels.copy(next, from, i * count, (i + 1) * count))
  return next
}

/** The pixels of a PNG as the server makes them: one piece, without filters. */
export const pixelsOf = (png: Buffer) => {
  const start = png.indexOf('IDAT') + 4
  const [height, rows] = [png.readUInt32BE(20), inflateSync(png.subarray(start, start + png.readUInt32BE(start - 8)))]
  const row = rows.length / height
  return Buffer.concat(Array.from({ length: height }, (_, y) => rows.subarray(y * row + 1, (y + 1) * row)))
}

const numbered = (kind: number, number: number) => {
  const message = Buffer.of(kind, 0, 0, 0, 0)
  message.writeUInt32LE(number, 1)
  return message
}
const touchOf = (fingers: readonly { x: number, y: number }[]) => Buffer.concat([Buffer.of(6, fingers.length), ...fingers.map(({ x, y }, id) => {
  const finger = Buffer.of(id, 0, 0, 0, 0, 20)
  finger.writeUInt16LE(x, 1)
  finger.writeUInt16LE(y, 3)
  return finger
})])

/** A screen on the wall, which has only its id, its key and what is on its glass. When the server is gone it comes back by itself. */
export const openScreen = ({ news, until, says, lines, get, port }: Aplat, { id, key }: { id: string, key: string }, { firmware = 'e2e', hears = () => [] }: { firmware?: string, hears?: Hears } = {}) => {
  const secret = Buffer.from(key, 'hex')
  let glass: Picture = Buffer.alloc(ROW * HEIGHT, 0xff)
  /** What is loaded and not shown yet. */
  let chip = glass
  let session = 0
  let socket: InstanceType<typeof WebSocket>
  let isLeft = false
  let connections = 0
  let changes = 0
  let runs = firmware
  let coming: NodeJS.Timeout

  const become = (next: Picture) => {
    if (!next.equals(glass)) changes += 1
    glass = next
  }
  const connect = () => {
    const mine = randomBytes(32)
    let theirs: Buffer
    const current = socket = new WebSocket(`ws://127.0.0.1:${port}/screen`)
    const answer = (data: Buffer): readonly Buffer[] => {
      if (data[0] === 1) {
        theirs = data.subarray(2)
        return [Buffer.concat([Buffer.of(2, SPEAKS), numbered(0, session).subarray(1), Buffer.of(id.length), Buffer.from(id), Buffer.of(runs.length), Buffer.from(runs), mine, macOf('screen', secret, theirs, mine)])]
      }
      if (data[0] === 3) {
        assert.ok(data.subarray(5).equals(macOf('server', secret, mine, theirs)), 'the server proves that it has the key')
        session = data.readUInt32LE(1)
        connections += 1
        return [Buffer.of(17, 0, connections === 1 ? 1 : 0, ...Array(9).fill(0))]
      }
      const area = () => ({ x: data.readUInt16LE(5), y: data.readUInt16LE(7), width: data.readUInt16LE(9), height: data.readUInt16LE(11) })
      const done = numbered(5, data.length < 5 ? 0 : data.readUInt32LE(1))
      if (data[0] === 4) {
        const { width, height } = area()
        const pixels = data[14] ? lz4.uncompressSync(Buffer.concat([numbered(0, width / 8 * height).subarray(1), data.subarray(15)])) : data.subarray(15)
        chip = paste(chip, area(), pixels)
        if (!data[13]) become(paste(glass, area(), pixels))
        return [done]
      }
      if (data[0] === 11) {
        become(paste(glass, area(), cutOut(chip, area())))
        return [done]
      }
      return data[0] === 25 ? [done] : hears(data)
    }
    current.on('message', (data: Buffer) => {
      for (const one of answer(data)) current.send(one)
      news.tell()
    })
    current.on('error', () => {})
    current.on('close', () => {
      news.tell()
      if (!isLeft) coming = setTimeout(connect, PAUSE)
    })
  }
  connect()

  const send = (message: Buffer) => socket.send(message)
  const page = async () => pixelsOf(Buffer.from(await (await get(`screens/${id}/page.png`)).arrayBuffer()))
  /** Just after another page came Aplat ignores a finger, that was on its way to the page before. Who taps again is heard. */
  const tap = async (x: number, y: number): Promise<void> => {
    const from = lines()
    send(touchOf([{ x, y }]))
    send(touchOf([]))
    const [, became] = await says(new RegExp(`${id}: Touch: (.+?)\\. `), from)
    if (became === 'ignored, too soon') return tap(x, y)
    assert.equal(became, 'tap')
  }
  return {
    id, send, tap,
    press: (button: 'left' | 'right' | 'green') => send(Buffer.of(7, ['left', 'right', 'green'].indexOf(button))),
    glass: () => glass,
    /** How often it was let in. */
    connections: () => connections,
    /** How often something else came on the glass. */
    changes: () => changes,
    /** With another firmware. What is on the glass stays there. */
    startAgain: (next: string) => {
      runs = next
      session = 0
      socket.terminate()
    },
    /** Ends when the glass has exactly the page that is open now, and `isIt` says that this is the right one. Gives the glass. */
    shows: (what: string, isIt: (glass: Picture) => boolean | Promise<boolean>) => until(`${id} shows ${what}`, async () => {
      const now = glass
      return await isIt(now) && now.equals(await page().catch(() => Buffer.alloc(0))) && now
    }),
    [Symbol.dispose]: () => {
      isLeft = true
      clearTimeout(coming)
      socket.terminate()
    },
  }
}

/** Adds a screen with this name and hangs it on the wall. The key goes the way of the installer. */
export const addScreen = async (aplat: Aplat, name: string, options?: Parameters<typeof openScreen>[2]) => {
  const { id } = await aplat.ask('screens', { name, model: 'reterminal-e1003' })
  const { given } = await aplat.ask(`screens/${id}/installer`, {})
  return openScreen(aplat, given, options)
}
