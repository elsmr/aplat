import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HEIGHT, MOST, WIDTH, blank, clean, countDifferent, finish, isStill, overlap, newInk, paste, pasteColours, plan, resume } from '../src/areas.ts'
import type { Area, Ink, Picture, Sending, Showing } from '../src/areas.ts'

const SIZE = WIDTH / 8 * HEIGHT
const inkOf = (shown: Picture): Ink => ({ ...newInk(), standing: shown, shown, unknown: new Uint8Array(58 * 88), isNew: false })
const fill = (page: Picture, area: Area, byte = 0) => paste(page, area, Buffer.alloc(area.width / 8 * area.height, byte))
const place = ({ x, y, width, height }: Area) => ({ x, y, width, height })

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

const finishAll = (ink: Ink) => ink.underWay.reduce((after, { number }) => finish(after, number), ink)

test('a new screen gets the whole page unseen, at most 8 strips at a time, then one flash', () => {
  const first = plan(newInk(), blank())
  assert.equal(first.send.length, MOST)
  assert.ok(first.send.every((one) => one.kind === 'area' && one.waits && one.width === WIDTH && one.height === 128))
  const second = plan(finishAll(first.ink), blank())
  assert.deepEqual(second.send.map(place).at(-1), { x: 0, y: 1280, width: WIDTH, height: 124 })
  assert.equal(second.send.length, 3)
  assert.deepEqual(plan(finish(second.ink, 9), blank()).send, [])
  const third = plan(finishAll(second.ink), blank())
  assert.deepEqual(third.send, [{ kind: 'show', number: 12, look: 'flash', x: 0, y: 0, width: WIDTH, height: HEIGHT }])
  assert.ok(isStill(finishAll(third.ink)))
})

test('a large change waits until the ink stands still, then is shown at once with a refresh', () => {
  const [small, large] = [{ x: 0, y: 0, width: 16, height: 16 }, { x: 144, y: 160, width: 800, height: 900 }]
  const { ink } = plan(inkOf(blank()), fill(blank(), small))
  const page = fill(blank(), large)
  assert.deepEqual(plan(ink, page).send, [])
  const loading = plan(finishAll(ink), page)
  assert.ok(loading.send.every((one) => one.kind === 'area' && one.waits))
  const moved = fill(page, { x: 1584, y: 0, width: 32, height: 16 })
  const showing = plan(finishAll(loading.ink), moved)
  assert.deepEqual(showing.send.map((one) => one.kind === 'show' && one.look), ['refresh'])
  assert.deepEqual(plan(showing.ink, moved).send, [])
  assert.equal(countDifferent(finishAll(showing.ink).standing, page), 0)
  assert.deepEqual(plan(finishAll(showing.ink), moved).send.map(place), [{ x: 1584, y: 0, width: 32, height: 16 }])
})

test('many small changes are shown at once too, but without a refresh', () => {
  const page = Array.from({ length: 9 }, (_, i) => ({ x: i * 208, y: i * 160, width: 16, height: 16 })).reduce((all, area) => fill(all, area), blank())
  const loading = plan(inkOf(blank()), page)
  assert.equal(loading.send.length, 8)
  const last = plan(finishAll(loading.ink), page)
  assert.deepEqual(plan(finishAll(last.ink), page).send.map((one) => one.kind === 'show' && one.look), ['plain'])
})

test('after a dropout only what was not done is sent again', () => {
  const area = { x: 304, y: 320, width: 64, height: 64 }
  const page = fill(blank(), area)
  const { ink } = plan(inkOf(blank()), page)
  assert.deepEqual(plan(resume(ink), page).send.map(place), [area])
  assert.deepEqual(plan(resume(ink), blank()).send.map(place), [area])
  assert.deepEqual(plan(resume(finishAll(ink)), page).send, [])
})

test('one changed pixel is one step of 32 x 16', () => {
  const page = blank()
  page[100 * 234 + 50] = 0xfe
  assert.deepEqual(plan(inkOf(blank()), page).send.map(place), [{ x: 400, y: 96, width: 32, height: 16 }])
})

test('the last pixel of the page counts', () => {
  const page = blank()
  page[SIZE - 1] = 0xfe
  assert.deepEqual(plan(inkOf(blank()), page).send.map(place), [{ x: 1840, y: 1392, width: 32, height: 12 }])
})

test('close changes are joined, far ones are not', () => {
  const left = { x: 144, y: 160, width: 32, height: 16 }
  const near = fill(fill(blank(), left), { ...left, x: 208 })
  assert.deepEqual(plan(inkOf(blank()), near).send.map(place), [{ ...left, width: 96 }])
  const low = { x: 1584, y: 1200, width: 32, height: 16 }
  assert.deepEqual(plan(inkOf(blank()), fill(fill(blank(), left), low)).send.map(place), [left, low])
})

test('a change that goes back before it was sent is not sent', () => {
  const area = { x: 304, y: 320, width: 64, height: 64 }
  const { ink } = plan(inkOf(blank()), fill(blank(), area))
  assert.deepEqual(plan(ink, blank()).send, [])
  assert.deepEqual(plan(finish(ink, 1), fill(blank(), area)).send, [])
  assert.deepEqual(plan(finish(ink, 1), blank()).send.map(place), [area])
})

