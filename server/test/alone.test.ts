import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { withLine, withLowBattery } from '../src/alone/line.ts'
import { openKeeper } from '../src/alone/keeper.ts'
import { findTouches } from '../src/alone/marks.js'
import { nameOf, pack, sameTouches, signsOf, zoneAt } from '../src/alone/pack.ts'
import type { Size } from '@elsmr/eink-devices'
import type { Mark, Own, Packed } from '../src/alone/pack.ts'
import { follow, wordsOf } from '../src/alone/drift.ts'
import { isRight, isStillThere, textAt, withoutDigits } from '../src/alone/own.ts'
import { blank, cutOut, foundAgain, newInk, paste, plan, wholePage } from '../src/areas.ts'
import type { Ink } from '../src/areas.ts'
import { panels } from '@elsmr/aplat-dashboard/panel'
import { pictureOnGlass } from '../src/screens/turned.ts'
import { read, timeMessage } from '../src/protocol.ts'

process.env.TZ = 'Europe/Berlin'

const PANEL = panels['reterminal-e1003']
const NOW = Date.UTC(2026, 11, 27, 13, 45, 26)
const black = (width: number, height: number) => Buffer.alloc(width / 8 * height)

/** A white page with a black box, a clock whose sign n has n + 1 black columns, and words that are over at midnight. */
const page = (PANEL: Size = panels['reterminal-e1003']) => {
  const font = { fontFamily: 'Pretend' }
  const signs = signsOf(Array.from({ length: 11 }, (_, sign) => {
    const row = Buffer.alloc(3)
    row.writeUIntBE(0xffffff ^ ((1 << sign + 1) - 1) << (20 - sign), 0, 3)
    return { width: 24, height: 40, pixels: Buffer.concat(Array(40).fill(row)) }
  }), 3)
  const places = [0, 1, 2, 3, 4].map((i) => ({ x: 200.4 + i * 20, y: 99.7, width: 20, height: 40 }))
  const marks: Mark[] = [
    { kind: 'clock', said: '14:45', moment: 0, places, font, size: 30, spacing: -1 },
    { kind: 'until', moment: Date.UTC(2026, 11, 27, 23) / 1000, places: [{ x: 640, y: 320, width: 64, height: 32 }], spacing: 0 },
  ]
  const words = paste(PANEL, blank(PANEL), { x: 656, y: 330, width: 32, height: 8 }, black(32, 8))
  const picture = paste(PANEL, paste(PANEL, words, { x: 208, y: 110, width: 80, height: 20 }, black(80, 20)), { x: 800, y: 800, width: 160, height: 160 }, black(160, 160))
  const touches = [{ x: 112, y: 1092, width: 1400, height: 196, says: 'x'.repeat(40) }, { x: 112, y: 1092, width: 280, height: 196, says: 'Cooking did not start' }]
  return { picture, marks, signs: [signs, null], touches }
}

test('a clock takes no more rows than its digits, so words close below it stay whole', () => {
  const { marks, touches } = page()
  const ink = Buffer.concat([Buffer.alloc(3 * 10, 0xff), Buffer.alloc(3 * 15), Buffer.alloc(3 * 15, 0xff)])
  const signs = signsOf(Array.from({ length: 11 }, () => ({ width: 24, height: 40, pixels: ink })), 3)
  assert.deepEqual([signs.top, signs.height], [8, 19])
  const words = { x: 208, y: 130, width: 80, height: 8 }
  const picture = paste(PANEL, blank(PANEL), words, black(80, 8))
  assert.ok(pack(PANEL, picture, marks.slice(0, 1), [signs], touches, true)!.picture!.equals(picture))
})

test('a screen can read the page that the server packs', () => {
  const { picture, marks, signs, touches } = page()
  const packed = pack(PANEL, picture, marks, signs, touches, true)!
  assert.ok(packed.bytes.equals(readFileSync(new URL('../../protocol/tests/page.bin', import.meta.url))), 'the same as in protocol/tests/alone.rs')
  assert.ok(packed.name.equals(nameOf(packed.bytes)))
  const withoutClock = paste(PANEL, picture, { x: 208, y: 110, width: 80, height: 20 }, Buffer.alloc(200, 0xff))
  assert.ok(packed.picture!.equals(withoutClock), 'without a sure time there is no clock')
  const parts = pack(PANEL, picture, marks, signs, touches, false)!
  assert.ok(packed.bytes.subarray(-parts.bytes.length).equals(parts.bytes))
  assert.equal(pack(PANEL, picture, [], [], [], false), null)
})

