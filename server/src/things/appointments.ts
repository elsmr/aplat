import type { Action } from './connection.ts'

/** What a calendar says, before it has the shape for pages. A whole day starts at midnight here. */
export type Found = { who: string, title: unknown, place: unknown, start: Date, end: Date, isAllDay: boolean }
export type Span = { from: Date, to: Date }
/** `late` has the calendars that do not answer now. What they said last stays in `events`. `since` is when that was, null for never. */
type Late = { who: string, problem: string, since: string | null }

const DAY = 24 * 3_600_000
const USUAL_DAYS = 7
const MOST_DAYS = 400

const MOMENT = { type: 'string', description: 'A day or moment, like 2026-12-28 or 2026-12-28T18:00:00Z.' }
/** The same for every connection with calendars, so that a page can take any of them. */
export const LIST_EVENTS: Action = {
  name: 'list_events', changes: false, input: { type: 'object', properties: { start: MOMENT, end: MOMENT } },
  what: 'The appointments of all calendars together, in order: { events: [{ title, who, start, end, isAllDay, place }], late: [{ who, problem, since }] }. `who` is the name of the calendar. Without start and end today and the 6 days after it, `end` does not count. start and end are like 2026-12-28T16:30:00+01:00, or 2026-12-28 for whole days, and then the end is the day after the last one. `late` has the calendars that do not answer now, their last known events stay. Appointments are known ahead, so `every` 600 is enough: never ask again only because time passes.',
}

/** A day without a time starts here, not in Greenwich. */
export const momentIn = (value: unknown, usual: Date) => {
  if (value === undefined || value === null) return usual
  const moment = new Date(/^\d{4}-\d\d-\d\d$/.test(String(value)) ? `${value}T00:00:00` : String(value))
  if (Number.isNaN(moment.getTime())) throw new Error(`"${value}" is not a day or a moment.`)
  return moment
}
const daysAfter = (day: Date, days: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + days)
export const today = (days = 0) => daysAfter(new Date(), days)

export const spanOf = (input: unknown): Span => {
  const { start, end } = Object(input)
  const from = momentIn(start, today())
  const to = momentIn(end, daysAfter(from, USUAL_DAYS))
  if (to <= from) throw new Error('"end" must be after "start".')
  if (to.getTime() - from.getTime() > MOST_DAYS * DAY) throw new Error(`Ask for at most ${MOST_DAYS} days.`)
  return { from, to }
}

export const textOf = (moment: Date, isAllDay: boolean) => (isAllDay
  ? moment.toLocaleDateString('sv')
  : Temporal.Instant.fromEpochMilliseconds(moment.getTime()).toZonedDateTimeISO(Temporal.Now.timeZoneId()).toString({ smallestUnit: 'second', timeZoneName: 'never' }))
const lineOf = (value: unknown) => String(value ?? '').trim().replace(/\s*\n\s*/g, ', ')

/** Some calendars end a whole day on the same day, or anything before it starts. */
const wholeOf = (one: Found): Found => {
  const least = one.isAllDay ? daysAfter(one.start, 1) : one.start
  return { ...one, end: one.end > least ? one.end : least }
}

export const answerOf = (found: readonly Found[], { from, to }: Span, late: readonly Late[] = []) => ({
  events: found.map(wholeOf)
    .filter(({ start, end }) => start < to && (end > from || start >= from))
    .toSorted((a, b) => a.start.getTime() - b.start.getTime() || Number(b.isAllDay) - Number(a.isAllDay))
    .map(({ who, title, place, start, end, isAllDay }) => ({ title: lineOf(title), who, start: textOf(start, isAllDay), end: textOf(end, isAllDay), isAllDay, place: lineOf(place) })),
  late,
})
