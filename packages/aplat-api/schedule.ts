/** When a screen goes to another of its dashboards by itself. */
import * as v from 'valibot'

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type Day = typeof DAYS[number]
export const UNITS = ['minutes', 'hours', 'days'] as const
const MOST = { minutes: 1440, hours: 168, days: 365 }
export const TIME = v.pipe(v.string(), v.regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time must be like "07:30".'))
const DATE = v.pipe(v.string(), v.regex(/^\d{4}-\d\d-\d\d$/, '"since" must be a day like "2026-12-29".'))
const DAY = v.picklist(DAYS, `A day must be one of: ${DAYS.join(', ')}.`)

/** The next one after so long. With days it changes at midnight, and `first` was on it on the day `since`: so a restart changes nothing. */
export const EVERY = v.pipe(
  v.strictObject({ every: v.pipe(v.number(), v.integer(), v.minValue(1)), unit: v.optional(v.picklist(UNITS), 'minutes'), since: v.optional(DATE), first: v.optional(v.string()) }),
  v.check(({ every, unit }) => every <= MOST[unit], `"every" must be from 1 to ${Object.entries(MOST).map(([unit, most]) => `${most} ${unit}`).join(', ')}.`),
)
export const PLAN = v.strictObject({ on: v.pipe(v.array(DAY), v.minLength(1, 'A plan needs at least one day.')), blocks: v.pipe(v.array(v.strictObject({ at: TIME, dashboard: v.string() })), v.minLength(1, 'A plan needs at least one time.')) })
/** What is on when, for some days of the week. What was on last goes on until the next time comes. `other` is on from midnight on days that no plan has, null when nothing changes then. */
export const PLANS = v.pipe(
  v.strictObject({ plans: v.pipe(v.array(PLAN), v.minLength(1, 'It needs at least one plan.')), other: v.optional(v.nullable(v.string()), null) }),
  v.check(({ plans }) => { const all = plans.flatMap(({ on }) => on); return new Set(all).size === all.length }, 'Each day can be in one plan.'),
  v.check(({ plans }) => plans.every(({ blocks }) => new Set(blocks.map(({ at }) => at)).size === blocks.length), 'Two dashboards cannot begin at the same time.'),
)
/** The form in which it is told. */
export const TURNS = v.union([EVERY, PLANS])
export type Turns = v.InferOutput<typeof TURNS>
export type Plan = v.InferOutput<typeof PLAN>
