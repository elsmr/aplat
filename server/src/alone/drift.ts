/** How well the clock chip of a screen counts, from what it says now and then. */
import type { ClockReading } from '../protocol.ts'

/** Its crystal is a few seconds a day off, and a message takes some milliseconds, so a shorter time says nothing. */
const LEAST = 3_600_000
/** The screen lets its clock be that much wrong, see `Ticking` in `protocol/src/alone/time.rs`. */
const MOST_OFF = 500
const DAY = 86_400_000

/** The first reading since the clock was set. `off` is in milliseconds, more than 0 when it is fast. */
type Start = { at: number, setAt: number | null, off: number }
/** `perDay` is in milliseconds. `every` is after how many hours it has to be set again. */
export type Drift = { start: Start, off: number, perDay: number | null, every: number | null }

export const follow = (before: Drift | null, { shows, setFor }: Pick<ClockReading, 'shows' | 'setFor'>, at: number): Drift => {
  const off = shows - at
  const setAt = setFor === null ? null : at - setFor * 1000
  const isSame = before !== null && (setAt === null ? before.start.setAt === null : before.start.setAt !== null && Math.abs(setAt - before.start.setAt) < 5000)
  const start = isSame ? before.start : { at, setAt, off }
  const perDay = at - start.at < LEAST ? null : (off - start.off) / (at - start.at) * DAY
  return { start, off, perDay, every: perDay ? MOST_OFF / Math.abs(perDay) * 24 : null }
}

export const wordsOf = ({ off, perDay, every }: Drift, celsius: number | null) => [
  `Clock: ${Math.abs(off)} ms ${off < 0 ? 'slow' : 'fast'}`,
  perDay !== null && `${(perDay / 1000).toFixed(2)} s a day (${(perDay / DAY * 1e6).toFixed(1)} ppm)`,
  every !== null && `right within half a second for ${every.toFixed(1)} hours`,
  celsius !== null && `${celsius.toFixed(1)} °C`,
].filter(Boolean).join(', ')
