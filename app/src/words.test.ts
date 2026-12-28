import assert from 'node:assert/strict'
import { test } from 'node:test'
import { devices } from '../../devices/devices.ts'
import { partsOf, shapeOf } from './hardware.ts'
import { batteryOf, byReady, canUpdate, isAddress, missingIn, shownOn, turnsOf, when, withStart } from './words.ts'
import type { Example, Job, Screen, Version } from './words.ts'

const screen: Screen = {
  id: 'kitchen', name: 'Kitchen', model: 'reterminal-e1003', turn: 0, dashboard: 'today', dashboards: ['today'], turns: null, hasUrl: false, olderVersion: null, touch: true, keyboard: 'QWERTY', click: 0, tooWarm: null, deepClean: true, air: null, isOnline: true, lastSeen: null, update: null, battery: null,
  firmware: 'abc1234 2026-12-26 10:00', panel: { width: 1872, height: 1404, dpi: 227, shades: 2, touch: true, isLive: true },
}
const version = (version: string, asked: string | null, more: Partial<Version> = {}): Version => ({ version, at: `2026-12-27T10:0${version}:00Z`, text: 'Saved today', asked, by: 'Claude Code', reply: null, ...more })
const job: Job = { id: 'job', said: 'Larger', dashboard: 'today', screen: null, handOver: '', by: 'Claude Code', steps: [], startedAt: Date.parse('2026-12-27T10:03:00Z'), lastAt: 0, isOver: false }

test('all that was saved for one wish is one turn, and what is being made is the last', () => {
  const versions = [version('4', 'Larger'), version('2', 'A clock', { reply: 'It is large.' }), version('1', 'A clock'), version('0', null, { by: null, text: 'Changed today by hand' })]
  assert.deepEqual(turnsOf(versions.slice(1), null).map(({ said, version, reply }) => [said, version, reply]), [['Changed by hand', '0', null], ['A clock', '2', 'It is large.']])
  assert.deepEqual(turnsOf(versions, job).map(({ id, version }) => [id, version]), [['0', '0'], ['1', '2'], ['job', '4']])
  assert.deepEqual(turnsOf(versions.slice(1), job).at(-1)?.version, '2')
  assert.equal(turnsOf([], { ...job, by: null })[0].version, null)
  assert.deepEqual(turnsOf(versions, { ...job, isOver: true }).length, 3)
  const back = [version('6', null, { text: 'Put today back', by: null }), version('5', null, { text: 'Deleted Today', by: null }), ...versions.slice(1)]
  assert.deepEqual(turnsOf(back, null).map(({ said }) => said), ['Changed by hand', 'A clock', 'Put back'])
})

test('a screen is on the version that it shows, also when that is an older one', () => {
  const others = [screen, { ...screen, name: 'Hall', olderVersion: '1' }, { ...screen, name: 'Bed', dashboard: 'week' }]
  assert.deepEqual([shownOn(others, 'today', '2', '2'), shownOn(others, 'today', '1', '2')], [['Kitchen'], ['Hall']])
})

test('a new version is only offered when it is newer and the screen can get it', () => {
  const newer = 'def5678 2026-12-27 09:00'
  assert.deepEqual([canUpdate(screen, newer), canUpdate(screen, 'x 2026-12-25 09:00'), canUpdate(screen, null), canUpdate({ ...screen, isOnline: false }, newer), canUpdate({ ...screen, firmware: null }, newer)], [true, false, false, false, false])
  const update = { version: newer, step: 'sending', percent: 1, problem: null } as const
  assert.deepEqual([canUpdate({ ...screen, update }, newer), canUpdate({ ...screen, update: { ...update, step: 'failed' } }, newer)], [false, true])
})

test('examples that work at once come first', () => {
  const example = (id: string, ...apps: string[]): Example => ({ id, name: id, about: '', ask: '', uses: Object.fromEntries(apps.map((app) => [app, []])) })
  const all = [example('cook', 'norish'), example('desk', 'github', 'linear'), example('time')]
  assert.deepEqual(byReady(all, []).map(({ id }) => id), ['time', 'cook', 'desk'])
  assert.deepEqual(byReady(all, [{ id: 'github' }, { id: 'linear' }]).map(({ id }) => id), ['desk', 'time', 'cook'])
  assert.deepEqual(missingIn(all[1].uses, [{ id: 'github' }]), ['linear'])
})

test('an address is told from a search, and gets the start that it most likely has', () => {
  assert.deepEqual(['films', 'home assistant', 'example.org', 'https://a.b/mcp', '192.168.0.5:2283', 'localhost:3000/mcp', 'v1.2'].map(isAddress), [false, false, true, true, true, true, true])
  assert.deepEqual(['api.example.org', '192.168.0.5:2283', 'nas.local/x', 'http://a.b'].map(withStart), ['https://api.example.org', 'http://192.168.0.5:2283', 'http://nas.local/x', 'http://a.b'])
})

test('moments and batteries are said as people do', () => {
  const now = new Date(2026, 11, 27, 11, 30)
  assert.deepEqual([[27, 9], [26, 23], [23, 9], [2, 9]].map(([day, hour]) => when(new Date(2026, 11, day, hour, 5).getTime(), now)), ['09:05', 'Yesterday', 'Wednesday', '2 December'])
  assert.deepEqual([batteryOf(screen), batteryOf({ battery: { power: 'battery', percent: 15 } }), batteryOf({ battery: { power: 'charging', percent: 60 } }), batteryOf({ battery: { power: 'none', percent: null } })], [null, 'Battery 15%, charge it soon', 'Battery 60%, charging', null])
})

test('a page has whole bytes in each row, also on a turned or odd screen', () => {
  assert.deepEqual([shapeOf(devices['reterminal-e1003'], true), shapeOf(devices['inkplate-10'], true)].map(({ width, height, dpi }) => [width, height, dpi]), [[1400, 1872, 227], [824, 1200, 150]])
})

test('a screen shows the parts that its device has, and no others', () => {
  const air = { celsius: 21.5, humidity: 40, isRoom: false }
  const less = { ...devices['reterminal-e1003'], parts: [{ kind: 'button', id: 'back', name: 'Back' }, { kind: 'temperature', name: 'Thermometer' }] } as const
  assert.deepEqual(partsOf(less, { ...screen, air }).map(({ name, says }) => [name, says]), [['Back', null], ['Thermometer', '21.5 °C inside the device']])
  assert.deepEqual(partsOf(devices.trmnl, screen).map(({ name, says }) => [name, says]), [['Display', '7.5 inch, 800 by 480'], ['Battery', null]])
  assert.deepEqual(partsOf(devices['reterminal-e1003'], screen).flatMap(({ settings = [] }) => settings.map(({ name }) => name)), ['deepClean', 'touch', 'keyboard', 'click', 'tooWarm'])
})