test('a page that hangs upright is packed as it is on the glass', () => {
  const upright = { width: 1400, height: 1872 }
  const { picture, marks, signs, touches } = page(upright)
  const onGlass = (one: Buffer) => pictureOnGlass(upright, 90, PANEL, one)
  const packed = pack(PANEL, onGlass(picture), marks, signs, touches.slice(1), true, { page: upright, turn: 90 })!
  assert.ok(packed.bytes.equals(readFileSync(new URL('../../protocol/tests/upright.bin', import.meta.url))), 'the same as in protocol/tests/alone.rs')
  assert.ok(packed.picture!.equals(onGlass(paste(upright, picture, { x: 208, y: 110, width: 80, height: 20 }, Buffer.alloc(200, 0xff)))))
  const { own } = pack(PANEL, onGlass(picture), marks, signs, touches.slice(1), false, { page: upright, turn: 90 })!
  assert.ok(isStillThere(own!, marks) && isRight(own!, NOW))
  assert.ok(withoutDigits(PANEL, own!, onGlass(picture), NOW)!.equals(packed.picture!))
  for (const turn of [180, 270] as const) assert.ok(pack(PANEL, pictureOnGlass(turn === 180 ? PANEL : upright, turn, PANEL, page(turn === 180 ? PANEL : upright).picture), marks, signs, [], true, { page: turn === 180 ? PANEL : upright, turn }))
})

test('a page with buttons and without a clock is worth telling, and the screen draws nothing of it', () => {
  const { picture, touches } = page()
  const buttons = pack(PANEL, picture, [], [], touches.slice(1), false)!
  assert.deepEqual([...buttons.bytes.subarray(0, 14)], [31, 0, 3, 112, 0, 0x44, 4, 24, 1, 196, 0, 21, 67, 111])
  assert.ok(withoutDigits(PANEL, buttons.own!, picture, 0)!.equals(picture))
  assert.ok(isRight(buttons.own!, 0) && isStillThere(buttons.own!, []))
})

test('a button that counts down says the same every second, so the screen has nothing new to store', (t) => {
  const button = (text: string, { label = null as string | null, width = 200, fails = undefined as string | undefined } = {}) => ({
    dataset: { fails }, textContent: text, checkVisibility: () => true, getAttribute: () => label, querySelector: () => null,
    getBoundingClientRect: () => ({ left: 100, top: 100, right: 100 + width, bottom: 200 }),
  })
  const touchesOf = (...all: object[]) => {
    Object.assign(globalThis, { document: { querySelectorAll: () => all }, innerWidth: 1872, innerHeight: 1404 })
    return findTouches()
  }
  t.after(() => { for (const name of ['document', 'innerWidth', 'innerHeight']) delete (globalThis as Record<string, unknown>)[name] })
  const says = (...all: object[]) => touchesOf(...all).map((one) => one.says)
  assert.deepEqual(says(button('Rice 7:43'), button('Rice (7 min left)'), button('7:43'), button('Stop', { label: 'Tea, 3 minutes' }), button('Café'), button(''), button('7:43', { fails: 'Timer 2 did not open' })),
    ['Rice did not work', 'Rice did not work', 'This did not work', 'Tea did not work', 'Cafe did not work', 'Timer 2 did not open'])
  const first = touchesOf(button('Rice 10:00'))
  assert.equal(sameTouches(first, touchesOf(button('Rice 9:59', { width: 190 }))), first)
  for (const other of [[button('Rice 9:59', { width: 180 })], [button('Tea 10:00')], [], [button('Rice 9:59'), button('Tea')]]) assert.notEqual(sameTouches(first, touchesOf(...other)), first)
})

