import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { openActions } from '../src/actions/actions.ts'
import { answerOf, spanOf } from '../src/things/appointments.ts'
import { readCalendar } from '../src/connections/calendar/read.ts'
import { calendar } from '../src/connections/calendar/source.ts'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import type { News } from '../src/things/connection.ts'
import { said } from './fits.ts'
import { event, file, pretendCalendars } from './pretend-calendars.ts'
import { TOKEN, pretendHome } from './pretend-home.ts'

process.env.TZ = 'Europe/Berlin'

const eventsIn = async (text: string, from: string, to: string) => {
  const span = spanOf({ start: from, end: to })
  return answerOf((await readCalendar(text))(span).map((one) => ({ ...one, who: 'Noor' })), span).events
}
const linesOf = async (text: string, from: string, to: string) => (await eventsIn(text, from, to)).map(({ title, start, end }) => `${title} ${start} ${end}`)

/** Made by the calendars of Google, Apple and Exchange. From the tests of node-ical, under the Apache License 2.0. */
const real = (name: string) => readFileSync(new URL(`calendars/${name}.ics`, import.meta.url), 'utf8')

test('real files of Google, Apple and Exchange', async () => {
  assert.deepEqual(await linesOf(real('google'), '2016-08-01', '2016-09-01'), [
    'repeated 2016-08-25T13:00:00+02:00 2016-08-25T14:00:00+02:00', 'bla bla 2016-08-26T13:00:00+02:00 2016-08-26T14:00:00+02:00',
    'repeated 2016-08-27T13:00:00+02:00 2016-08-27T14:00:00+02:00', 'repeated 2016-08-28T13:00:00+02:00 2016-08-28T14:00:00+02:00',
  ])
  assert.deepEqual(await linesOf(real('apple'), '2022-07-01', '2022-08-01'), [
    'Tentative 2022-07-05T01:00:00+02:00 2022-07-05T01:50:00+02:00', 'Confirmed 2022-07-05T18:00:00+02:00 2022-07-05T19:00:00+02:00', 'No Status 2022-07-07T18:00:00+02:00 2022-07-07T19:00:00+02:00',
  ])
  assert.deepEqual(await linesOf(real('exchange'), '2026-02-19', '2026-03-05'), ['19 2026-02-20', '24 2026-02-25', '27 2026-02-28', '03 2026-03-04'].map((days, i) => `Exchange Recurring Test 2026-0${i < 3 ? 2 : 3}-${days}`))
})

test('repeated ones keep their hour when the clocks change, and one can be moved, cancelled or left out', async () => {
  const swimming = file(event(`
    UID:swim
    SUMMARY:Swimming
    LOCATION;LANGUAGE=de:Pool\\, hall 2\\nMain Street 1
    DTSTART;TZID=Europe/Berlin:20261010T100000
    DTEND;TZID=Europe/Berlin:20261010T110000
    RRULE:FREQ=WEEKLY
    EXDATE;TZID=Europe/Berlin:20261107T100000`) + event(`
    UID:swim
    RECURRENCE-ID;TZID=Europe/Berlin:20261031T100000
    SUMMARY:Swimming, later
    DTSTART;TZID=Europe/Berlin:20261101T140000
    DTEND;TZID=Europe/Berlin:20261101T150000`) + event(`
    UID:swim
    RECURRENCE-ID;TZID=Europe/Berlin:20261114T100000
    STATUS:CANCELLED
    SUMMARY:Swimming
    DTSTART;TZID=Europe/Berlin:20261114T100000`) + event(`
    UID:gone
    STATUS:CANCELLED
    SUMMARY:Gone
    DTSTART:20261020T100000Z`))
  assert.deepEqual(await linesOf(swimming, '2026-10-17', '2026-11-22'), [
    'Swimming 2026-10-17T10:00:00+02:00 2026-10-17T11:00:00+02:00', 'Swimming 2026-10-24T10:00:00+02:00 2026-10-24T11:00:00+02:00',
    'Swimming, later 2026-11-01T14:00:00+01:00 2026-11-01T15:00:00+01:00', 'Swimming 2026-11-21T10:00:00+01:00 2026-11-21T11:00:00+01:00',
  ])
  assert.deepEqual((await eventsIn(swimming, '2026-10-17', '2026-10-18'))[0], { title: 'Swimming', who: 'Noor', start: '2026-10-17T10:00:00+02:00', end: '2026-10-17T11:00:00+02:00', isAllDay: false, place: 'Pool, hall 2, Main Street 1' })
})

test('whole days, ones without an end, other time zones, and an invitation to only two of many', async () => {
  const text = file(event(`
    UID:holiday
    SUMMARY:Holiday
    DTSTART;VALUE=DATE:20261024
    DTEND;VALUE=DATE:20261028`) + event(`
    UID:birthday
    SUMMARY:Birthday
    DTSTART;VALUE=DATE:20191026
    RRULE:FREQ=YEARLY`) + event(`
    UID:call
    SUMMARY:Call
    DTSTART;TZID=America/New_York:20261026T090000`) + event(`
    UID:outlook
    SUMMARY:Review
    DTSTART;TZID=Pacific Standard Time:20261026T080000
    DURATION:PT30M`) + ['27', '28'].map((day) => event(`
    UID:invited
    RECURRENCE-ID:202610${day}T080000Z
    SUMMARY:Invited
    DTSTART:202610${day}T080000Z
    DTEND:202610${day}T083000Z`)).join('') + event(`
    UID:night
    SUMMARY:Night train
    DTSTART:20261025T210000Z
    DTEND:20261026T060000Z`))
  assert.deepEqual(await linesOf(text, '2026-10-26', '2026-10-28'), [
    'Holiday 2026-10-24 2026-10-28', 'Night train 2026-10-25T22:00:00+01:00 2026-10-26T07:00:00+01:00', 'Birthday 2026-10-26 2026-10-27', 'Call 2026-10-26T14:00:00+01:00 2026-10-26T14:00:00+01:00',
    'Review 2026-10-26T16:00:00+01:00 2026-10-26T16:30:00+01:00', 'Invited 2026-10-27T09:00:00+01:00 2026-10-27T09:30:00+01:00',
  ])
  assert.deepEqual(await linesOf(text, '2026-10-28', '2026-10-29'), ['Invited 2026-10-28T09:00:00+01:00 2026-10-28T09:30:00+01:00'])
})

