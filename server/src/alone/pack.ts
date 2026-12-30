/** Packs a page so that a screen can go on with it alone. `protocol/src/alone/page.rs` reads it. */
import { createHash } from 'node:crypto'
import lz4 from 'lz4-napi'
import { aligned, cutOut, paste, wholePage } from '../areas.ts'
import type { Area, Picture } from '../areas.ts'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import type { Size } from '@elsmr/eink-devices'
import { areaOnGlass, pictureOnGlass } from '../screens/turned.ts'
import type { Turn } from '../screens/picture.ts'
import { areaMessage } from '../protocol.ts'
import type { Zone } from '../protocol.ts'

/** Most bytes of a piece before packing. */
const MOST_IN_AREA = 8192
const MOST_IN_SIGN = 4096
const KINDS = ['clock', 'minutes', 'seconds', 'until'] as const
/** The screen has room for so many. */
const MOST_PARTS = 6
const MOST_SIGNS = 8
export const SIGNS = [...'0123456789:']

export type Place = { x: number, y: number, width: number, height: number }
export type Font = Readonly<Record<string, string>>
/** What `findTouches` gives. */
export type Touch = Place & { says: string }
/** In pixels. A button around a text that counts gets a little wider or narrower all the time. */
const NEAR = 16
/** What to go on with: the touches from before while they are about the same, because a screen would store new ones again. */
export const sameTouches = (before: readonly Touch[], now: readonly Touch[]): readonly Touch[] => {
  const isNear = (one: Touch, other: Touch) => one.says === other.says && (['x', 'y', 'width', 'height'] as const).every((side) => Math.abs(one[side] - other[side]) <= NEAR)
  return before.length === now.length && now.every((one, i) => isNear(one, before[i])) ? before : now
}
/** What `findMarks` gives. `places` are those of the signs, or the one that is only true until a `moment` (in seconds since 1970). */
/** `said` is the text on the page. */
type Digits = { kind: 'clock' | 'minutes' | 'seconds', said: string, font: Font, size: number }
export type Mark = { moment: number, places: Place[], spacing: number } & ({ kind: 'until' } | Digits)
/**
 * The eleven signs of a font, all the same size, 1 for ink. `apart` is what is left of each, and `top` how much of a line is above
 * them: digits have no tails, so without that a tight line would lose the tops of the letters below it.
 */
export type Signs = Size & { apart: number, top: number, ink: readonly Buffer[] }
/** Digits that the screen can draw while it is connected too, see `own.ts`. `boxes` are what it draws again at every tick. */
export type Own = { marks: readonly (Mark & Digits)[], places: readonly Area[], boxes: readonly Area[], ground: Picture }
/** `picture` is what the screen has when all its parts are gone. `own` is missing when it has to leave the digits to us. */
export type Packed = { name: Buffer, bytes: Buffer, picture: Picture | null, own?: Own }

const u16 = (...values: number[]) => {
  const bytes = Buffer.alloc(values.length * 2)
  values.forEach((value, i) => bytes.writeUInt16LE(value, i * 2))
  return bytes
}
const piece = (...parts: Buffer[]) => {
  const bytes = Buffer.concat(parts)
  return Buffer.concat([u16(bytes.length), bytes])
}
const strips = ({ x, y, width, height }: Area, most: number): Area[] => {
  const rows = Math.floor(most / (width / 8))
  return Array.from({ length: Math.ceil(height / rows) }, (_, i) => ({ x, y: y + i * rows, width, height: Math.min(rows, height - i * rows) }))
}
const areas = (panel: Panel, picture: Picture, area: Area) =>
  strips(area, MOST_IN_AREA).map((strip) => piece(areaMessage({ ...strip, kind: 'area', number: 0, waits: true, pixels: cutOut(panel, picture, strip) })))

const isWhite = ({ width }: Size, picture: Picture, x: number, y: number) => (picture[(y * width + x) >> 3] & 0x80 >> (x & 7)) !== 0