test('the screen hears when the clocks change', () => {
  const inBerlin = (at: Date) => (at.getTime() >= Date.UTC(2027, 2, 28, 1) && at.getTime() < Date.UTC(2027, 9, 31, 1) ? 120 : 60)
  const zone = zoneAt(new Date(NOW), inBerlin)
  assert.deepEqual(zone, { minutes: 60, changesAt: Date.UTC(2027, 2, 28, 1) / 1000, minutesAfter: 120 })
  assert.deepEqual(zoneAt(new Date(NOW), () => -210), { minutes: -210, changesAt: 0, minutesAfter: -210 })
  assert.deepEqual([...timeMessage(new Date(1500), { minutes: 60, changesAt: 2, minutesAfter: 120 })], [22, 1, 0, 0, 0, 0xf4, 1, 60, 0, 2, 0, 0, 0, 120, 0])
})

const OWN: Own = { marks: [], places: [], boxes: [], ground: blank(PANEL) }
const pageOf = (size: number, fill: number): Packed => ({ name: Buffer.alloc(8, fill), bytes: Buffer.alloc(size, fill), picture: blank(PANEL), own: OWN })
/** Asks like a screen, 4048 bytes at a time. */
const talk = () => {
  const [said, stored, has] = [[] as Buffer[], [] as string[], new Map<number, string>()]
  let isCalm = true
  let mayRun = true
  const keeper = openKeeper((text) => said.push(Buffer.from(text)), () => isCalm, () => mayRun, () => { said.push(Buffer.of(0)) })
  let offer = { place: 0, size: 0, name: '' }
  const wants = (at: number, count: number) => {
    const message = Buffer.alloc(7)
    message.writeUInt8(18, 0)
    message.writeUInt32LE(at, 1)
    message.writeUInt16LE(count, 5)
    queueMicrotask(() => keeper.hear(read(message)!))
  }
  const ask = (at: number) => {
    if (at < offer.size) return wants(at, Math.min(4048, offer.size - at))
    has.set(offer.place, offer.name)
    wants(offer.size, 0)
  }
  const send = (message: Buffer) => {
    said.push(message)
    if (message[0] === 17) {
      offer = { place: message[1], size: message.readUInt32LE(2), name: message.toString('hex', 6) }
      ask(has.get(offer.place) === offer.name ? offer.size : 0)
    }
    if (message[0] === 18) {
      stored.push(offer.name)
      ask(message.readUInt32LE(1) + message.length - 5)
    }
  }
  return { keeper, said, stored, send, rest: (value: boolean) => { isCalm = value }, allow: (value: boolean) => { mayRun = value } }
}
const soon = () => new Promise((resolve) => { setTimeout(resolve, 20) })

test('a page goes to the screen in parts, and only when it is another one', async () => {
  const { keeper, said, stored, send } = talk()
  keeper.keep(1, pageOf(9000, 1))
  assert.equal(said.length, 0)
  keeper.start(send, 6)
  keeper.keep(2, pageOf(10, 2))
  await soon()
  assert.deepEqual(said.map(([kind]) => kind), [22, 17, 18, 18, 18, 17, 18])
  keeper.keep(1, pageOf(9000, 1))
  keeper.keep(3, null)
  await soon()
  assert.deepEqual([stored.length, said.slice(7).map(([kind, place]) => [kind, place])], [4, [[17, 1], [17, 3]]])
  assert.ok(keeper.find(Buffer.alloc(8, 2)) && !keeper.find(Buffer.alloc(8, 9)))
  keeper.stop()
})

test('a page waits while something goes on at the screen', async () => {
  const { keeper, stored, send, rest } = talk()
  rest(false)
  keeper.start(send, 6)
  keeper.keep(1, pageOf(10, 1))
  await soon()
  assert.equal(stored.length, 0)
  rest(true)
  await new Promise((resolve) => { setTimeout(resolve, 250) })
  assert.equal(stored.length, 1)
  keeper.stop()
})

