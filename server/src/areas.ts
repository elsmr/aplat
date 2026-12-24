export const WIDTH = 1872
export const HEIGHT = 1404
/** The most areas under way at a time. */
export const MOST = 8

const STEP = 16
/**
 * The display chip starts an area only at a multiple of 32 pixels and shifts any other without a word.
 * It counts from the right, because the panel is mounted mirrored, so the first column is 48 wide.
 */
const COLUMN = 32
const REST = WIDTH % COLUMN
const ROW = WIDTH / 8
const COLUMNS = Math.floor(WIDTH / COLUMN)
const ROWS = Math.ceil(HEIGHT / STEP)
const MOST_BYTES = 32768
/** Two areas become one when that costs at most this many extra steps of 32 x 16. */
const EXTRA = 32

export type Area = { x: number, y: number, width: number, height: number }
/** One bit per pixel, 8 in a byte, the left one in the high bit, 1 is white. */
export type Picture = Buffer
/** Goes to the memory of the display chip, and `waits` there for a `Showing` or is shown at once. */
export type Sending = Area & { kind: 'area', number: number, waits: boolean, pixels: Buffer }
/** Shows what waits in the memory, in one go. */
export type Showing = Area & { kind: 'show', number: number, look: 'plain' | 'refresh' | 'flash' }
/** A large change on its way to being shown at once. The page may move on meanwhile, this does not. */
type Round = { page: Picture, areas: readonly Area[], toSend: readonly Area[], look: Showing['look'] }
/** What the server knows about the ink. */
export type Ink = {
  /** Without what is under way. */
  standing: Picture
  /** With what is under way. */
  shown: Picture
  /** One byte per step of 32 x 16, 1 where nobody knows what the screen shows. */
  unknown: Uint8Array
  /** The same steps, 1 where something changed without a refresh and may have left traces. */
  traces: Uint8Array
  underWay: readonly (Sending | Showing)[]
  round: Round | null
  /** Nothing of ours was ever shown. */
  isNew: boolean
  next: number
}

/** Edges in columns and steps. `right` and `bottom` are just outside. */
type Box = { left: number, top: number, right: number, bottom: number }
/** First and last changed step in a line, -1 for none. */
type Span = readonly [first: number, last: number]

const PAGE: Box = { left: 0, top: 0, right: COLUMNS, bottom: ROWS }
/** From here on a change is shown at once, in pixels. */
const MUCH = WIDTH * HEIGHT / 4

export const blank = (): Picture => Buffer.alloc(ROW * HEIGHT, 0xff)

export const overlap = (a: Area, b: Area) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const toBox = ({ x, y, width, height }: Area): Box => ({
  left: x && (x - REST) / COLUMN, top: Math.floor(y / STEP), right: (x + width - REST) / COLUMN, bottom: Math.ceil((y + height) / STEP),
})

const edge = (column: number) => column && column * COLUMN + REST

const toArea = ({ left, top, right, bottom }: Box): Area => {
  const [x, y] = [edge(left), top * STEP]
  return { x, y, width: edge(right) - x, height: Math.min(bottom * STEP, HEIGHT) - y }
}

const meet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** Full width areas become strips of 128 rows. */
const toAreas = ({ left, top, right, bottom }: Box): Area[] => {
  const x = edge(left)
  const width = edge(right) - x
  const rows = Math.floor(MOST_BYTES / (width / 8 * STEP))
  return Array.from({ length: Math.ceil((bottom - top) / rows) }, (_, i) => {
    const y = (top + i * rows) * STEP
    return { x, y, width, height: Math.min((top + (i + 1) * rows) * STEP, bottom * STEP, HEIGHT) - y }
  })
}

const fill = (grid: Uint8Array, boxes: readonly Box[], value: 0 | 1) => {
  const result = Uint8Array.from(grid)
  for (const { left, top, right, bottom } of boxes) {
    for (let row = top; row < bottom; row++) result.fill(value, row * COLUMNS + left, row * COLUMNS + right)
  }
  return result
}

/** `unknown` and every step where the pictures differ. */
const differences = (a: Picture, b: Picture, unknown: Uint8Array) => {
  const grid = Uint8Array.from(unknown)
  for (let y = 0; y < HEIGHT; y++) {
    const start = y * ROW
    if (a.compare(b, start, start + ROW, start, start + ROW) === 0) continue
    const line = Math.floor(y / STEP) * COLUMNS
    for (let i = 0; i < ROW; i++) if (a[start + i] !== b[start + i]) grid[line + Math.max((i * 8 - REST) >> 5, 0)] = 1
  }
  return grid
}