/** The area around all places of a mark, or around its signs when they are known. Letters may lean over the edge of their places. */
const areaOf = ({ width, height }: Size, mark: Mark, signs: Signs | null): Area => {
  const more = Math.ceil(Math.abs(mark.spacing)) + 2
  const rows = mark.places.map(({ y, height }) => (signs ? [y + signs.top, y + signs.top + signs.height] : [y, y + height]))
  const [left, top] = [Math.min(...mark.places.map(({ x }) => x)) - more, Math.min(...rows.map(([first]) => first))]
  const [right, bottom] = [Math.max(...mark.places.map(({ x, width }) => x + width)) + more, Math.max(...rows.map(([, last]) => last))]
  const [x, y] = [Math.max(0, Math.floor(left)), Math.max(0, Math.floor(top))]
  return { x, y, width: Math.min(width, Math.ceil(right)) - x, height: Math.min(height, Math.ceil(bottom)) - y }
}

/** Fills a place with the colour of its corner, where no letter reaches. */
export const empty = (size: Size, picture: Picture, area: Area): Picture => {
  const fill = isWhite(size, picture, area.x, area.y)
  const result = Buffer.from(picture)
  for (let y = area.y; y < area.y + area.height; y++) for (let x = area.x; x < area.x + area.width; x++) {
    const at = (y * size.width + x) >> 3
    result[at] = fill ? result[at] | 0x80 >> (x & 7) : result[at] & ~(0x80 >> (x & 7))
  }
  return result
}

const packSigns = ({ width, height, ink }: Size & Pick<Signs, 'ink'>) => ink.flatMap((bits, which) => strips({ x: 0, y: 0, width, height }, MOST_IN_SIGN).map((strip) => {
  const pixels = cutOut({ width, height }, bits, strip)
  const packed = lz4.compressSync(pixels).subarray(4)
  const isSmaller = packed.length < pixels.length
  return piece(Buffer.of(2, which), u16(strip.y, strip.height), Buffer.of(isSmaller ? 1 : 0), isSmaller ? packed : pixels)
}))

/** How a page hangs on the glass. What `findMarks` and `findTouches` give is as the page sees it, all that a screen gets is as on its glass. */
export type Hung = { page: Size, turn: Turn }

/** The signs as they are on the glass. There a sign that lies on its side has rows of whole bytes too. */
const signsOnGlass = ({ width, height, ink }: Signs, turn: Turn): Size & { ink: readonly Buffer[] } => {
  if (!turn) return { width, height, ink }
  const page = { width, height: Math.ceil(height / 8) * 8 }
  const glass = turn === 180 ? page : { width: page.height, height: width }
  return { ...glass, ink: ink.map((bits) => pictureOnGlass(page, turn, glass, Buffer.concat([bits, Buffer.alloc((page.height - height) * width / 8)]))) }
}
/** Where each sign of a mark begins. */
const spotsOf = ({ places }: Mark, { apart, top, width, height }: Signs, { page, turn }: Hung) => places.map(({ x, y }) => {
  const spot = areaOnGlass(page, turn, { x: Math.max(0, Math.round(x) - apart), y: Math.max(0, Math.round(y) + top), width, height: turn ? Math.ceil(height / 8) * 8 : height })
  return { x: Math.max(0, spot.x), y: Math.max(0, spot.y) }
})

const packPart = (panel: Panel, ground: Picture, mark: Mark, area: Area, drawn: Signs | null, hung: Hung) => {
  const signs = drawn && signsOnGlass(drawn, hung.turn)
  const moment = Buffer.alloc(4)
  moment.writeUInt32LE(Math.max(0, mark.moment))
  const places = drawn ? spotsOf(mark, drawn, hung) : []
  const head = piece(
    Buffer.of(1, KINDS.indexOf(mark.kind)), moment, Buffer.of(isWhite(panel, ground, area.x, area.y) ? 0 : 1),
    u16(signs?.width ?? 0, signs?.height ?? 0), Buffer.of(places.length), ...places.map(({ x, y }) => u16(x, y)),
  )
  return Buffer.concat([head, ...areas(panel, ground, aligned(panel, area)), ...(signs ? packSigns(signs) : [])])
}

const packTouch = ({ x, y, width, height, says }: Touch) => piece(Buffer.of(3), u16(x, y, width, height), Buffer.of(says.length), Buffer.from(says, 'latin1'))