test('the screen draws a clock only once it has it, and not any more on another page', async () => {
  const { keeper, said, stored, send, allow } = talk()
  const [clock, other] = [pageOf(20, 5), pageOf(20, 6)]
  const runs = () => said.filter(([kind]) => kind === 21).map((message) => message[1])
  keeper.start(send, 6)
  keeper.shows(clock)
  keeper.shows(clock)
  assert.deepEqual(runs(), [])
  await soon()
  assert.deepEqual([runs(), stored.length], [[5], 1])
  keeper.shows(null)
  assert.deepEqual([...said.slice(-2).map(([kind]) => kind)], [21, 0], 'the screen hears it before we draw there again')
  keeper.shows(clock)
  keeper.shows(clock)
  assert.deepEqual([runs(), stored.length], [[5, 0, 5], 1], 'back on the page nothing is written')
  keeper.shows({ ...clock, own: undefined })
  assert.equal(keeper.running(), null, 'the page counts differently now')
  allow(false)
  keeper.shows(clock)
  assert.equal(keeper.running(), null)
  allow(true)
  keeper.shows(other)
  keeper.shows(null)
  await soon()
  assert.deepEqual(runs(), [5, 0, 5, 0])
  keeper.stop()
})

test('a screen of version 5 only hears what goes on when we are away', async () => {
  const { keeper, said, send } = talk()
  keeper.start(send, 5)
  assert.deepEqual([said[0][0], said[0].length], [19, 13])
  keeper.shows({ ...pageOf(20, 5), own: undefined })
  await soon()
  keeper.shows(null)
  assert.deepEqual([keeper.running(), said.filter(([kind]) => [0, 20, 21].includes(kind)).map(([kind, name]) => [kind, name])], [null, [[20, 5], [20, 0]]])
  keeper.stop()
})

test('the server leaves the digits out, until something around them changes', () => {
  const { picture, marks, signs, touches } = page()
  const own = pack(PANEL, picture, marks, signs, touches, false)!.own!
  const [clock] = own.marks
  const local = (hours: number, minutes: number, seconds = 0) => new Date(2026, 11, 27, hours, minutes, seconds).getTime()
  const [now, later] = [local(14, 45), local(14, 46)]
  const bare = withoutDigits(PANEL, own, picture, now)!
  const ticked = paste(PANEL, picture, { x: 208, y: 104, width: 64, height: 30 }, black(64, 30))
  assert.ok(withoutDigits(PANEL, own, ticked, later)!.equals(bare), 'a minute that passes is no change')
  const elsewhere = paste(PANEL, picture, { x: 1600, y: 1200, width: 32, height: 8 }, black(32, 8))
  assert.ok(withoutDigits(PANEL, own, elsewhere, now))
  const [box] = own.boxes
  assert.equal(withoutDigits(PANEL, own, paste(PANEL, picture, { x: box.x, y: box.y + box.height - 1, width: 8, height: 1 }, black(8, 1)), now), null)

  assert.deepEqual([isRight(own, now), isRight(own, now + 62_000), isRight(own, later)], [true, false, true], 'the page may be a moment late')
  assert.ok(!isRight({ ...own, marks: [clock, clock], places: [own.places[0], { ...own.places[0], x: box.x + box.width - 8 }], boxes: [box, box] }, now), 'two in each other\'s way')
  assert.deepEqual([[{ ...clock, said: '14:46' }], [{ ...clock, moment: 5 }], []].map((all) => isStillThere(own, all)), [true, false, false])
  const left = (kind: 'minutes' | 'seconds', seconds: number) => textAt({ kind, moment: now / 1000 + seconds }, now)
  assert.deepEqual([left('minutes', 61), left('minutes', 60), left('minutes', -5), left('seconds', 61), left('seconds', 600)], ['2', '1', '0', '1:01', '10:00'])
  const countdown = { ...own, marks: [{ ...clock, kind: 'seconds' as const, moment: now / 1000 + 600, said: '10:00' }] }
  assert.ok(withoutDigits(PANEL, countdown, picture, now))
  assert.equal(withoutDigits(PANEL, countdown, picture, now + 1000), null, 'a shorter text is somewhere else')
})

