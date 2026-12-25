import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inOrder, kindOf, shownOn, standingOf, statusOf, when } from './words.ts'
import type { Dashboard, Need, Screen } from './words.ts'

const need = (more: Partial<Need>): Need => ({ name: 'desk.lamp', kind: 'light', can: [], optional: false, thing: null, problem: null, ...more })
const screen = (more: Partial<Screen>): Screen => ({ id: 'hall', name: 'Hall', model: 'reterminal-e1003', dashboard: 'clock', isOnline: true, lastSeen: '2026-12-24T10:00:00Z', lastStatus: null, volts: null, ...more })
const clock: Dashboard = { id: 'clock', name: 'Clock', version: null, needs: [], problem: null }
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
  assert.equal(labelOf({ dashboard: 'lamp' }), 'Not all connected')
  assert.equal(standingOf(screen({ dashboard: 'lamp' }), undefined).label, 'On')
})

test('screens with a problem come first, the others keep their order', () => {
  const screens = [screen({ id: 'a' }), screen({ id: 'b', dashboard: 'lamp' }), screen({ id: 'c', isOnline: false }), screen({ id: 'pretend', isOnline: false })]
  assert.deepEqual(inOrder(screens, all).map(({ id }) => id), ['c', 'b', 'a', 'pretend'])
})

test('a dashboard says where it is shown and what is missing', () => {
  assert.equal(shownOn('clock', [screen({}), screen({ name: 'Kitchen' })]), 'Shown on Hall and Kitchen')
  assert.equal(shownOn('lamp', [screen({})]), 'Not shown now')
  assert.deepEqual(all.map((one) => statusOf(one)?.label), [undefined, '1 not connected', 'Does not work'])
  assert.deepEqual([kindOf(need({})), kindOf(need({ name: 'ceiling.light' }))], ['light', ''])
})

test('only another day has a date', () => {
  const now = new Date(2026, 11, 24, 12)
  assert.equal(when(+new Date(2026, 11, 24, 9, 5), now), '09:05')
  assert.equal(when(+new Date(2026, 11, 23, 9, 5), now), '23 Dec 2026, 09:05')
})
