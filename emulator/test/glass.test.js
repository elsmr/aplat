import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { devices } from '../../devices/devices.ts'
import { change, look, newGlass, settle } from '../glass.js'

const small = (name, more = {}) => ({ ...devices[name], width: 96, height: 16, ...more })
const E1003 = small('reterminal-e1003')
const whole = { x: 0, y: 0, width: 96, height: 16 }
const all = (byte, { width, height } = whole) => new Uint8Array(width / 8 * height).fill(byte)
const [BLACK, WHITE] = [all(0), all(0xff)]
/** Red of one pixel. */
const at = (glass, time, x = 0, y = 0) => look(glass, time, { x, y, width: 1, height: 1 })[0]
/** Changes one after the other, each when the last one is done. */
const goOn = (start, ...kinds) => kinds.reduce((glass, [kind, pixels, area = whole]) => settle(change(glass, { kind, area, pixels }, Math.max(0, glass.rested)), Infinity), start)
const after = (device, ...kinds) => goOn(newGlass(device), ...kinds)
const last = (glass) => glass.changes.at(-1)

test('paper is not white, ink is dark grey, and both are what the datasheet says', () => {
  assert.deepEqual([...look(newGlass(E1003), 0, { ...whole, width: 1, height: 1 })], [175, 175, 170, 255])
  assert.equal(at(after(E1003, ['flash', BLACK]), Infinity), 49)
})

test('the ink moves as fast as we judged by eye', () => {
  const push = 11.75
  for (const [from, to, pushes, white] of [[WHITE, BLACK, 3, 0.5], [WHITE, BLACK, 5, 0.25], [BLACK, WHITE, 2, 0.25], [BLACK, WHITE, 3, 0.5], [BLACK, WHITE, 6, 0.75]]) {
    const device = { ...E1003, glass: { ...E1003.glass, paper: [1, 1, 1], ink: [0, 0, 0], sleeps: null } }
    const glass = change(after(device, ['flash', from]), { kind: 'plain', area: whole, pixels: to }, 1e6)
    const seen = (at(glass, 1e6 + pushes * push) / 255 + 0.055) / 1.055
    assert.ok(Math.abs(seen ** 2.4 - white) <= 0.08, `${pushes} pushes: ${seen ** 2.4} and not ${white}`)
  }
})

test('plain moves only what changes, a refresh also the rest, a flash goes to black, white and the picture', () => {
  const half = Uint8Array.from(WHITE, (_, i) => (i % 12 < 6 ? 0 : 0xff))
  const seen = (kind, time) => {
    const glass = change(newGlass(E1003), { kind, area: whole, pixels: half }, 0)
    return [0, 90].map((x) => at(glass, last(glass).start + time, x))
  }
  const paper = 175
  assert.ok(seen('plain', 100)[0] < 60 && seen('plain', 100)[1] === paper)
  assert.ok(seen('refresh', 100)[0] < 60 && seen('refresh', 94)[1] < 60)
  assert.ok(Math.abs(seen('refresh', 306)[1] - paper) <= 3)
  assert.ok(seen('flash', 290).every((red) => red < 60))
  assert.ok(seen('flash', 600).every((red) => red === paper))
  assert.ok(seen('flash', 917)[0] < 60 && seen('flash', 917)[1] === paper)
})

test('a trace of old text stays after a plain change and is as good as gone after a flash', () => {
  const letter = { ...whole, width: 48 }
  const gone = [['plain', all(0, letter), letter], ['plain', all(0xff, letter), letter]]
  const lighterBy = (...more) => {
    const glass = after(E1003, ...gone, ...more)
    return at(glass, Infinity) - at(glass, Infinity, 90)
  }
  assert.ok(lighterBy() >= 2)
  assert.ok(lighterBy(['flash', WHITE]) <= 1)
})

test('without traces old text leaves nothing', () => {
  const letter = { ...whole, width: 48 }
  const glass = after(E1003, ['plain', all(0, letter), letter], ['plain', all(0xff, letter), letter])
  assert.deepEqual(look(glass, Infinity, whole, 1, false), look(newGlass(E1003), 0))
})