test('what is not a calendar says so, and one strange appointment does not hide the others', async () => {
  await assert.rejects(readCalendar('<!doctype html>'), /a web page, not of a calendar/)
  for (const wrong of ['', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT']) await assert.rejects(readCalendar(wrong), /not a whole calendar/)
  const good = event('UID:good\nSUMMARY:Good\nDTSTART:20261026T080000Z')
  for (const odd of ['DTSTART:soon', 'DTSTART:20261026T080000Z\nDTEND:x', 'DTSTART:19700101T000000Z\nRRULE:FREQ=SECONDLY']) assert.deepEqual((await eventsIn(file(event(`UID:odd\n${odd}`) + good), '2026-10-26', '2026-10-27')).map(({ title }) => title), ['Good'])
  for (const wrong of [{ start: 'soon' }, { start: '2026-10-26', end: '2026-10-26' }, { start: '2026-01-01', end: '2028-01-01' }]) assert.throws(() => spanOf(wrong))
})

test('is fetched again only after a while, with its etag, and keeps the last answer while it is away', async (t) => {
  const { url, heard, state, party, stop } = await pretendCalendars()
  t.after(stop)
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-26T09:00:00Z') })
  const said: string[] = []
  const connection = calendar.open(null, { calendars: { Noor: `${url}/hidden-noor?export`, Sam: `${url}/hidden-sam` } }, [], () => {}, (text) => said.push(text))
  t.after(connection.close)
  const ask = async (input = {}) => Object(await connection.offer!.call('list_events', input))
  assert.equal(heard.length, 0)
  const [first] = await Promise.all([ask(), ask({ start: '2026-12-26' })])
  assert.deepEqual(first, {
    events: [['Party', 'Noor'], ['Football', 'Sam']].map(([title, who]) => ({ title, who, start: '2026-12-26T19:00:00+01:00', end: '2026-12-26T21:00:00+01:00', isAllDay: false, place: '' })),
    late: [],
  })
  assert.deepEqual([heard.length, (await ask({ start: '2026-12-27' })).events], [3, []])

  t.mock.timers.setTime(Date.parse('2026-12-26T09:09:00Z'))
  await ask()
  assert.equal(heard.length, 3)
  t.mock.timers.setTime(Date.parse('2026-12-26T09:11:00Z'))
  assert.deepEqual(await ask(), first)
  assert.match(heard.find(([address, etag]) => address.startsWith('/hidden-noor') && etag)![1]!, /^"\d+"$/)

  state.isAway = true
  t.mock.timers.setTime(Date.parse('2026-12-26T09:22:00Z'))
  assert.deepEqual(await ask(), { events: first.events, late: [{ who: 'Noor', problem: 'The calendar answered 500.', since: '2026-12-26T09:11:00.000Z' }] })
  Object.assign(state, { isAway: false, noor: party('Large party') })
  t.mock.timers.setTime(Date.parse('2026-12-26T09:24:00Z'))
  const last = await ask()
  assert.deepEqual([last.events[0].title, last.late], ['Large party', []])
  assert.deepEqual(said, ['The calendar "Noor" is offline: The calendar answered 500.', 'The calendar "Noor" is there again'])
})

test('each is a thing too, with the days that a page of a home shows', async (t) => {
  const { url, stop } = await pretendCalendars()
  t.after(stop)
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-26T09:00:00Z') })
  const secret = { calendars: { Noor: `${url}/hidden-noor?export`, Sam: `${url}/hidden-sam` } }
  assert.deepEqual(await calendar.list(null, secret), ['Noor', 'Sam'].map((id) => ({ id, kind: 'calendar', label: id })))
  const news = await new Promise<News>((resolve) => { t.after(calendar.open(null, secret, ['Noor'], (one) => resolve(said(one)), () => {}).close) })
  assert.deepEqual([news.isAway, news.things], [false, { Noor: { kind: 'calendar', label: 'Noor', isThere: true, oldSince: null, events: [{ title: 'Party', start: '2026-12-26T19:00:00+01:00', end: '2026-12-26T21:00:00+01:00', place: '' }] } }])
})

test('the calendars of Home Assistant have the same shape', async (t) => {
  const house = await pretendHome()
  t.after(house.stop)
  const connection = homeAssistant.open(null, { url: house.url, token: TOKEN }, [], () => {}, () => {})
  t.after(connection.close)
  const actions = openActions({ connected: () => [{ id: 'ha', name: 'ha', offer: connection.offer!, problem: null }] })
  assert.deepEqual(await actions.call('ha', 'list_events', { start: '2026-12-26', end: '2026-12-28' }), { events: [{ title: 'Holiday', who: 'Family', start: '2026-12-26', end: '2026-12-27', isAllDay: true, place: '' }], late: [] })
})
