import { GREYS } from '../../kit/picture.js'
import type { Panel, Size } from './panels/panel.ts'

/** The most areas under way at a time. */
export const MOST = 8

const MOST_BYTES = 32768
/** Of each of the two pictures of a photo. It is little, because what a finger does waits behind it for some milliseconds. */
const MOST_GREY_BYTES = 4096
/** The screen keeps no more photos grey at a time. */
const MOST_PHOTOS = 8
/** Two areas become one when that costs at most this many extra pixels. */
const EXTRA = 16384
/** Hours in which nobody minds a flash. */
const NIGHT = { from: 3, to: 5 }
const UNTOUCHED = 10 * 60_000

export type Area = { x: number, y: number, width: number, height: number }
/** One bit per pixel, 8 in a byte, the left one in the high bit, 1 is white. */
export type Picture = Buffer
/**
 * What makes the dots of a photo grey, two pictures. A pixel leaves its black or white where `middle` is 0, and becomes light
 * where `light` is 1, else dark.
 */
export type Greys = { middle: Picture, light: Picture }
/** Goes to the memory of the display chip, and `waits` there for a `Showing` or is shown at once. Of `greys` the two pictures follow each other. */
export type Sending = Area & { kind: 'area' | 'greys', number: number, waits: boolean, pixels: Buffer }
/** Shows what waits in the memory, in one go. */
export type Showing = Area & { kind: 'show', number: number, look: 'plain' | 'flash' | 'grey' }
type Photo = Area & { greys: Greys }
/** A large change on its way to being shown at once. The page may move on meanwhile, this does not. */
type Round = { page: Picture, areas: readonly Area[], toSend: readonly Area[], look: Showing['look'] }
/** What the server knows about the ink. */
export type Ink = {
  panel: Panel
  /** Without what is under way. */
  standing: Picture
  /** With what is under way. */
  shown: Picture
  /** One byte per step of the panel, 1 where nobody knows what the screen shows. */
  unknown: Uint8Array
  underWay: readonly (Sending | Showing)[]
  round: Round | null
  /** Those that are grey. The screen brings them back to dots by itself before it does anything else there. */
  photos: readonly Photo[]
  /** The next ones, and what of them is not in the memory yet. */
  coming: { photos: readonly Photo[], toSend: readonly (Area & { greys: Greys })[] } | null
  /** Nothing of ours was ever shown. */
  isNew: boolean
  next: number
}

/** Edges in columns and steps. `right` and `bottom` are just outside. */
type Box = { left: number, top: number, right: number, bottom: number }
/** First and last changed step in a line, -1 for none. */
type Span = readonly [first: number, last: number]

const columnsOf = ({ width, columns }: Panel) => Math.floor(width / columns.step)
const rowsOf = ({ height, rows }: Panel) => Math.ceil(height / rows.step)
/** What the first column is wider than the others. */
const restOf = ({ width, columns }: Panel) => (columns.from === 'right' ? width % columns.step : 0)
const pageOf = (panel: Panel): Box => ({ left: 0, top: 0, right: columnsOf(panel), bottom: rowsOf(panel) })

export const blank = ({ width, height }: Size): Picture => Buffer.alloc(width / 8 * height, 0xff)

export const overlap = (a: Area, b: Area) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const toBox = (panel: Panel) => ({ x, y, width, height }: Area): Box => {
  const column = (at: number) => at && Math.floor((at - restOf(panel)) / panel.columns.step)
  return { left: column(x), top: Math.floor(y / panel.rows.step), right: column(x + width), bottom: Math.ceil((y + height) / panel.rows.step) }
}

const edge = (panel: Panel, column: number) =>
  (column === columnsOf(panel) ? panel.width : column && column * panel.columns.step + restOf(panel))

const toArea = (panel: Panel) => ({ left, top, right, bottom }: Box): Area => {
  const [x, y] = [edge(panel, left), top * panel.rows.step]
  return { x, y, width: edge(panel, right) - x, height: Math.min(bottom * panel.rows.step, panel.height) - y }
}