test('the server learns how well the clock of a screen counts', () => {
  const HOUR = 3_600_000
  const says = (off: number, hours: number, setFor: number | null) => [{ shows: NOW + hours * HOUR + off, setFor }, NOW + hours * HOUR] as const
  const set = follow(null, ...says(12, 0, 1))
  assert.deepEqual([set.off, set.perDay], [12, null])
  const night = follow(follow(set, ...says(99, 0.9, 3241)), ...says(312, 6, 6 * 3600 + 1))
  assert.deepEqual([night.off, night.perDay, night.every], [312, 1200, 10])
  assert.equal(wordsOf(night, 21.5), 'Clock: 312 ms fast, 1.20 s a day (13.9 ppm), right within half a second for 10.0 hours, 21.5 °C')
  assert.equal(follow(night, ...says(5, 8, 60)).perDay, null, 'it was set again')
  const unknown = follow(follow(null, ...says(-100, 0, null)), ...says(-100, 24, null))
  assert.deepEqual([unknown.perDay, unknown.every, wordsOf(unknown, null)], [0, null, 'Clock: 100 ms slow, 0.00 s a day (0.0 ppm)'])
})

const settled = (ink: Ink, looks: string[] = []) => ({ looks, sent: plan(ink, blank(PANEL)).send })

test('after a screen was alone only what it drew comes again, or all of it without a flash', () => {
  const clock = { x: 80, y: 96, width: 96, height: 48 }
  const known = { ...newInk(PANEL), unknown: new Uint8Array(newInk(PANEL).unknown.length), isNew: false }
  const same = settled(foundAgain(known, 'same', [clock]))
  assert.deepEqual(same.sent.map(({ kind, x, y, width, height }) => [kind, x, y, width, height]), [['area', 80, 96, 96, 48]])
  assert.equal(settled(foundAgain(newInk(PANEL), blank(PANEL), [])).sent.length, 0)
  const lost = foundAgain(newInk(PANEL), null, [clock])
  const first = plan(lost, blank(PANEL))
  assert.equal(first.ink.round?.look, 'plain')
  assert.equal(first.ink.round?.areas.length, wholePage(PANEL).length)
})

test('a screen says what is on its glass', () => {
  const said = Buffer.from([17, 1, 2, 1, 2, 3, 4, 5, 6, 7, 8, 1, 16, 0, 3, 0, 32, 0, 5, 0])
  assert.deepEqual(read(said), { kind: 'glass', canStore: true, below: 'page', name: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]), drew: [{ x: 16, y: 3, width: 32, height: 5 }] })
  for (const broken of [said.subarray(0, -1), said.subarray(0, 11), Buffer.concat([said.subarray(0, 2), Buffer.of(9), said.subarray(3)])]) assert.equal(read(broken), null)
})

test('a line is written where the screen writes it, with the same letters', () => {
  const picture = withLine(PANEL, black(1872, 1404), 'Battery low')
  const line = { x: 608, y: 32, width: 656, height: 48 }
  assert.equal(createHash('sha256').update(cutOut(PANEL, picture, line)).digest('hex').slice(0, 16), '08ee6396605cb762', 'the same as in protocol/src/alone/letters.rs')
  assert.ok(paste(PANEL, picture, line, black(656, 48)).equals(black(1872, 1404)))
  const small = panels.trmnl
  assert.ok(withLine(small, blank(small), 'Battery low').equals(blank(small)))
})

test('a low battery is drawn as the screen draws it, however the page hangs', () => {
  const all = [
    [0, { x: 1680, y: 96, width: 96, height: 88 }, 'ff754efa19d5052c'],
    [90, { x: 1680, y: 1208, width: 96, height: 96 }, 'ea04a6dda6c0d6ba'],
    [180, { x: 80, y: 1220, width: 128, height: 88 }, '6a2d60dcfaa4af36'],
    [270, { x: 80, y: 96, width: 128, height: 96 }, '5da991d41d3f99be'],
  ] as const
  for (const [turn, area, hash] of all) {
    const page = turn % 180 ? { width: 1400, height: 1872 } : PANEL
    const glass = pictureOnGlass(page, turn, PANEL, withLowBattery(page, blank(page)))
    assert.equal(createHash('sha256').update(cutOut(PANEL, glass, area)).digest('hex').slice(0, 16), hash, 'the same as in protocol/src/alone/say.rs')
    assert.ok(paste(PANEL, glass, area, Buffer.alloc(area.width / 8 * area.height, 0xff)).equals(blank(PANEL)))
  }
  const small = panels.trmnl
  assert.ok(withLowBattery(small, blank(small)).equals(blank(small)))
})
