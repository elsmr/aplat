import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HEIGHT, MOST, WIDTH, blank, countDifferent, finish, isStill, overlap, paste, pasteColours, plan, unknownInk } from '../src/areas.ts'
import type { Area, Ink, Picture, Sending } from '../src/areas.ts'

const SIZE = WIDTH / 8 * HEIGHT
const inkOf = (shown: Picture): Ink => ({ standing: shown, shown, unknown: [], underWay: [], next: 1 })
const fill = (page: Picture, area: Area, byte = 0) => paste(page, area, Buffer.alloc(area.width / 8 * area.height, byte))
const place = ({ x, y, width, height }: Area) => ({ x, y, width, height })
const show = (page: Picture, areas: readonly Sending[]) => areas.reduce((shown, area) => paste(shown, area, area.pixels), page)

/** Repeats the same numbers for the same seed. */
const dice = (seed: number) => {
  let state = seed
  return (below: number) => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0
    return ((state ^ (state >>> 13)) >>> 0) % below
  }
}
const randomArea = (roll: (below: number) => number): Area => {
  const [x, y] = [roll(117) * 16, roll(HEIGHT)]
  return { x, y, width: (1 + roll(Math.min(40, 117 - x / 16))) * 16, height: 1 + roll(Math.min(500, HEIGHT - y)) }
}

test('a new screen gets the whole page, clean, at most 8 strips at a time', () => {
  const first = plan(unknownInk(), blank())
  assert.equal(first.send.length, MOST)
  assert.ok(first.send.every(({ clean, width, height }) => clean && width === WIDTH && height === 128))
  const second = plan(first.send.reduce((ink, { number }) => finish(ink, number), first.ink), blank())
  assert.deepEqual(second.send.map(place).at(-1), { x: 0, y: 1280, width: WIDTH, height: 124 })
  assert.equal(second.send.length, 3)
})

test('one changed pixel is one step of 16 x 16', () => {
  const page = blank()
  page[100 * 234 + 50] = 0xfe
  assert.deepEqual(plan(inkOf(blank()), page).send.map(place), [{ x: 400, y: 96, width: 16, height: 16 }])
})

test('the last pixel of the page counts', () => {
  const page = blank()
  page[SIZE - 1] = 0xfe
  assert.deepEqual(plan(inkOf(blank()), page).send.map(place), [{ x: 1856, y: 1392, width: 16, height: 12 }])
})

test('close changes are joined, far ones are not', () => {
  const left = { x: 160, y: 160, width: 16, height: 16 }
  const near = fill(fill(blank(), left), { ...left, x: 208 })
  assert.deepEqual(plan(inkOf(blank()), near).send.map(place), [{ ...left, width: 64 }])
  const low = { x: 1600, y: 1200, width: 16, height: 16 }
  assert.deepEqual(plan(inkOf(blank()), fill(fill(blank(), left), low)).send.map(place), [left, low])
})

test('a change that goes back before it was sent is not sent', () => {
  const area = { x: 320, y: 320, width: 64, height: 64 }
  const { ink } = plan(inkOf(blank()), fill(blank(), area))
  assert.deepEqual(plan(ink, blank()).send, [])
  assert.deepEqual(plan(finish(ink, 1), fill(blank(), area)).send, [])
  assert.deepEqual(plan(finish(ink, 1), blank()).send.map(place), [area])
})

test('a change around an area under way is sent without that area', () => {
  const middle = { x: 320, y: 320, width: 64, height: 64 }
  const { ink } = plan(inkOf(blank()), fill(blank(), middle))
  const { send } = plan(ink, fill(blank(), { x: 304, y: 304, width: 96, height: 96 }))
  assert.equal(send.length, 4)
  assert.ok(send.every((area) => !overlap(area, middle)))
})

test('an area under way is not standing yet', () => {
  const page = fill(blank(), { x: 320, y: 320, width: 64, height: 64 })
  const { ink } = plan(inkOf(blank()), page)
  assert.equal(countDifferent(ink.standing, page), 64 * 64)
  assert.equal(countDifferent(finish(ink, 1).standing, page), 0)
})

test('planning changes nothing that it was given', () => {
  const [ink, page] = [inkOf(blank()), fill(blank(), { x: 0, y: 0, width: 160, height: 160 })]
  plan(ink, page)
  assert.deepEqual(ink, inkOf(blank()))
})

test('half as bright as white is white, a little less is black', () => {
  const colours = Buffer.concat([128, 127, 0, 255].flatMap((v) => Array(4).fill(Buffer.from([v, v, v, 255]))))
  const page = pasteColours(blank(), { x: 16, y: 1, width: 16, height: 1 }, colours)
  assert.deepEqual([...page.subarray(236, 239)], [0xf0, 0x0f, 0xff])
})

test('areas under way never overlap and the ink ends at the page, with random changes and random done', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const roll = dice(seed)
    let [ink, page, screen]: [Ink, Picture, Picture] = [unknownInk(), blank(), Buffer.alloc(SIZE, 0x5a)]
    let underWay: readonly Sending[] = []
    const step = () => {
      const { ink: after, send } = plan(ink, page)
      for (const [i, area] of send.entries()) {
        assert.ok([...underWay, ...send.slice(0, i)].every((other) => !overlap(area, other)), `seed ${seed}`)
        assert.ok(area.x % 16 === 0 && area.width % 16 === 0 && area.width > 0 && area.height > 0)
        assert.ok(area.x + area.width <= WIDTH && area.y + area.height <= HEIGHT)
        assert.ok(area.pixels.length === area.width / 8 * area.height && area.pixels.length <= 32768)
      }
      underWay = [...underWay, ...send]
      ink = after
      assert.ok(underWay.length <= MOST)
    }
    const done = () => {
      const area = underWay[roll(underWay.length)]
      underWay = underWay.filter((other) => other !== area)
      screen = show(screen, [area])
      ink = finish(ink, area.number)
      step()
    }
    for (let i = 0; i < 60; i++) {
      page = fill(page, randomArea(roll), [0, 255, 0xa5][roll(3)])
      step()
      if (roll(2) && underWay.length) done()
    }
    while (underWay.length) done()
    assert.ok(screen.equals(page) && ink.standing.equals(screen) && isStill(ink), `seed ${seed}`)
  }
})