/** The smallest area around this one that the panel can change. */
export const aligned = (panel: Panel, area: Area) => {
  const right = Array.from({ length: columnsOf(panel) + 1 }, (_, column) => column).find((column) => edge(panel, column) >= area.x + area.width)!
  return toArea(panel)({ ...toBox(panel)(area), right })
}

const meet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** Strips that fit in one message. */
const toAreas = (panel: Panel, most = MOST_BYTES) => (box: Box): Area[] => {
  const rows = Math.floor(most / (toArea(panel)(box).width / 8 * panel.rows.step))
  return Array.from({ length: Math.ceil((box.bottom - box.top) / rows) }, (_, i) =>
    toArea(panel)({ ...box, top: box.top + i * rows, bottom: Math.min(box.top + (i + 1) * rows, box.bottom) }))
}

const fill = (panel: Panel, grid: Uint8Array, boxes: readonly Box[], value: 0 | 1) => {
  const columns = columnsOf(panel)
  const result = Uint8Array.from(grid)
  for (const { left, top, right, bottom } of boxes) {
    for (let row = top; row < bottom; row++) result.fill(value, row * columns + left, row * columns + right)
  }
  return result
}

/** `unknown` and every step where the pictures differ. */
const differences = (panel: Panel, a: Picture, b: Picture, unknown: Uint8Array) => {
  const grid = Uint8Array.from(unknown)
  const row = panel.width / 8
  const columns = columnsOf(panel)
  const edges = Array.from({ length: columns + 1 }, (_, column) => edge(panel, column) / 8)
  for (let y = 0; y < panel.height; y++) {
    const start = y * row
    if (a.compare(b, start, start + row, start, start + row) === 0) continue
    const line = Math.floor(y / panel.rows.step) * columns
    for (let column = 0; column < columns; column++) {
      const end = start + edges[column + 1]
      for (let i = start + edges[column]; i < end && !grid[line + column]; i++) if (a[i] !== b[i]) grid[line + column] = 1
    }
  }
  return grid
}

const spansOf = (width: number, grid: Uint8Array, { left, top, right, bottom }: Box): { rows: Span[], columns: Span[] } => {
  const rows = Array.from({ length: bottom - top }, () => [-1, -1] as [number, number])
  const columns = Array.from({ length: right - left }, () => [-1, -1] as [number, number])
  for (let y = 0; y < rows.length; y++) for (let x = 0; x < columns.length; x++) {
    if (!grid[(top + y) * width + left + x]) continue
    if (rows[y][0] < 0) rows[y][0] = x
    rows[y][1] = x
    if (columns[x][0] < 0) columns[x][0] = y
    columns[x][1] = y
  }
  return { rows, columns }
}

const isHit = ([first]: Span) => first >= 0

/** For each line: the size of the smallest box around the changes up to there. */
const sizes = (spans: readonly Span[]) => {
  let [first, last, lines] = [Infinity, -1, 0]
  return spans.map((span, i) => {
    if (isHit(span)) [first, last, lines] = [Math.min(first, span[0]), Math.max(last, span[1]), i + 1]
    return lines && (last - first + 1) * lines
  })
}

/** For each cut between two lines: the size of the boxes on both sides together. */
const costs = (spans: readonly Span[]) => {
  const before = sizes(spans)
  const after = sizes(spans.toReversed()).toReversed()
  return after.slice(1).map((size, i) => before[i] + size)
}

