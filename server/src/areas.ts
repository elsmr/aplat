export const WIDTH = 1872
export const HEIGHT = 1404
/** The most areas under way at a time. */
export const MOST = 8

const STEP = 16
const ROW = WIDTH / 8
const COLUMNS = WIDTH / STEP
const ROWS = Math.ceil(HEIGHT / STEP)
const MOST_BYTES = 32768
/** Two areas become one when that costs at most this many extra steps of 16 x 16. */
const EXTRA = 64

export type Area = { x: number, y: number, width: number, height: number }
/** One bit per pixel, 8 in a byte, the left one in the high bit, 1 is white. */
export type Picture = Buffer
export type Sending = Area & { number: number, clean: boolean, pixels: Buffer }
/** What the server knows about the ink. */
export type Ink = {
  /** Without the areas that are under way. */
  standing: Picture
  /** With the areas that are under way. */
  shown: Picture
  unknown: readonly Area[]
  underWay: readonly Sending[]
  next: number
}

/** Edges in steps of 16. `right` and `bottom` are just outside. */
type Box = { left: number, top: number, right: number, bottom: number }
/** First and last changed step in a line, -1 for none. */
type Span = readonly [first: number, last: number]

const PAGE: Box = { left: 0, top: 0, right: COLUMNS, bottom: ROWS }

export const blank = (): Picture => Buffer.alloc(ROW * HEIGHT, 0xff)

export const overlap = (a: Area, b: Area) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const toBox = ({ x, y, width, height }: Area): Box => ({
  left: Math.floor(x / STEP), top: Math.floor(y / STEP), right: Math.ceil((x + width) / STEP), bottom: Math.ceil((y + height) / STEP),
})

/** Full width areas become strips of 128 rows. */
const toAreas = ({ left, top, right, bottom }: Box): Area[] => {
  const width = right - left
  const rows = Math.floor(MOST_BYTES / (width * 2 * STEP))
  return Array.from({ length: Math.ceil((bottom - top) / rows) }, (_, i) => {
    const y = (top + i * rows) * STEP
    return { x: left * STEP, y, width: width * STEP, height: Math.min((top + (i + 1) * rows) * STEP, bottom * STEP, HEIGHT) - y }
  })
}

/** One byte per step of 16 x 16, 1 where the pictures differ outside `taken`. */
const differences = (a: Picture, b: Picture, taken: readonly Box[]) => {
  const grid = new Uint8Array(COLUMNS * ROWS)
  for (let y = 0; y < HEIGHT; y++) {
    const start = y * ROW
    if (a.compare(b, start, start + ROW, start, start + ROW) === 0) continue
    const line = Math.floor(y / STEP) * COLUMNS
    for (let i = 0; i < ROW; i++) if (a[start + i] !== b[start + i]) grid[line + (i >> 1)] = 1
  }
  for (const { left, top, right, bottom } of taken) {
    for (let row = top; row < bottom; row++) grid.fill(0, row * COLUMNS + left, row * COLUMNS + right)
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
  const inTheWay = taken.find((t) => t.left < box.right && box.left < t.right && t.top < box.bottom && box.top < t.bottom)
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

/** A screen that just connected: nobody is sure what is on it, but it was probably `standing`. */
export const unknownInk = (standing = blank()): Ink => ({ standing, shown: standing, unknown: wholePage(), underWay: [], next: 1 })

export const finish = (ink: Ink, number: number): Ink => {
  const done = ink.underWay.find((area) => area.number === number)
  if (!done) return ink
  return { ...ink, standing: paste(ink.standing, done, done.pixels), underWay: ink.underWay.filter((area) => area !== done) }
}

export const isStill = (ink: Ink) => !ink.unknown.length && !ink.underWay.length

/** In how many pixels two pictures differ. */
export const countDifferent = (a: Picture, b: Picture) =>
  a.reduce((count, byte, i) => (byte === b[i] ? count : count + (byte ^ b[i]).toString(2).replaceAll('0', '').length), 0)

/** What to send now so that the ink becomes `page`, and the ink after that. */
export const plan = (ink: Ink, page: Picture): { ink: Ink, send: Sending[] } => {
  const room = MOST - ink.underWay.length
  if (room <= 0) return { ink, send: [] }
  const taken = [...ink.underWay, ...ink.unknown].map(toBox)
  const changed = boxes(differences(ink.shown, page, taken), taken, PAGE).flatMap(toAreas)
  const send = [...ink.unknown.map((area) => ({ ...area, clean: true })), ...changed.map((area) => ({ ...area, clean: false }))]
    .slice(0, room)
    .map((area, i) => ({ ...area, number: (ink.next + i) % 2 ** 32, pixels: cutOut(page, area) }))
  if (!send.length) return { ink, send }
  return {
    send,
    ink: {
      ...ink,
      shown: send.reduce((shown, area) => paste(shown, area, area.pixels), ink.shown),
      unknown: ink.unknown.slice(room),
      underWay: [...ink.underWay, ...send],
      next: (ink.next + send.length) % 2 ** 32,
    },
  }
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
