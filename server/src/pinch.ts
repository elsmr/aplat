import type { Panel } from '@elsmr/aplat-dashboard/panel'
import type { Finger, Point } from './touch.ts'

/**
 * Several fingers that come together. A trial, because this glass makes one finger of those that come close, and four or more were always a palm:
 * a palm lies still or is large, and these come together quickly and are small. All distances are in millimetres, and none was tried on the device.
 */
const FEWEST = 3
/** The mean distance from their middle becomes this part of what it was, or less. */
const CLOSER = 2 / 3
/** They begin at least so far from their middle. Else a hand that only trembles would do. */
const WIDE = 20
/** One that is gone this near to another became one with it. Further away it was lifted. */
const MERGED = 25
const LONGEST = 1000
/** The same as `PALM_SIZE` in `touch.ts`. */
const LARGE = 70

/** `id` is the contact that has it now. Once two became one that is the other finger, and it keeps going `beside` that: lifting looks the same, and must not look like coming closer. */
type Held = { id: number, beside: Point, now: Point }
export type Pinch = {
  held: readonly Held[], since: number, startedAt: number, start: number, from: Point, spread: number, moved: number
  counts: readonly number[], sizes: readonly [least: number, most: number], hasLifted: boolean, isDone: boolean
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const mean = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0) / all.length
const middleOf = (all: readonly Held[]): Point => ({ x: mean(all.map(({ now }) => now.x)), y: mean(all.map(({ now }) => now.y)) })
const spreadOf = (all: readonly Held[]) => mean(all.map(({ now }) => distance(now, middleOf(all))))
const nearest = (all: readonly Finger[], to: Point) => all.toSorted((a, b) => distance(a, to) - distance(b, to))[0]

const begin = (fingers: readonly Finger[], at: number, before: Pinch | null): Pinch => {
  const held = fingers.map(({ id, x, y }) => ({ id, beside: { x: 0, y: 0 }, now: { x, y } }))
  return { counts: [], sizes: [Infinity, 0], hasLifted: false, isDone: false, since: at, ...before, held, startedAt: at, start: spreadOf(held), from: middleOf(held), spread: spreadOf(held), moved: 0 }
}

const wordsOf = ({ dpi }: Panel, { counts, start, spread, moved, sizes, since, hasLifted, isDone }: Pinch, at: number) => {
  const mm = (pixels: number) => Math.round(pixels / dpi * 25.4)
  return `Pinch: ${isDone ? 'yes' : 'no'}. Fingers ${counts.join('-')}, ${mm(start)} to ${mm(spread)} mm from their middle, that moved ${mm(moved)} mm, sizes ${sizes.join(' to ')}, ${Math.round(at - since)} ms${hasLifted ? ', one lifted' : ''}`
}

/** What all fingers on the glass now say, given what was seen before. `isPinch` once for a hand. `said` is for the log, when a hand that had three or more is gone. */
export const follow = (panel: Panel, before: Pinch | null, fingers: readonly Finger[], at: number): { pinch: Pinch | null, isPinch: boolean, said: string | null } => {
  if (!fingers.length) return { pinch: null, isPinch: false, said: before && Math.max(...before.counts) >= FEWEST ? wordsOf(panel, before, at) : null }
  const near = MERGED * panel.dpi / 25.4
  const known = before ?? begin(fingers, at, null)
  const lost = known.held.filter(({ id }) => !fingers.some((one) => one.id === id))
  const isGone = ({ now }: Held) => distance(nearest(fingers, now), now) > near
  const isApart = (finger: Finger) => !known.held.some(({ now }) => distance(now, finger) < near)
  const landed = fingers.filter(({ id }) => !known.held.some((one) => one.id === id))
  const isNew = landed.length > 0 && !lost.length && (known.held.length < FEWEST || landed.some(isApart))
  const held = known.held.map(({ id, beside, now }): Held => {
    const own = fingers.find((one) => one.id === id)
    if (own) return { id, beside, now: { x: own.x + beside.x, y: own.y + beside.y } }
    const other = nearest(fingers, now)
    return { id: other.id, beside: { x: now.x - other.x, y: now.y - other.y }, now }
  })
  const all = isNew ? begin(fingers, at, known) : { ...known, held, spread: spreadOf(held), moved: distance(middleOf(held), known.from) }
  const sizes = fingers.map(({ size }) => size)
  const seen: Pinch = {
    ...all,
    counts: known.counts.at(-1) === fingers.length ? known.counts : [...known.counts, fingers.length],
    sizes: [Math.min(known.sizes[0], ...sizes), Math.max(known.sizes[1], ...sizes)],
    hasLifted: known.hasLifted || lost.some(isGone),
  }
  const isPinch = !seen.isDone && !seen.hasLifted && seen.held.length >= FEWEST && seen.sizes[1] < LARGE && at - seen.startedAt <= LONGEST
    && seen.start >= WIDE * panel.dpi / 25.4 && seen.spread <= seen.start * CLOSER && seen.moved < seen.start - seen.spread
  return { pinch: { ...seen, isDone: seen.isDone || isPinch }, isPinch, said: null }
}