/** Boxes around all changes that stay clear of `taken` and of each other: cut in two for as long as that saves enough. */
const boxes = (panel: Panel, grid: Uint8Array, taken: readonly Box[] = [], around = pageOf(panel)): Box[] => {
  const spans = spansOf(columnsOf(panel), grid, around)
  if (!spans.rows.some(isHit)) return []
  const box = {
    left: around.left + spans.columns.findIndex(isHit), right: around.left + spans.columns.findLastIndex(isHit) + 1,
    top: around.top + spans.rows.findIndex(isHit), bottom: around.top + spans.rows.findLastIndex(isHit) + 1,
  }
  const tight = spansOf(columnsOf(panel), grid, box)
  const cuts = [
    ...costs(tight.rows).map((cost, i) => ({ cost, side: 'top', at: box.top + i + 1 })),
    ...costs(tight.columns).map((cost, i) => ({ cost, side: 'left', at: box.left + i + 1 })),
  ]
  const inTheWay = taken.find((other) => meet(box, other))
  const allowed = inTheWay
    ? cuts.filter(({ side, at }) => (side === 'top' ? [inTheWay.top, inTheWay.bottom] : [inTheWay.left, inTheWay.right]).includes(at))
    : cuts.filter(({ cost }) => ((box.right - box.left) * (box.bottom - box.top) - cost) * panel.columns.step * panel.rows.step > EXTRA)
  if (!allowed.length) return [box]
  const { side, at } = allowed.reduce((best, cut) => (cut.cost < best.cost ? cut : best))
  const halves = side === 'top' ? [{ ...box, bottom: at }, { ...box, top: at }] : [{ ...box, right: at }, { ...box, left: at }]
  return halves.flatMap((half) => boxes(panel, grid, taken, half))
}

export const cutOut = (size: Size, picture: Picture, { x, y, width, height }: Area) => {
  const row = size.width / 8
  return Buffer.concat(Array.from({ length: height }, (_, i) => picture.subarray((y + i) * row + x / 8, (y + i) * row + (x + width) / 8)))
}

export const paste = (size: Size, picture: Picture, { x, y, width, height }: Area, pixels: Buffer): Picture => {
  const result = Buffer.from(picture)
  for (let i = 0; i < height; i++) result.set(pixels.subarray(i * width / 8, (i + 1) * width / 8), ((y + i) * size.width + x) / 8)
  return result
}

export const wholePage = (panel: Panel) => toAreas(panel)(pageOf(panel))

export const newInk = (panel: Panel): Ink => ({
  panel, standing: blank(panel), shown: blank(panel),
  unknown: new Uint8Array(columnsOf(panel) * rowsOf(panel)).fill(1), underWay: [], round: null, photos: [], coming: null, isNew: true, next: 1,
})

/** The same screen after a dropout: what was under way may or may not have arrived. */
export const resume = (ink: Ink): Ink => ({
  ...ink,
  shown: ink.standing,
  unknown: fill(ink.panel, ink.unknown, [...ink.underWay, ...ink.round?.areas ?? [], ...ink.photos].map(toBox(ink.panel)), 1),
  underWay: [],
  round: null,
  photos: [],
  coming: null,
})

/**
 * The screen went on alone, and drew on these areas. `below` is the page that is there otherwise: what it had from us before
 * (`same`), or null when nobody knows it. Then all of it is drawn again, but without a flash, because the chip still knows it.
 */
export const foundAgain = (ink: Ink, below: Picture | 'same' | null, drawn: readonly Area[]): Ink => {
  const known = below === 'same' ? ink : { ...newInk(ink.panel), next: ink.next, isNew: false }
  if (below === null) return known
  const start = below === 'same' ? known : { ...known, standing: below, shown: below, unknown: new Uint8Array(known.unknown.length) }
  return { ...start, unknown: fill(ink.panel, start.unknown, drawn.map(toBox(ink.panel)), 1) }
}

export const finish = (ink: Ink, number: number): Ink => {
  const done = ink.underWay.find((one) => one.number === number)
  if (!done) return ink
  const underWay = ink.underWay.filter((one) => one !== done)
  if (done.kind === 'show') return { ...ink, underWay, standing: paste(ink.panel, ink.standing, done, cutOut(ink.panel, ink.shown, done)), round: null }
  return { ...ink, underWay, standing: done.waits ? ink.standing : paste(ink.panel, ink.standing, done, done.pixels) }
}

/** Is there something that has to be finished before the ink can rest? */
export const isInTheMiddle = (ink: Ink) => ink.round !== null || ink.unknown.includes(1)