test('while a finger drags, a change around an area under way is sent without that area', () => {
  const middle = { x: 304, y: 320, width: 64, height: 64 }
  const { ink } = plan(inkOf(blank()), fill(blank(), middle))
  const { send } = plan(ink, fill(blank(), { x: 272, y: 304, width: 128, height: 96 }), true)
  assert.equal(send.length, 4)
  assert.ok(send.every((area) => !overlap(area, middle)))
})

test('an area under way is not standing yet', () => {
  const page = fill(blank(), { x: 304, y: 320, width: 64, height: 64 })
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

/** A screen that does what the protocol says and complains when the server does not. */
const newScreen = () => ({ memory: Buffer.alloc(SIZE, 0x5a) as Picture, ink: Buffer.alloc(SIZE, 0x5a) as Picture })
const obey = (screen: ReturnType<typeof newScreen>, one: Sending | Showing) => {
  const memory = one.kind === 'area' ? paste(screen.memory, one, one.pixels) : screen.memory
  const isSeen = one.kind === 'show' || !one.waits
  const rows = Array.from({ length: one.height }, (_, i) => memory.subarray((one.y + i) * WIDTH / 8 + one.x / 8, (one.y + i) * WIDTH / 8 + (one.x + one.width) / 8))
  return { memory, ink: isSeen ? paste(screen.ink, one, Buffer.concat(rows)) : screen.ink }
}

test('with random changes, random done and dropouts nothing under way overlaps and the ink ends at the page', () => {
  const seen = { flash: 0, refresh: 0, plain: 0, dropouts: 0 }
  for (let seed = 1; seed <= 60; seed++) {
    const roll = dice(seed)
    let [ink, page, screen] = [newInk(), blank(), newScreen()]
    let underWay: readonly (Sending | Showing)[] = []
    let flashes = 0
    const step = (next = plan(ink, page, roll(2) === 0)) => {
      const { ink: after, send } = next
      for (const one of send) {
        assert.ok(underWay.every((other) => !overlap(one, other)), `seed ${seed}`)
        assert.ok(one.x % 16 === 0 && one.width % 16 === 0 && one.width >= 32 && one.height > 0)
        assert.equal((WIDTH - one.x - one.width) % 32, 0, 'the display chip shifts any other area')
        assert.ok(one.x + one.width <= WIDTH && one.y + one.height <= HEIGHT)
        if (one.kind === 'show') {
          assert.ok(underWay.every((other) => other.kind === 'show' && other.look === 'refresh'), 'a show is alone, or cleans beside others')
          seen[one.look]++
          if (one.look === 'flash') flashes++
        } else {
          assert.ok(one.pixels.length === one.width / 8 * one.height && one.pixels.length <= 32768)
          assert.ok(underWay.every((other) => (other.kind === 'show' ? !one.waits : other.waits === one.waits)), 'nothing else moves while areas wait')
        }
        underWay = [...underWay, one]
      }
      ink = after
      assert.ok(underWay.length <= MOST)
    }
    const done = () => {
      const one = underWay[roll(underWay.length)]
      underWay = underWay.filter((other) => other !== one)
      screen = obey(screen, one)
      ink = finish(ink, one.number)
      step()
    }
    const dropOut = () => {
      seen.dropouts++
      screen = underWay.slice(0, roll(underWay.length + 1)).reduce(obey, screen)
      underWay = []
      ink = resume(ink)
      step()
    }
    for (let i = 0; i < 80; i++) {
      page = fill(page, roll(3) ? { x: roll(100) * 16, y: roll(1300), width: 48, height: 40 } : randomArea(roll), [0, 255, 0xa5][roll(3)])
      step()
      if (roll(3) && underWay.length) done()
      if (roll(6) === 0) step(clean(ink))
      if (roll(15) === 0) dropOut()
    }
    while (underWay.length) done()
    assert.ok(screen.ink.equals(page) && screen.memory.equals(page), `seed ${seed}`)
    assert.ok(ink.standing.equals(page) && isStill(ink), `seed ${seed}`)
    assert.equal(flashes, 1, 'only a new screen flashes')
  }
  assert.ok(Object.values(seen).every((count) => count > 20), JSON.stringify(seen))
})

test('a change that touches an area under way waits as a whole, unless a finger drags', () => {
  const [first, second] = [{ x: 400, y: 1088, width: 320, height: 208 }, { x: 656, y: 1088, width: 320, height: 208 }]
  const { ink } = plan(inkOf(blank()), fill(blank(), first))
  const page = fill(fill(blank(), first), second, 0xa5)
  assert.deepEqual(plan(ink, page).send, [])
  assert.deepEqual(plan(ink, page, true).send.map(place), [{ x: 720, y: 1088, width: 256, height: 208 }])
  assert.deepEqual(plan(finishAll(ink), page).send.map(place), [second])
})

test('what changed without a refresh gets one later, once', () => {
  const area = { x: 304, y: 160, width: 64, height: 32 }
  const page = fill(blank(), area)
  const { ink } = plan(inkOf(blank()), page)
  assert.deepEqual(clean(ink).send, [])
  const cleaning = clean(finishAll(ink))
  assert.deepEqual(cleaning.send.map((one) => ({ ...place(one), look: one.kind === 'show' && one.look })), [{ ...area, look: 'refresh' }])
  const after = finishAll(cleaning.ink)
  assert.equal(countDifferent(after.standing, page), 0)
  assert.deepEqual(clean(after).send, [])
})
