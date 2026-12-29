import assert from 'node:assert/strict'
import { test } from 'node:test'
import { devices } from '../../devices/devices.ts'
import { choicesOf, shapeOf } from './hardware.ts'
import { batteryOf, behindOn, canUpdate, changedIn, changesOf, choosableIn, hostOf, isAddress, isWrong, issueFor, makerOf, missingIn, placeOf, stateOfConnection, when, withStart } from './words.ts'
import type { Need, Screen, Version } from './words.ts'

const screen: Screen = {
  id: 'kitchen', name: 'Kitchen', model: 'reterminal-e1003', turn: 0, dashboard: 'today', dashboards: ['today'], turns: null, hasUrl: false, olderVersion: null, troubles: {}, touch: true, click: 0, tooWarm: null, deepClean: '03:00', buttons: { left: { does: 'previous' }, right: { does: 'next' }, green: { does: 'clean' } }, air: null, bars: null, isOnline: true, lastSeen: null, update: null, battery: null,
  firmware: 'abc1234 2026-12-26 10:00', panel: { width: 1872, height: 1404, dpi: 227, shades: 2, touch: true, isLive: true },
}
const version = (version: string, asked: string | null, more: Partial<Version> = {}): Version => ({ version, at: `2026-12-27T10:0${version}:00Z`, text: 'Saved today', asked, by: 'Claude Code', reply: null, ...more })

test('all that was saved for one wish is one change, and the newest is the first', () => {
  const versions = [version('4', 'Larger'), version('2', 'A clock'), version('1', 'A clock'), version('0', null, { by: null, text: 'Changed today by hand' })]
  assert.deepEqual(changesOf(versions).map(({ said, version, by }) => [said, version, by]), [['Larger', '4', 'Claude Code'], ['A clock', '2', 'Claude Code'], ['Changed by hand', '0', null]])
  const back = [version('6', null, { text: 'Put today back', by: null }), version('5', null, { text: 'Deleted Today', by: null }), ...versions.slice(1)]
  assert.deepEqual(changesOf(back).map(({ said }) => said), ['Put back', 'A clock', 'Changed by hand'])
  const installed = [version('3', 'Larger'), version('2', null, { by: 'Someone else' }), version('1', null, { by: 'Someone else' })]
  assert.deepEqual(changesOf(installed).map(({ said, by }) => [said, by]), [['Larger', 'Claude Code'], ['Another version', null], ['As it was installed', null]])
  assert.deepEqual(changesOf([version('1', 'The time and this month', { by: 'Aplat' })]).map(({ said }) => said), ['As it was installed'])
})

test('a screen is behind when it still shows an older version of the dashboard that is on it', () => {
  const others = [screen, { ...screen, name: 'Hall', olderVersion: '1' }, { ...screen, name: 'Bed', dashboard: 'week', olderVersion: '1' }]
  assert.deepEqual(behindOn(others, 'today').map(({ name }) => name), ['Hall'])
})

test('a screen that is away or shows trouble is wrong, one that never came is not', () => {
  assert.deepEqual([screen, { ...screen, isOnline: false }, { ...screen, isOnline: false, lastSeen: '2026-12-29T10:00:00Z' }, { ...screen, troubles: { today: 'Does not work' } }].map(isWrong), [false, false, true, true])
})

test('a new version is only offered when it is newer and the screen can get it', () => {
  const newer = 'def5678 2026-12-27 09:00'
  assert.deepEqual([canUpdate(screen, newer), canUpdate(screen, 'x 2026-12-25 09:00'), canUpdate(screen, null), canUpdate({ ...screen, isOnline: false }, newer), canUpdate({ ...screen, firmware: null }, newer)], [true, false, false, false, false])
  const update = { version: newer, step: 'sending', percent: 1, problem: null } as const
  assert.deepEqual([canUpdate({ ...screen, update }, newer), canUpdate({ ...screen, update: { ...update, step: 'failed' } }, newer)], [false, true])
})