export const isStill = (ink: Ink) => !isInTheMiddle(ink) && !ink.underWay.length

/** In how many pixels two pictures differ. */
export const countDifferent = (a: Picture, b: Picture) =>
  a.reduce((count, byte, i) => (byte === b[i] ? count : count + (byte ^ b[i]).toString(2).replaceAll('0', '').length), 0)

const numberAfter = (number: number, more: number) => (number + more) % 2 ** 32

const sendAreas = (ink: Ink, page: Picture, areas: readonly Area[], waits: boolean) => {
  const send = areas.map((area, i): Sending => ({ ...area, kind: 'area', waits, number: numberAfter(ink.next, i), pixels: cutOut(ink.panel, page, area) }))
  return { send, ink: { ...ink, underWay: [...ink.underWay, ...send], next: numberAfter(ink.next, send.length) } }
}

const pasteAll = (size: Size, picture: Picture, page: Picture, areas: readonly Area[]) =>
  areas.reduce((result, area) => paste(size, result, area, cutOut(size, page, area)), picture)

const around = (areas: readonly Area[]): Area => {
  const [x, y] = [Math.min(...areas.map((area) => area.x)), Math.min(...areas.map((area) => area.y))]
  return { x, y, width: Math.max(...areas.map((area) => area.x + area.width)) - x, height: Math.max(...areas.map((area) => area.y + area.height)) - y }
}

/** First all areas into the memory, then one `show` for all of them. */
const goOn = (ink: Ink, round: Round): Plan => {
  if (round.toSend.length) {
    const room = MOST - ink.underWay.length
    const sent = sendAreas(ink, round.page, round.toSend.slice(0, room), true)
    return { ...sent, ink: { ...sent.ink, round: { ...round, toSend: round.toSend.slice(room) } } }
  }
  if (ink.underWay.length) return { ink, send: [] }
  const show: Showing = { ...around(round.areas), kind: 'show', number: ink.next, look: round.look }
  return {
    send: [show],
    ink: {
      ...ink, underWay: [show], next: numberAfter(ink.next, 1), isNew: false,
      shown: pasteAll(ink.panel, ink.shown, round.page, round.areas), unknown: fill(ink.panel, ink.unknown, round.areas.map(toBox(ink.panel)), 0),
    },
  }
}

export type Plan = { ink: Ink, send: readonly (Sending | Showing)[] }

/** Without the photos that go back to dots because of what is sent. */
const withoutPhotos = ({ ink, send }: Plan): Plan => {
  const stays = (photo: Area) => !send.some((one) => overlap(one, photo))
  return { send, ink: { ...ink, photos: ink.photos.filter(stays), coming: ink.coming?.photos.every(stays) ? ink.coming : null } }
}

/** The strongest cleaning there is: the page goes to black, to white and back, all of it or a `share` from the left. */
export const deepClean = (ink: Ink, share = 1): Plan => {
  if (!isStill(ink)) return { ink, send: [] }
  const page = pageOf(ink.panel)
  const part = { ...page, right: Math.ceil(page.right * share) }
  const show: Showing = { ...toArea(ink.panel)(part), kind: 'show', number: ink.next, look: 'flash' }
  return withoutPhotos({ send: [show], ink: { ...ink, underWay: [show], next: numberAfter(ink.next, 1) } })
}

/** Once a day, at night, when nobody touched the screen for a while. One that `flashed` today, for any reason, is clean. */
export const isDeepCleanDue = (now: Date, flashed: Date | null, touched: Date | null) =>
  now.getHours() >= NIGHT.from && now.getHours() < NIGHT.to
  && flashed?.toDateString() !== now.toDateString()
  && !(touched && now.getTime() - touched.getTime() < UNTOUCHED)

/**
 * What to send now so that the ink becomes `page`, and the ink after that.
 *
 * A change that touches one under way waits as a whole, so that nothing is ever seen cut off.
 * While a finger drags, its free part goes ahead, because following the finger matters more then.
 * While it scrolls, all goes at once, else some lines would be further than others. What the page was meanwhile is never sent.
 */
