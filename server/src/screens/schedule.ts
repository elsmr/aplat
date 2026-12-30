import * as v from 'valibot'
import { read } from '@elsmr/aplat-core'

/** When a screen goes to another of its dashboards by itself. Nothing here looks at a clock: the moment is always given. */

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type Day = typeof DAYS[number]
export const UNITS = ['minutes', 'hours', 'days'] as const
const MOST = { minutes: 1440, hours: 168, days: 365 }
export const TIME = v.pipe(v.string(), v.regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time must be like "07:30".'))
const DATE = v.pipe(v.string(), v.regex(/^\d{4}-\d\d-\d\d$/, '"since" must be a day like "2026-12-29".'))
const DAY = v.picklist(DAYS, `A day must be one of: ${DAYS.join(', ')}.`)

/** The next one after so long. With days it changes at midnight, and `first` was on it on the day `since`: so a restart changes nothing. */
const EVERY = v.pipe(
  v.strictObject({ every: v.pipe(v.number(), v.integer(), v.minValue(1)), unit: v.optional(v.picklist(UNITS), 'minutes'), since: v.optional(DATE), first: v.optional(v.string()) }),
  v.check(({ every, unit }) => every <= MOST[unit], `"every" must be from 1 to ${Object.entries(MOST).map(([unit, most]) => `${most} ${unit}`).join(', ')}.`),
)
export const PLAN = v.strictObject({ on: v.pipe(v.array(DAY), v.minLength(1, 'A plan needs at least one day.')), blocks: v.pipe(v.array(v.strictObject({ at: TIME, dashboard: v.string() })), v.minLength(1, 'A plan needs at least one time.')) })
/** What is on when, for some days of the week. What was on last goes on until the next time comes. `other` is on from midnight on days that no plan has, null when nothing changes then. */
const PLANS = v.pipe(
  v.strictObject({ plans: v.pipe(v.array(PLAN), v.minLength(1, 'It needs at least one plan.')), other: v.optional(v.nullable(v.string()), null) }),
  v.check(({ plans }) => { const all = plans.flatMap(({ on }) => on); return new Set(all).size === all.length }, 'Each day can be in one plan.'),
  v.check(({ plans }) => plans.every(({ blocks }) => new Set(blocks.map(({ at }) => at)).size === blocks.length), 'Two dashboards cannot begin at the same time.'),
)
/** As it was until December 2026: each dashboard once a day. */
const FROM = v.pipe(
  v.strictObject({ from: v.record(v.string(), TIME) }),
  v.check(({ from }) => Object.keys(from).length > 0, 'It needs at least one time.'),
  v.transform(({ from }) => ({ plans: [{ on: [...DAYS], blocks: Object.entries(from).map(([dashboard, at]) => ({ at, dashboard })) }], other: null })),
)
/** The form in which it is told. */
export const TURNS = v.union([EVERY, PLANS])
export type Turns = v.InferOutput<typeof TURNS>
type Plan = v.InferOutput<typeof PLAN>

const inOrder = (plans: readonly Plan[]): Plan[] => plans.map(({ on, blocks }) => ({ on: DAYS.filter((day) => on.includes(day)), blocks: blocks.toSorted((a, b) => a.at.localeCompare(b.at)) }))
/** From a file, the app or an agent, also as people have it from before. Fails with what is wrong. `dashboards` are those of the screen, null when that does not matter. */
export const readTurns = (who: string, given: unknown, dashboards: readonly string[] | null): Turns => {
  const has = (name: string) => Object.hasOwn(Object(given), name)
  try {
    const turns = has('every') ? read(EVERY, given) : read(has('from') ? FROM : PLANS, given)
    if ('every' in turns) return turns
    const missing = [...turns.plans.flatMap(({ blocks }) => blocks.map(({ dashboard }) => dashboard)), turns.other].find((one) => one !== null && dashboards && !dashboards.includes(one))
    if (missing) throw new Error(`It has no dashboard "${missing}".`)
    return { plans: inOrder(turns.plans), other: turns.other }
  } catch (error) {
    throw new Error(`"turns" of ${who} must be when a dashboard comes. ${(error as Error).message}`)
  }
}

/** Without what is about dashboards that are gone. Undefined when nothing is left. */
export const onlyFor = (turns: Turns, dashboards: readonly string[]): Turns | undefined => {
  if ('every' in turns) return turns
  const plans = turns.plans.map(({ on, blocks }) => ({ on, blocks: blocks.filter(({ dashboard }) => dashboards.includes(dashboard)) })).filter(({ blocks }) => blocks.length)
  return plans.length ? { plans, other: turns.other !== null && dashboards.includes(turns.other) ? turns.other : null } : undefined
}
/** The times of one dashboard, to have them again when it comes back. */
export const timesOf = (turns: Turns | null, dashboard: string): Plan[] =>
  (!turns || 'every' in turns ? [] : turns.plans.map(({ on, blocks }) => ({ on, blocks: blocks.filter((one) => one.dashboard === dashboard) })).filter(({ blocks }) => blocks.length))
/** Those times beside what is planned now. Nothing that somebody planned since gives way. Undefined when there is no room for them. */
export const withTimes = (turns: Turns | null, times: readonly Plan[]): Turns | undefined => {
  if (!times.length || (turns && 'every' in turns)) return undefined
  const now = turns?.plans ?? []
  const free = (on: readonly Day[]) => on.filter((day) => !now.some((plan) => plan.on.includes(day)))
  const joined = now.map(({ on, blocks }) => ({ on, blocks: [...blocks, ...times.filter((one) => on.every((day) => one.on.includes(day))).flatMap((one) => one.blocks).filter(({ at }) => !blocks.some((other) => other.at === at))] }))
  const added = times.map(({ on, blocks }) => ({ on: free(on), blocks })).filter(({ on }) => on.length)
  return { plans: inOrder([...joined, ...added]), other: turns?.other ?? null }
}
/** Days count from now on, with the one that is on it now. */
export const startingNow = (turns: Turns, shown: string | null, now: Date): Turns =>
  ('every' in turns && turns.unit === 'days' ? { ...turns, since: now.toLocaleDateString('sv'), ...(shown !== null && { first: shown }) } : turns)

const MINUTE = 60_000
const DAY_MS = 24 * 60 * MINUTE
/** After a touch nothing turns by itself for so long. */
const QUIET = 10 * MINUTE
/** Hours in which nobody looks, so minutes and hours rest. */
const NIGHT = { from: 23, to: 6 }
const isNight = (now: Date) => now.getHours() >= NIGHT.from || now.getHours() < NIGHT.to
/** Midnight here, so many days from that of `now`. A day can have 23 or 25 hours. */
const midnight = (now: Date, later: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + later)
/** The number of a day in the calendar. */
const numberOf = (day: Date) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / DAY_MS

export const after = <T>(all: readonly T[], one: T, by: number): T => all[(all.indexOf(one) + by + all.length) % all.length]

type Planned = { dashboard: string, at: number }
/** What came last by the plan. A week back is enough, because every day of it is the same as now. */
const plannedLast = ({ plans, other }: Exclude<Turns, { every: number }>, now: Date): Planned | null => {
  for (let ago = 0; ago <= 7; ago++) {
    const day = midnight(now, -ago)
    const plan = plans.find(({ on }) => on.includes(DAYS[(day.getDay() + 6) % 7]))
    const all: Planned[] = plan
      ? plan.blocks.map(({ at, dashboard }) => { const [hour, minute] = at.split(':').map(Number); return { dashboard, at: new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime() } })
      : other === null ? [] : [{ dashboard: other, at: day.getTime() }]
    const last = all.filter(({ at }) => at <= now.getTime()).at(-1)
    if (last) return last
  }
  return null
}
const daysLast = <T extends string | null>({ every, since, first }: Extract<Turns, { every: number }>, all: readonly T[], now: Date): { dashboard: T, at: number } | null => {
  if (!since) return null
  const [year, month, date] = since.split('-').map(Number)
  const past = numberOf(now) - Date.UTC(year, month - 1, date) / DAY_MS
  const rounds = Math.floor(past / every)
  if (rounds < 1) return null
  return { dashboard: all[(Math.max(0, all.findIndex((one) => one === first)) + rounds) % all.length], at: midnight(now, rounds * every - past).getTime() }
}

/** The dashboard that has to come by itself now, null when none has to. Whoever turned after that moment keeps what they chose. */
export const dueNow = <T extends string | null>(turns: Turns | null, all: readonly T[], shown: T, { turnedAt, touchedAt }: { turnedAt: number, touchedAt: number }, now: Date): T | null => {
  if (!turns || now.getTime() - touchedAt < QUIET) return null
  if ('every' in turns && turns.unit !== 'days') {
    const wait = turns.every * MINUTE * (turns.unit === 'hours' ? 60 : 1)
    return all.length > 1 && !isNight(now) && now.getTime() - turnedAt >= wait ? after(all, shown, 1) : null
  }
  const last = 'every' in turns ? daysLast(turns, all, now) : plannedLast(turns, now)
  return last && last.at > turnedAt ? all.find((one) => one === last.dashboard) ?? null : null
}

/** After the time to clean, the screen waits so long for a moment in which nobody touches it. */
const CLEANS_WITHIN = 2 * 60 * MINUTE
/** One that flashed so shortly before is clean. */
const CLEAN_FOR = 6 * 60 * MINUTE
/** Once a day at this time, when nobody touched the screen for a while. */
export const isCleanDue = (time: string, now: Date, flashed: Date | null, touched: Date | null): boolean => {
  const [hour, minute] = time.split(':').map(Number)
  const last = [0, -1].map((later) => { const day = midnight(now, later); return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime() }).find((at) => at <= now.getTime())!
  return now.getTime() - last < CLEANS_WITHIN && !(flashed && flashed.getTime() > last - CLEAN_FOR) && !(touched && now.getTime() - touched.getTime() < QUIET)
}
