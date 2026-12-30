import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import lz4 from 'lz4-napi'
import { panels } from '@elsmr/aplat-dashboard/panel'
import { areaMessage, challenge, clickMessage, deafMessage, hangsMessage, isGenuine, keepMessage, listenMessage, macOf, newNonce, offerMessage, oldTimeMessage, pagePartMessage, partMessage, read as readFor, readBackMessage, runsMessage, showMessage, soundMessage, ticksMessage, timeMessage, welcome } from '../src/protocol.ts'

const PANEL = panels['reterminal-e1003']
const read = (data: Buffer) => readFor(data, PANEL)
const key = randomBytes(32)
const hello = (id: string, firmware: string, nonce: Buffer, mac: Buffer, speaks = 3) =>
  Buffer.concat([Buffer.of(2, speaks, 7, 0, 0, 1, Buffer.byteLength(id)), Buffer.from(id), Buffer.of(Buffer.byteLength(firmware)), Buffer.from(firmware), nonce, mac])

test('a hello is genuine only with the right key and the right challenge', () => {
  const [theirs, mine] = [newNonce(), newNonce()]
  const said = read(hello('kitchen', 'v1 ü', mine, macOf('screen', key, theirs, mine)))
  assert.ok(said?.kind === 'hello')
  assert.deepEqual([said.session, said.id, said.firmware], [0x01000007, 'kitchen', 'v1 ü'])
  assert.ok(isGenuine(key, theirs, said))
  assert.ok(!isGenuine(randomBytes(32), theirs, said))
  assert.ok(!isGenuine(key, newNonce(), said))
})

test('a screen may speak the version before, this one or a newer one', () => {
  const speaks = (version: number) => {
    const said = read(hello('hall', 'v1', newNonce(), newNonce(), version))
    return said?.kind === 'hello' ? said.speaks : null
  }
  assert.deepEqual([2, 3, 4, 5, 255].map(speaks), [null, 3, 4, 5, 255])
})

test('an unknown message is not a broken one', () => {
  for (const bytes of [[1], [9, 1, 2], [99], [255, 0]]) assert.deepEqual(read(Buffer.from(bytes)), { kind: 'unknown' })
  assert.equal(read(Buffer.alloc(0)), null)
})

test('a new version is offered, sent in parts and judged', () => {
  assert.deepEqual([...offerMessage(Buffer.of(7, 8))], [13, 7, 8])
  assert.deepEqual([...partMessage(4096, Buffer.of(7, 8))], [14, 0, 16, 0, 0, 7, 8])
  assert.deepEqual(read(Buffer.of(15, 0, 16, 0, 0)), { kind: 'wants', at: 4096 })
  assert.deepEqual([0, 1, 7].map((code) => read(Buffer.of(16, code))), ['on trial', 'passed', 'not written'].map((verdict) => ({ kind: 'update', verdict })))
  for (const broken of [[15], [15, 0, 0, 0], [16], [16, 8], [16, 1, 0]]) assert.equal(read(Buffer.from(broken)), null)
})

test('a screen tells the air, and hears how to click and what to play', () => {
  assert.deepEqual(read(Buffer.from('\x15Home')), { kind: 'wifi', name: 'Home' })
  assert.deepEqual([read(Buffer.of(21)), read(Buffer.alloc(34, 21))], [null, null])
  assert.deepEqual(read(Buffer.of(20, 106, 255, 198, 17)), { kind: 'air', celsius: -1.5, humidity: 45.5 })
  assert.equal(read(Buffer.of(20, 1)), null)
  const kept = [24, 1, 16, 15, 0x1a, 0xa2, 0x58, 0x9f, 0x24, 0, 0x1a, 0x88, 1, 0x8f, 0x24, 8]
  assert.deepEqual(read(Buffer.from(kept)), { kind: 'charger', outcome: 'written', limit: 3.856, found: '1aa2589f2400', now: '1a88018f2408' })
  for (const broken of [kept.slice(1), kept.slice(0, 15), [24, 3, ...kept.slice(2)]]) assert.notEqual(read(Buffer.from(broken))?.kind, 'charger')
  assert.deepEqual([clickMessage(3), soundMessage('bell'), soundMessage('timer')].map((message) => [...message]), [[23, 3], [24, 1], [24, 2]])
  assert.deepEqual([...hangsMessage(270)], [29, 3])
})

test('challenge and welcome have the layout of the protocol', () => {
  const [theirs, mine] = [newNonce(), newNonce()]
  assert.deepEqual(challenge(theirs), Buffer.concat([Buffer.of(1, 3), theirs]))
  assert.deepEqual(welcome(0x01000007, key, theirs, mine), Buffer.concat([Buffer.of(3, 7, 0, 0, 1), macOf('server', key, mine, theirs)]))
})