export const plan = (ink: Ink, page: Picture, finger: 'drags' | 'scrolls' | null = null): Plan => withoutPhotos(planPage(ink, page, finger))
const planPage = (ink: Ink, page: Picture, finger: 'drags' | 'scrolls' | null): Plan => {
  if (ink.round) return goOn(ink, ink.round)
  const { panel } = ink
  const changes = differences(panel, ink.shown, page, ink.unknown)
  if (!changes.includes(1)) return { ink, send: [] }
  const whole = boxes(panel, changes)
  const areas = whole.flatMap(toAreas(panel))
  const isLarge = areas.reduce((sum, { width, height }) => sum + width * height, 0) > panel.width * panel.height / 4
  if (isLarge || areas.length > MOST || finger === 'scrolls') {
    if (ink.underWay.length) return { ink, send: [] }
    const round: Round = { page, areas, toSend: areas, look: ink.isNew ? 'flash' : 'plain' }
    return goOn({ ...ink, round }, round)
  }
  const taken = ink.underWay.map(toBox(panel))
  const free = finger === 'drags' && taken.length
    ? boxes(panel, fill(panel, changes, taken, 0), taken)
    : whole.filter((box) => !taken.some((other) => meet(box, other)))
  const now = free.flatMap(toAreas(panel)).slice(0, MOST - ink.underWay.length)
  if (!now.length) return { ink, send: [] }
  const sent = sendAreas(ink, page, now, false)
  const sentBoxes = now.map(toBox(panel))
  return { ...sent, ink: { ...sent.ink, shown: pasteAll(panel, ink.shown, page, now), unknown: fill(panel, ink.unknown, sentBoxes, 0) } }
}

const cutGreys = (size: Size, { middle, light }: Greys, area: Area): Greys => ({ middle: cutOut(size, middle, area), light: cutOut(size, light, area) })
const sameGreys = (a: Greys, b: Greys) => a.middle.equals(b.middle) && a.light.equals(b.light)

/** A photo that the page does not have any more can still have the same dots: a light one on a page that is white now. So its place is drawn again. */
export const forgetPhotos = (ink: Ink, greys: Greys | null): Ink => {
  const old = ink.photos.filter((photo) => !greys || !sameGreys(photo.greys, cutGreys(ink.panel, greys, photo)))
  if (!old.length || ink.round) return ink
  return { ...ink, photos: ink.photos.filter((photo) => !old.includes(photo)), unknown: fill(ink.panel, ink.unknown, old.map(toBox(ink.panel)), 1) }
}

/** The photos of the page that are only dots yet. */
const photosIn = (ink: Ink, page: Picture, greys: Greys, isCalm: (area: Area) => boolean): Photo[] => {
  const { panel } = ink
  const taken = ink.photos.map(toBox(panel))
  const grid = fill(panel, differences(panel, greys.middle, blank(panel), new Uint8Array(ink.unknown.length)), taken, 0)
  const isDrawn = (area: Area) => !ink.underWay.some((one) => overlap(one, area)) && cutOut(panel, ink.shown, area).equals(cutOut(panel, page, area))
  return boxes(panel, grid, taken).map(toArea(panel)).filter((area) => isCalm(area) && isDrawn(area))
    .slice(0, MOST_PHOTOS - ink.photos.length).map((area) => ({ ...area, greys: cutGreys(panel, greys, area) }))
}

/**
 * What to send now so that photos that are calm turn grey. For when `plan` has nothing to send.
 *
 * One small strip after the other goes to the memory, and only then all photos turn at once.
 */
