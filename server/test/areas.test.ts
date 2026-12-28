import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import * as areas from '../src/areas.ts'
import { MOST, countDifferent, deepClean, finish, forgetPhotos, greysIn, isDeepCleanDue, isStill, overlap, plan, planPhotos, resume } from '../src/areas.ts'
import type { Area, Greys, Ink, Picture, Sending, Showing } from '../src/areas.ts'
import { panels } from '../src/panels/panel.ts'
import type { Panel } from '../src/panels/panel.ts'
import { areaMessage, showMessage } from '../src/protocol.ts'

const PANEL = panels['reterminal-e1003']
const { width: WIDTH, height: HEIGHT } = PANEL
const SIZE = WIDTH / 8 * HEIGHT
const blank = () => areas.blank(PANEL)
const newInk = () => areas.newInk(PANEL)
const inkOf = (shown: Picture): Ink => ({ ...newInk(), standing: shown, shown, unknown: new Uint8Array(58 * 88), isNew: false })
const fill = (page: Picture, area: Area, byte = 0, panel: Panel = PANEL) => areas.paste(panel, page, area, Buffer.alloc(area.width / 8 * area.height, byte))
const place = ({ x, y, width, height }: Area) => ({ x, y, width, height })

/** Repeats the same numbers for the same seed. */
const dice = (seed: number) => {
  let state = seed
  return (below: number) => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0
    return ((state ^ (state >>> 13)) >>> 0) % below
  }
}
type Roll = ReturnType<typeof dice>
const randomArea = ({ width, height }: Panel, roll: Roll, mostWidth = 640, mostHeight = 500): Area => {
  const [x, y] = [roll(width / 8) * 8, roll(height)]
  return { x, y, width: (1 + roll(Math.min(mostWidth, width - x) / 8)) * 8, height: 1 + roll(Math.min(mostHeight, height - y)) }
}
const randomPanel = (roll: Roll): Panel => ({
  ...PANEL, width: 240 + roll(220) * 8, height: 100 + roll(1400),
  columns: { step: [8, 16, 32, 64][roll(4)], from: roll(2) ? 'left' : 'right' }, rows: { step: [4, 8, 16, 32][roll(4)] },
})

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

test('a large change waits until the ink stands still, then is shown at once', () => {
  const [small, large] = [{ x: 0, y: 0, width: 16, height: 16 }, { x: 144, y: 160, width: 800, height: 900 }]
  const { ink } = plan(inkOf(blank()), fill(blank(), small))
  const page = fill(blank(), large)
  assert.deepEqual(plan(ink, page).send, [])
  const loading = plan(finishAll(ink), page)
  assert.ok(loading.send.every((one) => one.kind === 'area' && one.waits))
  const moved = fill(page, { x: 1584, y: 0, width: 32, height: 16 })
  const showing = plan(finishAll(loading.ink), moved)
  assert.deepEqual(showing.send.map((one) => one.kind === 'show' && one.look), ['plain'])
  assert.deepEqual(plan(showing.ink, moved).send, [])
  assert.equal(countDifferent(finishAll(showing.ink).standing, page), 0)
  assert.deepEqual(plan(finishAll(showing.ink), moved).send.map(place), [{ x: 1584, y: 0, width: 32, height: 16 }])
})

test('many small changes are shown at once too', () => {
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
  const { send } = plan(ink, fill(blank(), { x: 272, y: 304, width: 128, height: 96 }), 'drags')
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
  const page = areas.pasteColours(PANEL, blank(), { x: 16, y: 1, width: 16, height: 1 }, colours)
  assert.deepEqual([...page.subarray(236, 239)], [0xf0, 0x0f, 0xff])
})

/** A screen that does what the protocol says and complains when the server does not. */
const newScreen = (panel: Panel) => {
  const unlike = Buffer.alloc(panel.width / 8 * panel.height, 0x5a) as Picture
  return { panel, memory: unlike, ink: unlike }
}
const obey = (screen: ReturnType<typeof newScreen>, one: Sending | Showing) => {
  const { panel } = screen
  const memory = one.kind === 'area' ? areas.paste(panel, screen.memory, one, one.pixels) : screen.memory
  const isSeen = one.kind === 'show' || !one.waits
  const rows = Array.from({ length: one.height }, (_, i) => memory.subarray(((one.y + i) * panel.width + one.x) / 8, ((one.y + i) * panel.width + one.x + one.width) / 8))
  return { panel, memory, ink: isSeen ? areas.paste(panel, screen.ink, one, Buffer.concat(rows)) : screen.ink }
}