test('white that is refreshed gets grey as in the table of docs/07, and what is never pushed stays white', () => {
  const page = { ...whole, width: 48 }
  const refreshed = (glass, times) => goOn(glass, ...Array(times).fill(['refresh', all(0xff, page), page]))
  const after50 = refreshed(newGlass(E1003), 50)
  const after200 = refreshed(after50, 150)
  const after600 = refreshed(after200, 400)
  const flashed = [after200, after600].map((glass) => goOn(glass, ['flash', WHITE]))
  const seen = [after50, after200, after600, ...flashed].map((glass) => at(glass, Infinity, 90) - at(glass, Infinity))
  const [LIKE_PAPER, SLIGHTLY, DARK] = [[0, 2], [3, 6], [8, 14]]
  for (const [i, [least, most]] of [LIKE_PAPER, SLIGHTLY, DARK, LIKE_PAPER, SLIGHTLY].entries()) assert.ok(seen[i] >= least && seen[i] <= most, String(seen))
})

test('traces build up where the maker says that they do', () => {
  const twice = [['plain', BLACK], ['plain', WHITE]]
  const seen = [0, 1, 2, 3].map((times) => at(after(small('trmnl'), ...Array(times).fill(twice).flat()), Infinity))
  assert.ok(seen.every((red, i) => !i || red < seen[i - 1]), String(seen))
})

test('an area cannot change again before it is done, another one can', () => {
  const [left, right] = [{ ...whole, width: 48 }, { ...whole, x: 48, width: 48 }]
  const start = (glass, kind, area, time) => change(glass, { kind, area, pixels: all(0, area) }, time)
  const first = start(newGlass(E1003), 'plain', left, 0)
  assert.deepEqual([last(first).start, last(first).end], [150, 455.5], 'the voltage has to come back first')
  assert.equal(last(start(first, 'plain', right, 200)).start, 200)
  assert.equal(last(start(first, 'plain', left, 200)).start, 455.5)
  assert.equal(last(start(first, 'refresh', right, 200)).start, 455.5, 'a refresh follows another table')
  assert.equal(last(start(start(newGlass(small('trmnl')), 'plain', left, 0), 'plain', right, 10)).start, 300, 'one at a time')
  const again = change(first, { kind: 'plain', area: left, pixels: all(0xff, left) }, 200)
  assert.ok(at(again, 455) < 60 && at(again, 1000) > 170)
})

test('an area that starts where the chip cannot start it shows its picture too far to the left', () => {
  const line = { x: 0, y: 0, width: 80, height: 16 }
  const pixels = Uint8Array.from(all(0xff, line), (_, i) => (i % 10 === 4 ? 0 : 0xff))
  const black = (glass) => Array.from({ length: 96 }, (_, x) => x).filter((x) => at(glass, Infinity, x) < 60)
  const range = (from) => Array.from({ length: 8 }, (_, i) => from + i)
  assert.deepEqual(black(after(E1003, ['plain', pixels, line])), range(16))
  assert.deepEqual(black(after(E1003, ['plain', pixels, { ...line, x: 16 }])), range(48))
})

test('16 shades are steps that look equal, and come out of packed pixels in order', () => {
  const device = small('kindle-paperwhite-3', { width: 16, height: 1 })
  const area = { x: 0, y: 0, width: 16, height: 1 }
  const seen = Array.from({ length: 16 }, (_, x) => at(after(device, ['flash', Uint8Array.from({ length: 8 }, (_, i) => i * 2 << 4 | i * 2 + 1), area]), Infinity, x))
  const steps = seen.slice(1).map((red, i) => red - seen[i])
  assert.ok(steps.every((step) => step >= 7 && step <= 10), String(seen))
})

test('the same changes give the same picture, however often one looks', () => {
  const pictureAt = (times) => {
    const start = change(newGlass(E1003), { kind: 'plain', area: whole, pixels: BLACK }, 0)
    const middle = times.reduce(settle, start)
    const glass = change(middle, { kind: 'refresh', area: whole, pixels: WHITE }, 300)
    return createHash('sha256').update(look(times.reduce(settle, glass), 540)).digest('hex')
  }
  assert.equal(pictureAt([]), pictureAt([10, 50, 200, 299]))
})
