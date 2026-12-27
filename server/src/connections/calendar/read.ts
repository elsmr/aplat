import { async as ical, expandRecurringEvent } from 'node-ical'
import type { VEvent } from 'node-ical'
import type { Found, Span } from '../../things/appointments.ts'

export type Calendar = (span: Span) => Omit<Found, 'who'>[]

/** A value comes with its parameters when it has some, like the language. */
const valueOf = (value: unknown) => Object(value).val ?? value

/** Whoever was invited to only some of a repeated appointment has these without the one that repeats. The library keeps them together. */
const eventsIn = (event: VEvent): VEvent[] =>
  (event.recurrenceid && !event.rrule && event.recurrences ? [...new Set(Object.values(event.recurrences))] as VEvent[] : [event])

/** Reads iCalendar. Reading takes a while, so it is done once, and the calendar can then be asked for any days. */
export const readCalendar = async (text: string): Promise<Calendar> => {
  if (/^\s*</.test(text)) throw new Error('This is the address of a web page, not of a calendar. The right one often ends with .ics.')
  if (!/^\s*BEGIN:VCALENDAR/i.test(text) || !/END:VCALENDAR\s*$/i.test(text)) throw new Error('What came is not a whole calendar.')
  const all = await ical.parseICS(text).catch(() => { throw new Error('This calendar cannot be read.') })
  const events = Object.values(all).filter((one): one is VEvent => one?.type === 'VEVENT').flatMap(eventsIn)
  return ({ from, to }) => events.flatMap((event) => {
    try {
      return expandRecurringEvent(event, { from, to, expandOngoing: true })
    } catch {
      return []
    }
  }).filter(({ event }) => valueOf(event.status) !== 'CANCELLED')
    .map(({ summary, event, start, end, isFullDay }) => ({ title: valueOf(summary), place: valueOf(event.location), start, end, isAllDay: isFullDay }))
}
