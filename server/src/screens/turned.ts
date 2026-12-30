import { blank } from '../areas.ts'
import type { Area, Picture } from '../areas.ts'
import { panels } from '@elsmr/aplat-dashboard/panel'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import type { Size } from '@elsmr/eink-devices'
import type { Act, Point } from '../touch.ts'
import type { Turn } from './picture.ts'

/** For a live screen that hangs upright or upside down: its page is turned clockwise by `turn` before it goes on the glass. */

/** What the device has, for a screen whose panel is as its page sees it. */
export const glassOf = ({ model, panel }: { model: string, panel: Panel }): Panel => (panel.listens === 'always' ? { ...panels[model as keyof typeof panels], touch: panel.touch } : panel)

/** Where a part of the page is on the glass. */
export const areaOnGlass = (page: Size, turn: Turn, { x, y, width, height }: Area): Area => {
  const [right, below] = [page.width - x - width, page.height - y - height]
  return { 0: { x, y, width, height }, 90: { x: below, y: x, width: height, height: width }, 180: { x: right, y: below, width, height }, 270: { x: y, y: right, width: height, height: width } }[turn]
}

/** Bit `from` of a byte goes to bit 0 of the byte `7 - from`, four of them in each number, so that eight rows become eight columns at once. */
const spread = (first: number) => Uint32Array.from({ length: 256 }, (_, byte) => [0, 1, 2, 3].reduce((all, i) => all | (byte >> (7 - first - i) & 1) << i * 8, 0))
const [LEFT, RIGHT] = [spread(0), spread(4)]
const REVERSED = Uint8Array.from({ length: 256 }, (_, byte) => parseInt(byte.toString(2).padStart(8, '0').split('').toReversed().join(''), 2))

const quarter = ({ width, height }: Size, from: Picture): Picture => {
  const [across, down, to] = [width / 8, height / 8, Buffer.alloc(from.length)]
  for (let row = 0; row < down; row++) for (let column = 0; column < across; column++) {
    let [left, right] = [0, 0]
    for (let i = 0; i < 8; i++) {
      const byte = from[(row * 8 + i) * across + column]
      left |= LEFT[byte] << i
      right |= RIGHT[byte] << i
    }
    for (let i = 0; i < 8; i++) to[(column * 8 + i) * down + down - 1 - row] = (i < 4 ? left : right) >>> (i & 3) * 8
  }
  return to
}
const half = (from: Picture): Picture => Buffer.from(from.map((byte) => REVERSED[byte])).reverse()

/** The page as it is on the glass, that can be a few rows higher, because the width of a page is a multiple of 8. */
export const pictureOnGlass = (page: Size, turn: Turn, glass: Size, picture: Picture): Picture => {
  if (!turn) return picture
  const upright = turn === 180 ? picture : quarter(page, picture)
  const turned = turn === 90 ? upright : half(upright)
  return turned.length === glass.width * glass.height / 8 ? turned : Buffer.concat([turned, blank(glass).subarray(turned.length)])
}

const DIRECTIONS = ['up', 'right', 'down', 'left'] as const
const EDGES = ['top', 'right', 'bottom', 'left'] as const
const back = <T extends string>(all: readonly T[], one: T, turn: Turn) => all[(all.indexOf(one) + 4 - turn / 90) % 4]

const pointOnPage = ({ width, height }: Size, turn: Turn, { x, y }: Point): Point => {
  const at = { 0: { x, y }, 90: { x: y, y: height - 1 - x }, 180: { x: width - 1 - x, y: height - 1 - y }, 270: { x: width - 1 - y, y: x } }[turn]
  return { x: Math.min(Math.max(at.x, 0), width - 1), y: Math.min(Math.max(at.y, 0), height - 1) }
}
/** What a finger on the glass means for the page. */
export const actOnPage = (page: Size, turn: Turn, act: Act): Act => {
  if (act.kind === 'gesture') return { ...act, direction: back(DIRECTIONS, act.direction, turn), edge: act.edge && back(EDGES, act.edge, turn) }
  if (act.kind === 'drag') return { ...act, from: pointOnPage(page, turn, act.from), to: pointOnPage(page, turn, act.to) }
  return act.kind === 'mouse' || act.kind === 'hold' ? { ...act, ...pointOnPage(page, turn, act) } : act
}
