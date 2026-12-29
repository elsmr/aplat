import * as v from 'valibot'
import { LOOSELY, maybe, read } from '../../contract.ts'
import { momentIn, textOf } from '../../things/appointments.ts'

type Json = Readonly<Record<string, unknown>>
/** The meters of a home, by the ids of their statistics. Several count together. */
export type Meters = Readonly<Record<'from' | 'sun' | 'to', readonly string[]>>
const STATISTICS = v.record(v.string(), v.array(v.object({ start: v.number(), end: v.number(), change: maybe(v.number()) })))
export type Statistics = v.InferOutput<typeof STATISTICS>
type Part = Statistics[string][number]
export const readStatistics = (answer: unknown): Statistics => read(STATISTICS, answer, STRANGE)

const HOUR = 3_600_000
const MOST_ROWS = 400
/** In kWh. A meter that goes back a little was rounded, more than that is a jump. */
const ROUNDED = 0.1

const dayOf = (at: Date, days = 0) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + days)
const monthOf = (at: Date, months = 0) => new Date(at.getFullYear(), at.getMonth() + months)
/**
 * Every row is counted from smaller parts, because a jump can hide in a longer time: a month of 900 kWh with one of -839 in it looks like
 * a good month. `most` is what no home uses in one part, in kWh.
 */
const PERIODS = {
  hour: { part: 'hour', most: 100, startOf: (at: Date) => new Date(Math.floor(at.getTime() / HOUR) * HOUR), next: (at: Date) => new Date(at.getTime() + HOUR), usual: (now: Date) => dayOf(now) },
  day: { part: 'hour', most: 100, startOf: (at: Date) => dayOf(at), next: (at: Date) => dayOf(at, 1), usual: (now: Date) => dayOf(now, -29) },
  month: { part: 'day', most: 500, startOf: (at: Date) => monthOf(at), next: (at: Date) => monthOf(at, 1), usual: (now: Date) => monthOf(now, -11) },
} as const
type Period = keyof typeof PERIODS

const METER = v.nullish(v.string())
/** A meter that we cannot read is refused: without it the sum would be wrong, and nobody would see that. */
const SOURCE = v.object({
  type: v.string(), stat_energy_from: METER, stat_energy_to: METER,
  flow_from: v.nullish(v.array(v.object({ stat_energy_from: v.string() }))), flow_to: v.nullish(v.array(v.object({ stat_energy_to: v.string() }))),
})
const PREFS = v.pipe(LOOSELY, v.object({ energy_sources: v.nullish(v.array(SOURCE), []) }))
const STRANGE = 'Home Assistant sent something strange.'
/** What the owner filled in for the energy dashboard of Home Assistant. Before 2026 one connection to the grid could have several meters. */
export const metersIn = (prefs: unknown): Meters & { hasBattery: boolean } => {
  const sources = read(PREFS, prefs, STRANGE).energy_sources
  const grid = sources.filter((one) => one.type === 'grid')
  return {
    from: grid.flatMap(({ stat_energy_from: id, flow_from: all }) => id ?? all?.map((one) => one.stat_energy_from) ?? []),
    sun: sources.filter((one) => one.type === 'solar').flatMap(({ stat_energy_from: id }) => id ?? []),
    to: grid.flatMap(({ stat_energy_to: id, flow_to: all }) => id ?? all?.map((one) => one.stat_energy_to) ?? []),
    hasBattery: sources.some(({ type }) => type === 'battery'),
  }
}

/** The rows that are asked, by their start. An hour counts when it is over, because Home Assistant has nothing of it before. */
export const spanOf = ({ period = 'day', start, end }: Json, now: Date) => {
  if (!Object.hasOwn(PERIODS, String(period))) throw new Error(`"period" must be ${Object.keys(PERIODS).join(', ')}.`)
  const { startOf, next, usual } = PERIODS[period as Period]
  const [from, to] = [startOf(momentIn(start, usual(now))), momentIn(end, now)]
  if (to <= from) throw new Error('"end" must be after "start".')
  const until = to < now ? to : now
  const starts: Date[] = []
  for (let at = from; at < until && (period !== 'hour' || next(at) <= now); at = next(at)) {
    if (starts.length === MOST_ROWS) throw new Error(`Ask for at most ${MOST_ROWS} rows.`)
    starts.push(at)
  }
  return { period: period as Period, part: PERIODS[period as Period].part, starts, from, until: starts.length ? next(starts.at(-1)!) : from }
}

const round = (value: number) => Math.round(value * 1000) / 1000

/** `statistics` are the parts of each meter, as Home Assistant gives them. Null for what nobody knows. */
export const rowsOf = (statistics: Statistics, { from, sun, to }: Meters, { period, starts }: Pick<ReturnType<typeof spanOf>, 'period' | 'starts'>, hasBattery = false) => {
  const { startOf, most } = PERIODS[period]
  const isUse = ({ change }: Part) => typeof change === 'number' && change >= -ROUNDED && change <= most
  /** The middle of a part is in the right day, also when Home Assistant is in another time zone. */
  const byStart = new Map(Object.entries(statistics).map(([id, parts]) => [id, Map.groupBy(parts, ({ start, end }) => startOf(new Date((start + end) / 2)).getTime())]))
  const sumOf = (ids: readonly string[], at: Date) => {
    const parts = ids.map((id) => byStart.get(id)?.get(at.getTime()) ?? [])
    return parts.every((some) => some.length && some.every(isUse)) ? round(Math.max(0, parts.flat().reduce((sum, { change }) => sum + change!, 0))) : null
  }
  return starts.map((at) => {
    const row = { from: sumOf(from, at), sun: sumOf(sun, at), to: sumOf(to, at) }
    /** Without a battery only the sun can go to the grid, so with less sun than that its meter missed something. */
    const isWhole = !hasBattery && row.from !== null && row.sun !== null && row.to !== null && row.to <= row.sun + ROUNDED
    return { start: textOf(at, false), ...row, used: isWhole ? round(row.from! + row.sun! - row.to!) : null }
  })
}