const spansOf = (grid: Uint8Array, { left, top, right, bottom }: Box): { rows: Span[], columns: Span[] } => {
  const rows = Array.from({ length: bottom - top }, () => [-1, -1] as [number, number])
  const columns = Array.from({ length: right - left }, () => [-1, -1] as [number, number])
  for (let y = 0; y < rows.length; y++) for (let x = 0; x < columns.length; x++) {
    if (!grid[(top + y) * COLUMNS + left + x]) continue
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
const boxes = (grid: Uint8Array, taken: readonly Box[], around: Box): Box[] => {
  const spans = spansOf(grid, around)
  if (!spans.rows.some(isHit)) return []
  const box = {
    left: around.left + spans.columns.findIndex(isHit), right: around.left + spans.columns.findLastIndex(isHit) + 1,
    top: around.top + spans.rows.findIndex(isHit), bottom: around.top + spans.rows.findLastIndex(isHit) + 1,
  }
  const tight = spansOf(grid, box)
  const cuts = [
    ...costs(tight.rows).map((cost, i) => ({ cost, side: 'top', at: box.top + i + 1 })),
    ...costs(tight.columns).map((cost, i) => ({ cost, side: 'left', at: box.left + i + 1 })),
  ]
  const inTheWay = taken.find((other) => meet(box, other))
  const allowed = inTheWay
    ? cuts.filter(({ side, at }) => (side === 'top' ? [inTheWay.top, inTheWay.bottom] : [inTheWay.left, inTheWay.right]).includes(at))
    : cuts.filter(({ cost }) => (box.right - box.left) * (box.bottom - box.top) - cost > EXTRA)
  if (!allowed.length) return [box]
  const { side, at } = allowed.reduce((best, cut) => (cut.cost < best.cost ? cut : best))
  const halves = side === 'top' ? [{ ...box, bottom: at }, { ...box, top: at }] : [{ ...box, right: at }, { ...box, left: at }]
  return halves.flatMap((half) => boxes(grid, taken, half))
}

const cutOut = (picture: Picture, { x, y, width, height }: Area) =>
  Buffer.concat(Array.from({ length: height }, (_, i) => picture.subarray((y + i) * ROW + x / 8, (y + i) * ROW + (x + width) / 8)))

export const paste = (picture: Picture, { x, y, width, height }: Area, pixels: Buffer): Picture => {
  const result = Buffer.from(picture)
  for (let i = 0; i < height; i++) pixels.copy(result, (y + i) * ROW + x / 8, i * width / 8, (i + 1) * width / 8)
  return result
}

export const wholePage = () => toAreas(PAGE)

export const newInk = (): Ink => ({
  standing: blank(), shown: blank(), unknown: new Uint8Array(COLUMNS * ROWS).fill(1), traces: new Uint8Array(COLUMNS * ROWS), underWay: [], round: null, isNew: true, next: 1,
})

/** The same screen after a dropout: what was under way may or may not have arrived. */
export const resume = (ink: Ink): Ink => ({
  ...ink,
  shown: ink.standing,
  unknown: fill(ink.unknown, [...ink.underWay, ...ink.round?.areas ?? []].map(toBox), 1),
  underWay: [],
  round: null,
})

export const finish = (ink: Ink, number: number): Ink => {
  const done = ink.underWay.find((one) => one.number === number)
  if (!done) return ink
  const underWay = ink.underWay.filter((one) => one !== done)
  if (done.kind === 'show') return { ...ink, underWay, standing: paste(ink.standing, done, cutOut(ink.shown, done)), round: null }
  return { ...ink, underWay, standing: done.waits ? ink.standing : paste(ink.standing, done, done.pixels) }
}

/** Is there something that has to be finished before the ink can rest? */
export const isInTheMiddle = (ink: Ink) => ink.round !== null || ink.unknown.includes(1)

export const isStill = (ink: Ink) => !isInTheMiddle(ink) && !ink.underWay.length

/** In how many pixels two pictures differ. */
export const countDifferent = (a: Picture, b: Picture) =>
  a.reduce((count, byte, i) => (byte === b[i] ? count : count + (byte ^ b[i]).toString(2).replaceAll('0', '').length), 0)

const numberAfter = (number: number, more: number) => (number + more) % 2 ** 32

const sendAreas = (ink: Ink, page: Picture, areas: readonly Area[], waits: boolean) => {
  const send = areas.map((area, i): Sending => ({ ...area, kind: 'area', waits, number: numberAfter(ink.next, i), pixels: cutOut(page, area) }))
  return { send, ink: { ...ink, underWay: [...ink.underWay, ...send], next: numberAfter(ink.next, send.length) } }
}

const pasteAll = (picture: Picture, page: Picture, areas: readonly Area[]) =>
  areas.reduce((result, area) => paste(result, area, cutOut(page, area)), picture)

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
  const box = toBox(show)
  return {
    send: [show],
    ink: {
      ...ink, underWay: [show], next: numberAfter(ink.next, 1), isNew: false,
      shown: pasteAll(ink.shown, round.page, round.areas), unknown: fill(ink.unknown, round.areas.map(toBox), 0),
      traces: fill(ink.traces, [box], round.look === 'plain' ? 1 : 0),
    },
  }
}

export type Plan = { ink: Ink, send: readonly (Sending | Showing)[] }

/** Refreshes where traces may be, when nothing else is going on. */
export const clean = (ink: Ink): Plan => {
  if (!isStill(ink)) return { ink, send: [] }
  const dirty = boxes(ink.traces, [], PAGE).slice(0, MOST)
  const send = dirty.map((box, i): Showing => ({ ...toArea(box), kind: 'show', number: numberAfter(ink.next, i), look: 'refresh' }))
  return { send, ink: { ...ink, underWay: send, next: numberAfter(ink.next, send.length), traces: fill(ink.traces, dirty, 0) } }
}

/**
 * What to send now so that the ink becomes `page`, and the ink after that.
 *
 * A change that touches one under way waits as a whole, so that nothing is ever seen cut off.
 * While a finger drags, its free part goes ahead, because following the finger matters more then.
 */
export const plan = (ink: Ink, page: Picture, isDragging = false): Plan => {
  if (ink.round) return goOn(ink, ink.round)
  const changes = differences(ink.shown, page, ink.unknown)
  if (!changes.includes(1)) return { ink, send: [] }
  const whole = boxes(changes, [], PAGE)
  const areas = whole.flatMap(toAreas)
  const isLarge = areas.reduce((sum, { width, height }) => sum + width * height, 0) > MUCH
  if (isLarge || areas.length > MOST) {
    if (ink.underWay.length) return { ink, send: [] }
    const round: Round = { page, areas, toSend: areas, look: ink.isNew ? 'flash' : isLarge ? 'refresh' : 'plain' }
    return goOn({ ...ink, round }, round)
  }
  const taken = ink.underWay.map(toBox)
  const free = isDragging && taken.length
    ? boxes(fill(changes, taken, 0), taken, PAGE)
    : whole.filter((box) => !taken.some((other) => meet(box, other)))
  const now = free.flatMap(toAreas).slice(0, MOST - ink.underWay.length)
  if (!now.length) return { ink, send: [] }
  const sent = sendAreas(ink, page, now, false)
  return { ...sent, ink: { ...sent.ink, shown: pasteAll(ink.shown, page, now), unknown: fill(ink.unknown, now.map(toBox), 0), traces: fill(ink.traces, now.map(toBox), 1) } }
}

/** 1 when a pixel (blue in the low byte, then green and red) is at least half as bright as white. */
const isLight = (pixel: number) => ((pixel & 255) * 18 + (pixel >>> 8 & 255) * 183 + (pixel >>> 16 & 255) * 55) >>> 15

/** Puts a part of a colour picture (blue, green, red, alpha) into a page as black and white. */
export const pasteColours = (picture: Picture, area: Area, colours: Buffer): Picture => {
  const from = new Uint32Array(colours.buffer, colours.byteOffset, area.width * area.height)
  const pixels = Buffer.alloc(from.length / 8)
  for (let i = 0; i < pixels.length; i++) {
    let byte = 0
    for (let bit = 0; bit < 8; bit++) byte = byte << 1 | isLight(from[i * 8 + bit])
    pixels[i] = byte
  }
  return paste(picture, area, pixels)
}