test('an area is packed when that is smaller', () => {
  const area = { kind: 'area' as const, number: 0x01020304, x: 16, y: 5, width: 1856, height: 128, waits: true }
  const plain = Buffer.alloc(232 * 128, 0xff)
  const message = areaMessage({ ...area, pixels: plain })
  assert.deepEqual([...message.subarray(0, 15)], [4, 4, 3, 2, 1, 16, 0, 5, 0, 64, 7, 128, 0, 1, 1])
  const size = Buffer.alloc(4)
  size.writeUInt32LE(plain.length)
  assert.deepEqual(lz4.uncompressSync(Buffer.concat([size, message.subarray(15)])), plain)
  const noise = randomBytes(232 * 128)
  assert.deepEqual(areaMessage({ ...area, waits: false, pixels: noise }).subarray(13), Buffer.concat([Buffer.of(0, 0), noise]))
})

test('show has the layout of the protocol', () => {
  const message = showMessage({ kind: 'show', number: 5, x: 16, y: 3, width: 1856, height: 1401, look: 'flash' })
  assert.deepEqual([...message], [11, 5, 0, 0, 0, 16, 0, 3, 0, 64, 7, 121, 5, 2])
})

test('touch, button, done and status are read', () => {
  assert.deepEqual(read(Buffer.of(5, 1, 0, 0, 0x80)), { kind: 'done', number: 0x80000001 })
  assert.deepEqual(read(Buffer.of(6, 0)), { kind: 'touch', fingers: [] })
  assert.deepEqual(read(Buffer.of(6, 2, 0, 0x4f, 7, 0x7b, 5, 255, 3, 1, 0, 2, 0, 20)), { kind: 'touch', fingers: [{ id: 0, x: 1871, y: 1403, size: 255 }, { id: 3, x: 1, y: 2, size: 20 }] })
  assert.deepEqual(read(Buffer.of(7, 2)), { kind: 'button', which: 'green' })
  assert.deepEqual(read(Buffer.of(8, 60, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0xc4)), { kind: 'status', uptime: 60, free: 256, lowestFree: 65536, wifi: -60 })
})

test('the battery is read', () => {
  assert.deepEqual(read(Buffer.of(12, 3, 172, 15)), { kind: 'battery', power: 'charging', volts: 4.012 })
  assert.deepEqual(read(Buffer.of(12, 0, 0, 0)), { kind: 'battery', power: 'none', volts: null })
  assert.deepEqual(read(Buffer.of(19, 1, 0, 0, 0, 244, 1, 16, 14, 0, 0, 106, 255)), { kind: 'clock', shows: 1500, setFor: 3600, celsius: -1.5 })
  assert.deepEqual(read(Buffer.of(19, 1, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 128)), { kind: 'clock', shows: 1000, setFor: null, celsius: null })
  assert.equal(read(Buffer.of(19, 1, 0, 0)), null)
  for (const broken of [[12], [12, 5, 172, 15], [12, 3, 172], [12, 3, 172, 15, 0]]) assert.equal(read(Buffer.from(broken)), null)
})

test('a strip is asked for and read back', () => {
  const strip = { x: 16, y: 1280, width: 32, height: 2 }
  assert.deepEqual([...readBackMessage(strip)], [9, 16, 0, 0, 5, 32, 0, 2, 0])
  const answer = Buffer.concat([Buffer.of(10), readBackMessage(strip).subarray(1), Buffer.from('12345678')])
  assert.deepEqual(read(answer), { kind: 'read', ...strip, pixels: Buffer.from('12345678') })
  assert.equal(read(answer.subarray(0, -1)), null)
  assert.equal(read(Buffer.of(10, 0, 0, 0x7c, 5, 16, 0, 1, 0, 0, 0)), null)
})

test('what lies outside the screen is refused, and before the hello every place is', () => {
  const [touch, strip] = [Buffer.of(6, 1, 0, 0x1f, 3, 0xdf, 1, 20), Buffer.of(10, 0x18, 3, 0xdf, 1, 8, 0, 1, 0, 0)]
  for (const data of [touch, strip]) {
    assert.ok(readFor(data, panels.trmnl))
    assert.equal(readFor(data, { width: 792, height: 480 }), null)
    assert.equal(readFor(data, { width: 800, height: 479 }), null)
    assert.equal(readFor(data), null)
  }
})

