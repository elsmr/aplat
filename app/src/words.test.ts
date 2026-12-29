import assert from 'node:assert/strict'
import { test } from 'node:test'
import { devices } from '../../devices/devices.ts'
import { choicesOf, partsOf, shapeOf, turnsOn } from './hardware.ts'
import { batteryOf, byReady, canUpdate, changedIn, choosableIn, dataOf, extraIn, foundOnce, isAddress, isWrong, missingIn, placeOf, shownOn, turnsOf, when, withStart } from './words.ts'
import type { Example, Job, Need, Screen, Version } from './words.ts'

const screen: Screen = {
  id: 'kitchen', name: 'Kitchen', model: 'reterminal-e1003', turn: 0, dashboard: 'today', dashboards: ['today'], turns: null, hasUrl: false, olderVersion: null, troubles: {}, touch: true, keyboard: 'QWERTY', click: 0, tooWarm: null, deepClean: true, buttons: { left: { does: 'previous' }, right: { does: 'next' }, green: { does: 'clean' } }, air: null, isOnline: true, lastSeen: null, update: null, battery: null,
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

test('a screen that is away or shows trouble is wrong, one that never came is not', () => {
  assert.deepEqual([screen, { ...screen, isOnline: false }, { ...screen, isOnline: false, lastSeen: '2026-12-29T10:00:00Z' }, { ...screen, troubles: { today: 'Does not work' } }].map(isWrong), [false, false, true, true])
})

test('a new version is only offered when it is newer and the screen can get it', () => {
  const newer = 'def5678 2026-12-27 09:00'
  assert.deepEqual([canUpdate(screen, newer), canUpdate(screen, 'x 2026-12-25 09:00'), canUpdate(screen, null), canUpdate({ ...screen, isOnline: false }, newer), canUpdate({ ...screen, firmware: null }, newer)], [true, false, false, false, false])
  const update = { version: newer, step: 'sending', percent: 1, problem: null } as const
  assert.deepEqual([canUpdate({ ...screen, update }, newer), canUpdate({ ...screen, update: { ...update, step: 'failed' } }, newer)], [false, true])
})

test('examples that work at once come first', () => {
  const example = (id: string, ...apps: string[]): Example => ({ id, name: id, about: '', ask: '', optional: [], uses: Object.fromEntries(apps.map((app) => [app, []])) })
  const all = [example('cook', 'norish'), example('desk', 'github', 'linear'), example('time')]
  assert.deepEqual(byReady(all, []).map(({ id }) => id), ['time', 'cook', 'desk'])
  assert.deepEqual(byReady(all, [{ id: 'github' }, { id: 'linear' }]).map(({ id }) => id), ['desk', 'time', 'cook'])
  assert.deepEqual(missingIn(all[1], [{ id: 'github' }]), ['linear'])
  const home = { ...example('home', 'ha', 'norish'), optional: ['ha', 'norish'] }
  assert.deepEqual(byReady([home, ...all], []).map(({ id }) => id), ['home', 'time', 'cook', 'desk'])
  assert.deepEqual([missingIn(home, []), extraIn(home, [{ id: 'ha' }])], [[], ['norish']])
})

test('what a page can do without is chosen from what the home has, and can be let go of', () => {
  const need = (name: string, more: Partial<Need> = {}): Need => ({ name, kind: 'scene', can: ['start'], optional: true, now: null, problem: null, ...more })
  const film = { from: 'ha', id: 'scene.film', label: 'Film' }
  const rows = choosableIn([need('mood.tv', { ask: 'For the film' }), need('mood.bed', { now: { ...film, id: 'scene.gone', label: 'Bed' } }), need('sun.rise'), need('lights', { many: true }), need('lamp', { optional: false })], { 'mood.tv': [film], 'mood.bed': [film], lights: [film], lamp: [film] })
  assert.deepEqual(rows.map(({ label, value, options }) => [label, value, options.map((one) => one.label)]), [['For the film', 'nothing', ['Nothing', 'Film']], ['Mood bed', 'ha scene.gone', ['Nothing', 'Bed', 'Film']]])
  assert.deepEqual(changedIn(rows, { 'mood.tv': 'ha scene.film', 'mood.bed': 'nothing' }), [{ name: 'mood.tv', offer: { from: 'ha', thing: 'scene.film' } }, { name: 'mood.bed', offer: null }])
  assert.deepEqual(changedIn(rows, { 'mood.tv': 'nothing', 'mood.bed': 'ha scene.gone' }), [])
})

test('what comes from a repository says which, and what is private is said once', () => {
  assert.deepEqual([placeOf({ address: 'https://github.com/ada/walls', folder: 'kitchen', commit: '1a2b3c4d5e' }), placeOf({ address: 'https://git.example/a/b.git', folder: '', commit: '1a2b3c4d5e' })], [{ name: 'github.com/ada/walls', rest: ', folder kitchen, as it was at 1a2b3c4' }, { name: 'git.example/a/b', rest: ', as it was at 1a2b3c4' }])
  const noor = { text: 'Noor', why: 'is a name', canStay: true }
  assert.deepEqual(foundOnce([{ ...noor, path: 'index.html', line: 3 }, { ...noor, path: 'Noor.png', line: 0 }]), [{ ...noor, where: ['index.html, line 3', 'Noor.png'] }])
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
  const less = { ...devices['reterminal-e1003'], parts: [{ kind: 'button', id: 'back', name: 'Back', usual: { does: 'nothing' } }, { kind: 'temperature', name: 'Thermometer' }] } as const
  assert.deepEqual(partsOf(less, { ...screen, air }).map(({ name, says }) => [name, says]), [['Back', null], ['Thermometer', '21.5 °C inside the device']])
  assert.deepEqual(partsOf(devices.trmnl, screen).map(({ name, says }) => [name, says]), [['Display', '7.5 inch, 800 by 480']])
  assert.deepEqual(partsOf(devices['reterminal-e1003'], screen).flatMap(({ settings = [] }) => settings.map(({ name }) => name)), ['deepClean', 'touch', 'keyboard', 'click', 'tooWarm'])
})

test('a preview says of which apps the data is made up', () => {
  assert.deepEqual([dataOf([], true), dataOf(['Norish'], true), dataOf(['Norish', 'Todoist'], false)], ['Real data.', 'The data of Norish is made up.', 'The data of Norish and Todoist is made up, the rest is real.'])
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

test('a screen says what turns its dashboards', () => {
  const { parts } = devices['reterminal-e1003']
  const says = (buttons: Partial<Screen['buttons']>, touch = true) => turnsOn(parts, { buttons: { ...screen.buttons, ...buttons } as Screen['buttons'], touch })
  const nothing = { does: 'nothing' } as const
  assert.deepEqual([says({}), says({ left: nothing }), says({ left: nothing, right: nothing }), says({}, false), says({ left: nothing, right: nothing }, false)], [
    'Its left and right button, or two fingers, go to the next one.', 'Its right button, or two fingers, go to the next one.', 'Two fingers go to the next one.', 'Its left and right button go to the next one.', null,
  ])
})
