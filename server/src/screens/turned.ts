import type { Area } from '../areas.ts'
import type { Size } from '../panels/panel.ts'
import type { Act } from '../touch.ts'
import type { Turn } from './picture.ts'

/** For a live screen that hangs upright or upside down: its page is turned clockwise by `turn` before it goes on the glass. */

/** Where a part of the page is on the glass. `page` is the size that the page sees. */
export const areaOnGlass = (page: Size, turn: Turn, { x, y, width, height }: Area): Area => {
  const [right, below] = [page.width - x - width, page.height - y - height]
  return { 0: { x, y, width, height }, 90: { x: below, y: x, width: height, height: width }, 180: { x: right, y: below, width, height }, 270: { x: y, y: right, width: height, height: width } }[turn]
}

/** The pixels of a part of the page, four bytes each, as they are on the glass. */
export const coloursOnGlass = ({ width, height }: Size, turn: Turn, colours: Buffer): Buffer => {
  if (!turn) return colours
  const from = new Uint32Array(colours.buffer, colours.byteOffset, width * height)
  const to = new Uint32Array(from.length)
  const [start, right, down] = { 90: [height - 1, height, -1], 180: [from.length - 1, -1, -width], 270: [(width - 1) * height, -height, 1] }[turn]
  for (let y = 0, i = 0; y < height; y++) for (let x = 0, at = start + y * down; x < width; x++, i++, at += right) to[at] = from[i]
  return Buffer.from(to.buffer)
}

const DIRECTIONS = ['up', 'right', 'down', 'left'] as const
const EDGES = ['top', 'right', 'bottom', 'left'] as const
const back = <T extends string>(all: readonly T[], one: T, turn: Turn) => all[(all.indexOf(one) + 4 - turn / 90) % 4]

/** What a finger on the glass means for the page. */
export const actOnPage = ({ width, height }: Size, turn: Turn, act: Act): Act => {
  if (act.kind === 'gesture') return { ...act, direction: back(DIRECTIONS, act.direction, turn), edge: act.edge && back(EDGES, act.edge, turn) }
  if (act.kind !== 'mouse') return act
  const { x, y } = act
  return { ...act, ...{ 0: { x, y }, 90: { x: y, y: height - 1 - x }, 180: { x: width - 1 - x, y: height - 1 - y }, 270: { x: width - 1 - y, y: x } }[turn] }
}