export const nameOf = (bytes: Buffer) => createHash('sha256').update(bytes).digest().subarray(0, 8)

/**
 * With `isWhole` a page to turn to, else only the parts of one that is on the glass already. In `signs` are those of each mark, in
 * the same order. Null when there is nothing to keep. `panel` and `picture` are as on the glass.
 */
export const pack = (panel: Panel, picture: Picture, marks: readonly Mark[], signs: readonly (Signs | null)[], touches: readonly Touch[], isWhole: boolean, hung: Hung = { page: panel, turn: 0 }): Packed | null => {
  const used = marks.map((mark, i) => ({ mark, signs: signs[i], area: areaOnGlass(hung.page, hung.turn, areaOf(hung.page, mark, signs[i])) }))
    .filter(({ mark, area }) => area.width > 0 && area.height > 0 && (mark.kind === 'until' || mark.places.length <= MOST_SIGNS)).slice(0, MOST_PARTS)
  const withoutSigns = used.filter(({ mark }) => mark.kind !== 'until').reduce((result, { area }) => empty(panel, result, area), picture)
  const parts = used.map(({ mark, signs, area }) => packPart(panel, mark.kind === 'until' ? empty(panel, withoutSigns, area) : withoutSigns, mark, area, signs, hung))
  const digits = used.flatMap(({ mark, area }) => (mark.kind === 'until' ? [] : [{ mark, area }]))
  const own = { marks: digits.map(({ mark }) => mark), places: digits.map(({ area }) => area), boxes: digits.map(({ area }) => aligned(panel, area)), ground: withoutSigns }
  const page = isWhole ? wholePage(panel).flatMap((strip) => areas(panel, withoutSigns, strip)) : []
  if (!page.length && !parts.length && !touches.length) return null
  const bytes = Buffer.concat([...page, ...parts, ...touches.map((one) => packTouch({ ...one, ...areaOnGlass(hung.page, hung.turn, one) }))])
  return { name: nameOf(bytes), bytes, picture: isWhole ? withoutSigns : null, ...(!isWhole && { own }) }
}

/** So many empty rows stay above and below, because a page can have its letters half a pixel higher or lower. */
const SPARE = 2
/** Puts each sign into a picture of its own, wide enough for the widest, and as high as there is ink in any of them. */
export const signsOf = (drawn: readonly (Size & { pixels: Buffer })[], apart: number): Signs => {
  const [width, height] = [Math.max(...drawn.map(({ width }) => width)), Math.max(...drawn.map(({ height }) => height))]
  const ink = drawn.map((one) => paste({ width, height }, Buffer.alloc(width / 8 * height), { x: 0, y: 0, width: one.width, height: one.height }, Buffer.from(one.pixels.map((byte) => byte ^ 0xff))))
  const row = width / 8
  const isEmpty = (y: number) => ink.every((bits) => bits.subarray(y * row, (y + 1) * row).every((byte) => byte === 0))
  const inked = Array.from({ length: height }, (_, y) => y).filter((y) => !isEmpty(y))
  const [top, end] = [Math.max(0, (inked[0] ?? 0) - SPARE), Math.min(height, (inked.at(-1) ?? height) + 1 + SPARE)]
  return { width, height: end - top, apart, top, ink: ink.map((bits) => bits.subarray(top * row, end * row)) }
}

const HOUR = 3_600_000
const YEAR = 366 * 24
/** What the clocks of this computer are ahead of UTC, and the next change of that. 0 when there is none within a year. */
export const zoneAt = (now: Date, minutesAt = (at: Date) => -at.getTimezoneOffset()): Zone => {
  const start = Math.floor(now.getTime() / HOUR) * HOUR
  const minutes = minutesAt(now)
  const hours = Array.from({ length: YEAR }, (_, i) => new Date(start + (i + 1) * HOUR))
  const change = hours.find((at) => minutesAt(at) !== minutes)
  return { minutes, changesAt: change ? change.getTime() / 1000 : 0, minutesAfter: change ? minutesAt(change) : minutes }
}