test('a page needs only the apps that it cannot do without', () => {
  const takes = (optional: string[], ...apps: string[]) => ({ optional, uses: Object.fromEntries(apps.map((app) => [app, []])) })
  assert.deepEqual(missingIn(takes([], 'github', 'linear'), [{ id: 'github' }]), ['linear'])
  assert.deepEqual(missingIn(takes(['ha', 'norish'], 'ha', 'norish'), []), [])
})

test('a dashboard says who made it', () => {
  const from = { address: 'https://github.com/ada/walls', folder: 'week', commit: '1a2b3c4d5e' }
  assert.deepEqual([
    makerOf({ madeBy: 'aplat', author: 'Elias Meire', from: null }), makerOf({ madeBy: 'you', author: null, from: null }),
    makerOf({ madeBy: 'others', author: 'Ada', from }), makerOf({ madeBy: 'others', author: null, from }), makerOf({ madeBy: 'others', author: null, from: null }),
  ], ['Built in', 'Made by you', 'Ada', 'ada', 'Installed'])
})

test('what a page shows is chosen from what the home has, and can be let go of', () => {
  const need = (name: string, more: Partial<Need> = {}): Need => ({ name, kind: 'scene', can: ['start'], optional: true, now: null, problem: null, ...more })
  const film = { from: 'ha', id: 'scene.film', label: 'Film' }
  const rows = choosableIn([need('mood.tv', { ask: 'For the film' }), need('mood.bed', { now: { ...film, id: 'scene.gone', label: 'Bed' } }), need('sun.rise'), need('lights', { many: true }), need('lamp', { optional: false, can: ['switch', 'dim'] })], { 'mood.tv': [film], 'mood.bed': [film], lights: [film] })
  assert.deepEqual(rows.map(({ label, value, options }) => [label, value, options.map((one) => one.label)]), [['For the film', 'nothing', ['Nothing', 'Film']], ['Mood bed', 'ha scene.gone', ['Nothing', 'Bed', 'Film']], ['Lamp', 'nothing', ['Nothing fits yet']]])
  assert.deepEqual(rows.map(({ may }) => may), [null, null, 'It may switch it and dim it'])
  assert.deepEqual(changedIn(rows, { 'mood.tv': 'ha scene.film', 'mood.bed': 'nothing' }), [{ name: 'mood.tv', offer: { from: 'ha', thing: 'scene.film' } }, { name: 'mood.bed', offer: null }])
  assert.deepEqual(changedIn(rows, { 'mood.tv': 'nothing', 'mood.bed': 'ha scene.gone' }), [])
})

test('what comes from a repository says which, and what is private is said once', () => {
  assert.deepEqual([placeOf({ address: 'https://github.com/ada/walls', folder: 'kitchen', commit: '1a2b3c4d5e' }), placeOf({ address: 'https://git.example/a/b.git', folder: '', commit: '1a2b3c4d5e' })], [{ name: 'github.com/ada/walls', rest: ', folder kitchen, as it was at 1a2b3c4' }, { name: 'git.example/a/b', rest: ', as it was at 1a2b3c4' }])
})

test('an address is told from a search, and gets the start that it most likely has', () => {
  assert.deepEqual(['films', 'home assistant', 'example.org', 'https://a.b/mcp', '192.168.0.5:2283', 'localhost:3000/mcp', 'v1.2'].map(isAddress), [false, false, true, true, true, true, true])
  assert.deepEqual(['api.example.org', '192.168.0.5:2283', 'nas.local/x', 'http://a.b'].map(withStart), ['https://api.example.org', 'http://192.168.0.5:2283', 'http://nas.local/x', 'http://a.b'])
})