test('broken messages are refused', () => {
  const whole = hello('kitchen', 'v1', randomBytes(32), randomBytes(32))
  for (let length = 0; length < whole.length; length++) assert.equal(read(whole.subarray(0, length)), null)
  const broken = [[], [5, 1, 0, 0], [6], [6, 0, 0], [6, 1, 0, 0, 0, 0, 0], [6, 2, 0, 0, 0, 0, 0, 0], [6, 1, 0, 0x50, 7, 0, 0, 0], [6, 1, 0, 0, 0, 0x7c, 5, 0], [6, 6, ...Array(36).fill(0)], [7, 3], [7], [8, 0]]
  for (const bytes of [...broken.map((list) => Buffer.from(list)), Buffer.concat([whole, Buffer.of(0)]), Buffer.concat([Buffer.of(2, 2), whole.subarray(2)])]) assert.equal(read(bytes), null)
})

/** Each by its name, see `protocol/tests/messages.txt`. */
const examples = new Map(readFileSync(new URL('../../protocol/tests/messages.txt', import.meta.url), 'utf8').split('\n').filter((line) => line && !line.startsWith('#')).map((line) => {
  const [name, ...bytes] = line.split(' ')
  return [name, Buffer.from(bytes.join(''), 'hex')]
}))

test('the server reads and writes the examples that the screen writes and reads', () => {
  const [shared, server, screen] = [1, 2, 3].map((byte) => Buffer.alloc(32, byte))
  const [name, area] = [Buffer.of(1, 2, 3, 4, 5, 6, 7, 8), { x: 16, y: 3, width: 32, height: 1 }]
  const zone = { minutes: 60, changesAt: 1_806_195_600, minutesAfter: 120 }
  const read: Record<string, object> = {
    hello: { kind: 'hello', speaks: 8, session: 7, id: 'hall', firmware: '0.1', nonce: screen, mac: macOf('screen', shared, server, screen) },
    done: { kind: 'done', number: 258 },
    touch: { kind: 'touch', fingers: [{ id: 3, x: 258, y: 1286, size: 40 }, { id: 1, x: 772, y: 1286, size: 40 }] },
    button: { kind: 'button', which: 'green' },
    status: { kind: 'status', uptime: 1, free: 2, lowestFree: 3, wifi: -60 },
    read: { kind: 'read', ...area, pixels: Buffer.of(9, 8, 7, 6) },
    battery: { kind: 'battery', power: 'charging', volts: 4.012 },
    wants: { kind: 'wants', at: 4096 },
    update: { kind: 'update', verdict: 'not written' },
    glass: { kind: 'glass', canStore: true, below: 'page', name, drew: [area] },
    'wants-page': { kind: 'wantsPage', at: 4048, count: 9 },
    clock: { kind: 'clock', shows: 1500, setFor: 3600, celsius: -1.5 },
    air: { kind: 'air', celsius: -1.5, humidity: 45.5 },
    wifi: { kind: 'wifi', name: 'Home' },
    microphone: { kind: 'ears' },
    charger: { kind: 'charger', outcome: 'written', limit: 3.856, found: '010203040506', now: '0708090a0b0c' },
  }
  const written: Record<string, Buffer> = {
    challenge: challenge(server),
    welcome: welcome(7, shared, server, screen),
    area: areaMessage({ kind: 'area', number: 9, ...area, waits: true, pixels: Buffer.of(1, 2, 3, 4) }),
    'packed-area': areaMessage({ kind: 'area', number: 9, ...area, height: 128, waits: false, pixels: Buffer.alloc(512, 255) }),
    grays: areaMessage({ kind: 'greys', number: 9, ...area, waits: true, pixels: Buffer.of(1, 2, 3, 4, 5, 6, 7, 8) }),
    show: showMessage({ kind: 'show', number: 9, ...area, look: 'flash' }),
    'read-back': readBackMessage(area),
    offer: offerMessage(Buffer.alloc(136, 5)),
    part: partMessage(4096, Buffer.of(7, 8)),
    keep: keepMessage(2, name, 258),
    'page-part': pagePartMessage(4096, Buffer.of(7, 8)),
    time: timeMessage(new Date(1_798_379_126_250), zone),
    'old-time': oldTimeMessage(new Date(1_798_379_126_250), zone),
    runs: runsMessage(name),
    click: clickMessage(3),
    sound: soundMessage('timer'),
    hangs: hangsMessage(270),
    ticks: ticksMessage([[20, 2, 14], [12, 2, 2]]),
    listen: listenMessage(shared, 5, 6),
    enough: deafMessage(5),
  }
  for (const [one, expected] of Object.entries(read)) assert.deepEqual(readFor(examples.get(one)!, PANEL), expected, one)
  for (const [one, expected] of Object.entries(written)) assert.equal(examples.get(one)?.toString('hex'), expected.toString('hex'), one)
  assert.deepEqual([...examples.keys()].toSorted(), Object.keys({ ...read, ...written }).toSorted(), 'every example is tested')
})