export const planPhotos = (ink: Ink, page: Picture, greys: Greys, isCalm: (area: Area) => boolean): Plan => {
  const { panel } = ink
  const isBusy = ink.underWay.some((one) => one.kind === 'greys' || (one.kind === 'show' && one.look === 'grey'))
  if (ink.round || isBusy || ink.unknown.includes(1)) return { ink, send: [] }
  const goesOn = ink.coming?.photos.every((photo) => isCalm(photo) && sameGreys(photo.greys, cutGreys(panel, greys, photo)))
  const photos = goesOn ? ink.coming!.photos : photosIn(ink, page, greys, isCalm)
  if (!photos.length) return { ink: { ...ink, coming: null }, send: [] }
  const strips = () => photos.map(toBox(panel)).flatMap(toAreas(panel, MOST_GREY_BYTES)).map((area) => ({ ...area, greys: cutGreys(panel, greys, area) }))
  const [strip, ...toSend] = goesOn ? ink.coming!.toSend : strips()
  if (strip) {
    const { greys: { middle, light }, ...area } = strip
    const sent: Sending = { ...area, kind: 'greys', waits: true, number: ink.next, pixels: Buffer.concat([middle, light]) }
    return { send: [sent], ink: { ...ink, underWay: [...ink.underWay, sent], next: numberAfter(ink.next, 1), coming: { photos, toSend } } }
  }
  const send = photos.map(({ greys: _, ...area }, i): Showing => ({ ...area, kind: 'show', look: 'grey', number: numberAfter(ink.next, i) }))
  return { send, ink: { ...ink, underWay: [...ink.underWay, ...send], next: numberAfter(ink.next, send.length), photos: [...ink.photos, ...photos], coming: null } }
}

/** What belongs to a picture of a page with photos. A picture itself is only dots, and most of all that handles one needs no more. */
const greysOf = new WeakMap<Picture, Greys>()
export const greysIn = (picture: Picture): Greys | null => greysOf.get(picture) ?? null

/** Whether a pixel of this colour becomes light. */
const LIGHT = new Map(GREYS.map(({ isLight, colour: [red, green, blue] }) => [(0xff000000 | red << 16 | green << 8 | blue) >>> 0, isLight]))
/** How much more green than blue is in each of them, to pass over nearly all other pixels in no time. */
const GREENER = GREYS[0].colour[1] - GREYS[0].colour[2]

/** The greys of a part of a colour picture. Null when it has none. */
const readGreys = (from: Uint32Array): Greys | null => {
  let greys: Greys | null = null
  for (let i = 0; i < from.length; i++) {
    if ((from[i] >>> 8 & 255) - (from[i] & 255) !== GREENER) continue
    const isLight = LIGHT.get(from[i])
    if (isLight === undefined) continue
    greys ??= { middle: Buffer.alloc(from.length / 8, 0xff), light: Buffer.alloc(from.length / 8, 0xff) }
    greys.middle[i >> 3] &= ~(0x80 >> (i & 7))
    if (!isLight) greys.light[i >> 3] &= ~(0x80 >> (i & 7))
  }
  return greys
}

/** 1 when a pixel (blue in the low byte, then green and red) is at least half as bright as white. */
const isLight = (pixel: number) => ((pixel & 255) * 18 + (pixel >>> 8 & 255) * 183 + (pixel >>> 16 & 255) * 55) >>> 15

/** Puts a part of a colour picture (blue, green, red, alpha) into a page as black and white, and what is a photo there into `greysIn`. */
export const pasteColours = (size: Size, picture: Picture, area: Area, colours: Buffer): Picture => {
  const from = new Uint32Array(colours.buffer, colours.byteOffset, area.width * area.height)
  const pixels = Buffer.alloc(from.length / 8)
  for (let i = 0; i < pixels.length; i++) {
    let byte = 0
    for (let bit = 0; bit < 8; bit++) byte = byte << 1 | isLight(from[i * 8 + bit])
    pixels[i] = byte
  }
  const result = paste(size, picture, area, pixels)
  const [before, now] = [greysIn(picture), readGreys(from)]
  if (before || now) {
    const pasted = (what: keyof Greys) => paste(size, before?.[what] ?? blank(size), area, now?.[what] ?? blank(area))
    const middle = pasted('middle')
    if (!middle.equals(blank(size))) greysOf.set(result, { middle, light: pasted('light') })
  }
  return result
}