test('moments and batteries are said as people do', () => {
  const now = new Date(2026, 11, 27, 11, 30)
  assert.deepEqual([[27, 9], [26, 23], [23, 9], [2, 9]].map(([day, hour]) => when(new Date(2026, 11, day, hour, 5).getTime(), now)), ['09:05', 'Yesterday', 'Wednesday', '2 December'])
  assert.deepEqual([batteryOf(screen), batteryOf({ battery: { power: 'battery', percent: 15 } }), batteryOf({ battery: { power: 'charging', percent: 60 } }), batteryOf({ battery: { power: 'none', percent: null } })], [null, '15%, charge it soon', '60%, charging', null])
})

test('a page has whole bytes in each row, also on a turned or odd screen', () => {
  assert.deepEqual([shapeOf(devices['reterminal-e1003'], true), shapeOf(devices['inkplate-10'], true)].map(({ width, height, dpi }) => [width, height, dpi]), [[1400, 1872, 227], [824, 1200, 150]])
})

test('a button can do what is on the screen and in the home, and says when that is gone', () => {
  const [today, food] = [{ id: 'today', name: 'Today' }, { id: 'food', name: 'Food' }]
  const film = { does: 'scene', from: 'house', id: 'scene.film', name: 'Film' } as const
  const house = [{ id: 'scene.film', name: 'Film' }]
  const { value, options, problem } = choicesOf({ does: 'next' }, screen, [today, food], { house })
  assert.deepEqual(options.map(({ label }) => label), ['Previous dashboard', 'Next dashboard', 'Show Today', 'Start Film', 'Clean the display', 'Nothing'])
  assert.deepEqual([options.find((one) => one.value === value)?.label, options[3].does, problem], ['Next dashboard', film, null])
  const problemOf = (...[now, scenes]: [Parameters<typeof choicesOf>[0], Parameters<typeof choicesOf>[3]]) => choicesOf(now, screen, [today, food], scenes).problem
  assert.deepEqual([problemOf(film, { house }), problemOf(film, { house: null }), problemOf(film, undefined)], [null, null, null], 'a home that is away comes back')
  assert.deepEqual([problemOf(film, { house: [] }), problemOf(film, { hut: house })], Array(2).fill('Film is gone, so this does nothing'))
  assert.equal(problemOf({ does: 'dashboard', id: 'food' }, {}), 'Food is not on Kitchen, so this does nothing')
  assert.equal(choicesOf(film, screen, [today], {}).options.at(-1)?.label, 'Start Film')
})

test('an issue has what a person wrote, and as many of the newest lines of the log as fit', () => {
  const read = ({ address }: { address: string }) => Object.fromEntries(new URL(address).searchParams)
  const short = issueFor({ what: 'It stays white & "blank"', about: 'Aplat 1.4.0\nScreens: none', log: null })
  assert.deepEqual([read(short), short.isWhole], [{ template: 'problem.yml', title: 'It stays white & "blank"', what: 'It stays white & "blank"', report: 'Aplat 1.4.0\nScreens: none' }, true])
  const log = Array.from({ length: 200 }, (_, i) => `15:00:00 kitchen: Line ${i}, with “signs” that become longer`).join('\n')
  const long = issueFor({ what: 'White', about: 'Aplat', log })
  assert.ok(long.address.length <= 6000 && !long.isWhole)
  assert.ok(log.endsWith(`\n${read(long).log}`) && read(long).log.split('\n').length > 20)
  assert.equal(issueFor({ what: 'White', about: 'Aplat', log: 'One line' }).isWhole, true)
})

test('an app that is offline says so once, with the reason', () => {
  const says = (problem: string | null) => stateOfConnection({ state: 'away', awaySince: null, problem })
  assert.deepEqual(['Home Assistant is offline: connection lost.', 'Home Assistant is offline.', 'It wants another key.', null].map(says), ['Offline: connection lost', 'Offline', 'Offline: It wants another key', 'Offline'])
  assert.equal(stateOfConnection({ state: 'works', awaySince: null, problem: null }), null)
})

test('the Home Assistant around Aplat has no address that says something', () => {
  assert.deepEqual(['http://supervisor/core', 'http://192.168.0.5:8123/', null].map(hostOf), ['This Home Assistant', '192.168.0.5:8123', null])
})