const models: Record<string, (roll: Roll) => Panel> = { 'the reTerminal E1003': () => PANEL, 'a TRMNL': () => panels.trmnl, 'any other panel': randomPanel }
for (const [name, panelFor] of Object.entries(models)) test(`with random changes, random done and dropouts nothing under way overlaps and the ink ends at the page, on ${name}`, () => {
  const seen = { flash: 0, plain: 0, grey: 0, dropouts: 0 }
  for (let seed = 1; seed <= 60; seed++) {
    const roll = dice(seed)
    const panel = panelFor(roll)
    const { width, height, columns, rows } = panel
    const isEdge = (x: number) => x === 0 || x === width || (columns.from === 'right' ? width - x : x) % columns.step === 0
    let [ink, page, screen] = [areas.newInk(panel), areas.blank(panel), newScreen(panel)]
    let underWay: readonly (Sending | Showing)[] = []
    let flashes = 0
    const step = (next = plan(ink, page, ([null, 'drags', 'scrolls'] as const)[roll(3)])) => {
      const { ink: after, send } = next
      for (const one of send) {
        assert.ok(underWay.every((other) => !overlap(one, other)), `seed ${seed}`)
        assert.ok(isEdge(one.x) && isEdge(one.x + one.width), 'the display chip shifts any other area')
        assert.ok(one.y % rows.step === 0 && ((one.y + one.height) % rows.step === 0 || one.y + one.height === height))
        assert.ok(one.width >= columns.step && one.height > 0 && one.x + one.width <= width && one.y + one.height <= height)
        if (one.kind === 'show') {
          assert.equal(underWay.length, 0, 'a show is alone')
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
      page = fill(page, roll(3) ? randomArea(panel, roll, 48, 40) : randomArea(panel, roll), [0, 255, 0xa5][roll(3)], panel)
      step()
      if (roll(3) && underWay.length) done()
      if (roll(15) === 0) dropOut()
    }
    while (underWay.length) done()
    assert.ok(screen.ink.equals(page) && screen.memory.equals(page), `seed ${seed}`)
    assert.ok(ink.standing.equals(page) && isStill(ink), `seed ${seed}`)
    assert.equal(flashes, 1, 'only a new screen flashes')
  }
  const { plain, grey, ...always } = seen
  assert.equal(grey, 0, 'nobody asked for photos')
  assert.ok(Object.values(always).every((count) => count > 20), JSON.stringify(seen))
  if (name === 'the reTerminal E1003') assert.ok(plain > 20, JSON.stringify(seen))
})

test('the firmware on the wall gets the same bytes as ever for the same pictures', () => {
  const roll = dice(7)
  const hash = createHash('sha256')
  let [ink, page] = [newInk(), blank()]
  const send = (next: ReturnType<typeof plan>) => {
    ink = next.ink
    for (const one of next.send) hash.update(one.kind === 'show' ? showMessage(one) : areaMessage(one))
  }
  for (let i = 0; i < 600; i++) {
    const [x, y] = [roll(117) * 16, roll(HEIGHT)]
    const most = roll(8) ? 160 : WIDTH
    if (i % 3 === 0) page = fill(page, { x, y, width: (1 + roll(Math.min(most, WIDTH - x) / 16)) * 16, height: 1 + roll(Math.min(most, HEIGHT - y)) }, [0, 255, 0xa5][roll(3)])
    send(plan(ink, page, roll(2) === 0 ? 'drags' : null))
    if (roll(3) && ink.underWay.length) ink = finish(ink, ink.underWay[roll(ink.underWay.length)].number)
    if (roll(60) === 0) ink = resume(ink)
  }
  assert.equal(hash.digest('hex'), 'f2fefd8b6598aba0fd25639b88341c6d5f9201f7dea9cdd173a43191e8a13b45')
})

/** The four greys of `kit/picture.js` as the browser gives them: blue, green, red. */
const MARKS = [[60, 100, 60], [90, 120, 90], [120, 150, 120], [170, 200, 170]].map((mark) => Buffer.from([...mark, 255]))
const photoOn = (page: Picture, area: Area, pixel: (i: number) => Buffer) =>
  areas.pasteColours(PANEL, page, area, Buffer.concat(Array.from({ length: area.width * area.height }, (_, i) => pixel(i))))

test('a photo is dots in the page and brings its greys, and a grey text does not', () => {
  const area = { x: 16, y: 2, width: 8, height: 1 }
  const text = Buffer.from([90, 90, 90, 255])
  const page = photoOn(blank(), area, (i) => [...MARKS, text, Buffer.alloc(4, 255)][i % 6])
  const { middle, light } = greysIn(page)!
  const at = 2 * 234 + 2
  assert.deepEqual([page[at], middle[at], light[at]], [0b00110100, 0b00001100, 0b01011101])
  assert.equal(countDifferent(middle, blank()), 6)
  const gone = areas.pasteColours(PANEL, page, area, Buffer.alloc(32, 255))
  assert.equal(greysIn(gone), null)
})

test('photos turn grey in small strips and then at once, and a change in one waits for nothing', () => {
  const photo = { x: 400, y: 160, width: 320, height: 320 }
  const page = photoOn(blank(), photo, (i) => MARKS[i % 4])
  const greys = greysIn(page)!
  let ink = finishAll(plan(finishAll(plan(inkOf(blank()), page).ink), page).ink)
  assert.deepEqual(planPhotos(ink, page, greys, () => false).send, [])
  const strips: Area[] = []
  while (true) {
    const { send, ink: next } = planPhotos(ink, page, greys, () => true)
    assert.deepEqual(planPhotos(next, page, greys, () => true).send, [], 'one at a time')
    ink = finishAll(next)
    if (send[0].kind === 'show') {
      assert.deepEqual(send.map(({ look, ...one }: any) => [look, place(one)]), [['grey', photo]])
      break
    }
    assert.ok(send.length === 1 && send[0].kind === 'greys' && send[0].pixels.length <= 8192)
    assert.equal(areaMessage(send[0])[0], 25)
    strips.push(...send)
  }
  assert.equal(strips.reduce((sum, { height }) => sum + height, 0), photo.height)
  assert.deepEqual(planPhotos(ink, page, greys, () => true).send, [])
  assert.equal(ink.photos.length, 1)
  const beside = plan(ink, fill(page, { x: 720, y: 160, width: 32, height: 32 }))
  assert.deepEqual([beside.send.length, beside.ink.photos.length], [1, 1])
  const inside = plan(ink, fill(page, { x: 432, y: 192, width: 32, height: 32 }))
  assert.deepEqual([inside.send.length, inside.ink.photos.length], [1, 0])
})

test('with random photos the glass ends as the page: grey where it has photos, and black and white everywhere else', () => {
  let turned = 0
  for (let seed = 1; seed <= 25; seed++) {
    const roll = dice(seed)
    let [ink, page] = [newInk(), blank()]
    let screen = { ...newScreen(PANEL), loaded: { middle: blank(), light: blank() }, shown: { middle: blank(), light: blank() }, photos: [] as Area[] }
    const both = (to: Greys, from: Greys, area: Area): Greys => ({ middle: areas.paste(PANEL, to.middle, area, areas.cutOut(PANEL, from.middle, area)), light: areas.paste(PANEL, to.light, area, areas.cutOut(PANEL, from.light, area)) })
    const none = { middle: blank(), light: blank() }
    const take = (one: Sending | Showing) => {
      const back = screen.photos.filter((photo) => overlap(photo, one))
      screen = { ...screen, photos: screen.photos.filter((photo) => !back.includes(photo)), shown: back.reduce((shown, photo) => both(shown, none, photo), screen.shown) }
      if (one.kind === 'greys') {
        const half = one.pixels.length / 2
        const loaded = { middle: areas.paste(PANEL, screen.loaded.middle, one, one.pixels.subarray(0, half)), light: areas.paste(PANEL, screen.loaded.light, one, one.pixels.subarray(half)) }
        screen = { ...screen, loaded }
      } else if (one.kind === 'show' && one.look === 'grey') {
        turned++
        assert.ok(areas.cutOut(PANEL, screen.memory, one).equals(areas.cutOut(PANEL, screen.ink, one)), 'the dots are on the glass')
        screen = { ...screen, photos: [...screen.photos, one], shown: both(screen.shown, screen.loaded, one) }
        assert.ok(screen.photos.length <= 8)
      } else screen = { ...screen, ...obey(screen, one) }
    }
    const step = (isCalm: () => boolean) => {
      const greys = greysIn(page)
      const next = plan(forgetPhotos(ink, greys), page)
      const { send, ink: after } = next.send.length || !greys ? next : planPhotos(next.ink, page, greys, isCalm)
      for (const one of send) assert.ok(ink.underWay.every((other) => !overlap(one, other)), `seed ${seed}`)
      send.forEach(take)
      ink = after
      return send.length
    }
    for (let i = 0; i < 40; i++) {
      const { x, y, width, height } = randomArea(PANEL, roll, 300, 200)
      const area = { x: x & ~15, y, width: (width + 15) & ~15, height }
      const kind = roll(4)
      if (area.x + area.width <= WIDTH && roll(3) === 0) page = photoOn(page, area, (at) => (kind === 0 ? Buffer.alloc(4, 255) : kind === 1 ? MARKS[3] : MARKS[at * 7 % 11 % 4]))
      step(() => roll(3) > 0)
      if (roll(4)) ink = finishAll(ink)
      if (roll(20) === 0) ink = resume(ink)
    }
    do ink = finishAll(ink)
    while (step(() => true))
    assert.ok(screen.ink.equals(page), `seed ${seed}`)
    const greys = greysIn(page) ?? none
    const isWhole = ink.photos.length < 8
    if (isWhole) assert.ok(screen.shown.middle.equals(greys.middle), `seed ${seed}`)
    for (const photo of ink.photos) assert.ok(areas.cutOut(PANEL, screen.shown.light, photo).equals(areas.cutOut(PANEL, greys.light, photo)))
  }
  assert.ok(turned > 100, String(turned))
})

test('a change that touches an area under way waits as a whole, unless a finger drags', () => {
  const [first, second] = [{ x: 400, y: 1088, width: 320, height: 208 }, { x: 656, y: 1088, width: 320, height: 208 }]
  const { ink } = plan(inkOf(blank()), fill(blank(), first))
  const page = fill(fill(blank(), first), second, 0xa5)
  assert.deepEqual(plan(ink, page).send, [])
  assert.deepEqual(plan(ink, page, 'drags').send.map(place), [{ x: 720, y: 1088, width: 256, height: 208 }])
  assert.deepEqual(plan(finishAll(ink), page).send.map(place), [second])
})

test('while a finger scrolls, everything that moves is shown at once, and what comes meanwhile waits for the newest', () => {
  const rows = (y: number) => [0, 1, 2].reduce((page, i) => fill(page, { x: 400, y: y + i * 320, width: 640, height: 32 }), blank())
  const first = plan(inkOf(blank()), rows(160), 'scrolls')
  assert.ok(first.send.length > 1 && first.send.every((one) => one.kind === 'area' && one.waits))
  const show = plan(finishAll(first.ink), rows(192), 'scrolls')
  assert.deepEqual(show.send.map(({ kind }) => kind), ['show'])
  assert.deepEqual(plan(show.ink, rows(192), 'scrolls').send, [])
  const next = plan(finishAll(show.ink), rows(224), 'scrolls')
  const last = plan(finishAll(next.ink), rows(224))
  assert.ok(finishAll(last.ink).standing.equals(rows(224)))
})

test('a deep clean flashes the page as it is, and only when nothing moves', () => {
  const page = fill(blank(), { x: 304, y: 160, width: 64, height: 32 })
  const { ink } = plan(inkOf(blank()), page)
  assert.deepEqual(deepClean(ink).send, [])
  assert.deepEqual(deepClean(newInk()).send, [])
  const flash = deepClean(finishAll(ink))
  assert.deepEqual(flash.send, [{ kind: 'show', number: 2, look: 'flash', x: 0, y: 0, width: WIDTH, height: HEIGHT }])
  assert.deepEqual(deepClean(flash.ink).send, [])
  const after = finishAll(flash.ink)
  assert.ok(isStill(after) && after.standing.equals(page))
  assert.deepEqual(plan(after, page).send, [])
  assert.deepEqual(plan(resume(flash.ink), page).send.filter((one) => one.kind === 'show' && one.look === 'flash'), [])
})

test('half a page can be flashed, to compare', () => {
  const [show] = deepClean(inkOf(blank()), 0.5).send
  assert.deepEqual(place(show), { x: 0, y: 0, width: 944, height: HEIGHT })
  assert.equal((WIDTH - show.width) % PANEL.columns.step, 0)
})

test('a deep clean is due once a night, when nobody touched the screen for a while', () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute)
  const nights = [1, 2, 3].flatMap((day) => Array.from({ length: 24 * 60 }, (_, minute) => at(day, 0, minute)))
  const touched = at(2, 2, 55)
  const flashes = nights.reduce<readonly Date[]>((done, now) => (isDeepCleanDue(now, done.at(-1) ?? null, now < touched ? null : touched) ? [...done, now] : done), [])
  assert.deepEqual(flashes, [at(1, 3), at(2, 3, 5), at(3, 3)])
  assert.equal(isDeepCleanDue(at(1, 3), at(1, 0, 30), null), false)
  assert.equal(isDeepCleanDue(at(1, 5), null, null), false)
})
