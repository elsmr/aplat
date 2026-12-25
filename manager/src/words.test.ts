import assert from 'node:assert/strict'
import { test } from 'node:test'
import { forbiddenBy, inOrder, isAllowed, lossOf, namesFor, shownOn, standingOf, statusOf, titleOf, toName, when } from './words.ts'
import type { Connection, Dashboard, Need, Offer, Screen, Thing } from './words.ts'

const need = (more: Partial<Need>): Need => ({ name: 'desk.lamp', kind: 'light', can: [], optional: false, thing: null, problem: null, suggestion: null, ...more })
const screen = (more: Partial<Screen>): Screen => ({ id: 'hall', name: 'Hall', model: 'reterminal-e1003', dashboard: 'clock', isOnline: true, lastSeen: '2026-12-24T10:00:00Z', lastStatus: null, volts: null, ...more })
const clock: Dashboard = { id: 'clock', name: 'Clock', version: null, needs: [], messages: { can: [], problem: null }, problem: null }
const lamp: Dashboard = { ...clock, id: 'lamp', name: 'Lamp', needs: [need({ problem: 'Not connected to a thing.' }), need({ name: 'spare', optional: true })] }
const broken: Dashboard = { ...clock, id: 'broken', problem: 'No index.html.' }
const all = [clock, lamp, broken]
const labelOf = (more: Partial<Screen>) => standingOf(screen(more), all).label

test('a screen says what is wrong with it', () => {
  assert.equal(labelOf({}), 'On')
  assert.match(labelOf({ isOnline: false }), /^Away since 24 Dec 2026/)
  assert.equal(labelOf({ isOnline: false, lastSeen: null }), 'Away')
  assert.equal(labelOf({ isOnline: false, lastSeen: null, model: 'trmnl' }), 'Not seen yet')
  assert.equal(labelOf({ isOnline: false, id: 'pretend' }), 'Not open')
  assert.equal(labelOf({ dashboard: 'broken' }), 'Dashboard does not work')
  assert.equal(labelOf({ dashboard: 'gone' }), 'Dashboard does not work')
  assert.equal(labelOf({ volts: 3.4 }), 'Battery low')
  assert.equal(labelOf({ dashboard: 'lamp' }), 'Waits for you')
  assert.equal(standingOf(screen({ dashboard: 'lamp' }), undefined).label, 'On')
})

test('screens with a problem come first, the others keep their order', () => {
  const screens = [screen({ id: 'a' }), screen({ id: 'b', dashboard: 'lamp' }), screen({ id: 'c', isOnline: false }), screen({ id: 'pretend', isOnline: false })]
  assert.deepEqual(inOrder(screens, all).map(({ id }) => id), ['c', 'b', 'a', 'pretend'])
})

test('a dashboard says where it is shown and what is missing', () => {
  assert.equal(shownOn('clock', [screen({}), screen({ name: 'Kitchen' })]), 'Shown on Hall and Kitchen')
  assert.equal(shownOn('lamp', [screen({})]), 'Not shown now')
  assert.deepEqual(all.map((one) => statusOf(one)?.label), [undefined, '1 waits for you', 'Does not work'])
})

test('only another day has a date', () => {
  const now = new Date(2026, 11, 24, 12)
  assert.equal(when(+new Date(2026, 11, 24, 9, 5), now), '09:05')
  assert.equal(when(+new Date(2026, 11, 23, 9, 5), now), '23 Dec 2026, 09:05')
})

test('a short name fits the server and is never one that is taken', () => {
  assert.deepEqual(['Küche, links', 'Straße', '  TV ', 'Лампа', 'Verwarming woonkamer met een heel lange naam', 'x'.repeat(40)].map(toName),
    ['kuche-links', 'strasse', 'tv', '', 'verwarming-woonkamer-met-een', 'x'.repeat(30)])
  const offers = ['Lamp', 'Lamp', 'Лампа', 'Desk'].map((label): Offer => ({ id: label, kind: 'light', label, possible: [] }))
  assert.deepEqual(namesFor(offers, ['desk', 'lamp-2']), ['lamp', 'lamp-3', 'light', 'desk-2'])
})

test('a connection has the name of its source, or its own', () => {
  const sources = [{ kind: 'home-assistant', label: 'Home Assistant', fields: [] }, { kind: 'open-meteo', label: 'Open-Meteo', fields: [] }]
  const title = (name: string, kind: string) => titleOf({ name, kind } as Connection, sources)
  assert.deepEqual([title('home-assistant', 'home-assistant'), title('open-meteo-2', 'open-meteo'), title('house', 'home-assistant'), title('x', 'gone')], ['Home Assistant', 'Open-Meteo 2', 'House', 'X'])
})

test('messages that a dashboard may not have yet count as something that waits', () => {
  const waits = { can: ['read'], problem: 'Waits for you to allow: read.' }
  assert.deepEqual([{ ...clock, messages: waits }, { ...lamp, messages: waits }, clock].map((one) => statusOf(one)?.label), ['1 waits for you', '2 wait for you', undefined])
})

test('removing says what stops working', () => {
  assert.equal(lossOf([], []), 'Nothing on your screens comes from it.')
  assert.equal(lossOf([{ name: 'desk-lamp' }], ['Home']), 'Desk lamp will be gone from your screens. The dashboard Home uses it now.')
  assert.equal(lossOf(Array(12).fill({ name: 'lamp' }), ['Home', 'Desk']), '12 things will be gone from your screens. The dashboards Home and Desk use them now.')
})

test('a dashboard is allowed something only when it is connected and nothing waits', () => {
  const all = [{ can: ['dim'], thing: 'lamp' }, { can: ['dim'], thing: 'lamp', problem: 'Waits for you to allow: dim.' }, { can: ['dim'] }, { thing: 'lamp' }]
  assert.deepEqual(all.map((one) => isAllowed(need(one))), [true, false, false, false])
  assert.deepEqual(forbiddenBy({ can: ['dim'] } as unknown as Thing, need({ can: ['switch', 'dim'] })), ['switch'])
})
