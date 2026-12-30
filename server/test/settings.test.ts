import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { devices } from '@elsmr/eink-devices'
import type { Part } from '@elsmr/eink-devices'
import { FORM } from '../src/form.ts'
import { buttonsFor, chosenFor, closesMessages } from '../src/chosen.ts'
import { panels } from '@elsmr/aplat-dashboard/panel'
import { addScreen, changeHome, changeScreen, readSettings, removeScreen, withoutThings } from '../src/settings.ts'

const key = 'ab'.repeat(32)
const good = { id: 'kitchen', name: 'Kitchen', key, url: 'http://127.0.0.1/' }
const USUAL = { left: { does: 'previous' }, right: { does: 'next' }, green: { does: 'clean' } }
const text = (screens: unknown, more = {}) => JSON.stringify({ form: FORM, port: 4180, screens, ...more })

test('good settings are read', () => {
  const { port, screens, pretend } = readSettings(text([good], { pretend: 'https://example.org/' }))
  assert.deepEqual([port, screens], [4180, [{ ...good, key: Buffer.from(key, 'hex'), dashboard: null, dashboards: [], turns: null, home: false, deepClean: '03:00', click: 0, tooWarm: null, pinch: false, buttons: USUAL, model: 'reterminal-e1003', panel: panels['reterminal-e1003'], every: 15, turn: 0, mac: null }]])
  assert.equal(pretend?.key.length, 32)
  assert.equal(readSettings(text([])).pretend, null)
  assert.deepEqual([false, true, '04:30'].map((deepClean) => readSettings(text([{ ...good, deepClean }])).screens[0].deepClean), [false, '03:00', '04:30'], 'as before, and a time')
  assert.throws(() => readSettings(text([{ ...good, deepClean: 'no' }])), /"deepClean" of screen "kitchen"/)
  const connections = { house: { kind: 'home-assistant', access: 'home.json' }, outside: { kind: 'open-meteo', latitude: 1, longitude: 2 }, kitchen: { kind: 'norish', access: 'norish.json' } }
  const things = { lamp: { from: 'house', id: 'light.lamp' }, sky: { from: 'outside', id: 'weather' }, shopping: { from: 'kitchen', id: 'groceries', can: ['tick'] } }
  const withHome = readSettings(text([{ ...good, home: true }], { connections, things, pretend: { url: 'https://example.org/', home: true } }))
  assert.deepEqual([withHome.things.mayChange, withHome.screens[0].home, withHome.pretend?.home], [false, true, true])
})

test('a screen may be another model', () => {
  const { screens, pretend } = readSettings(text([{ ...good, model: 'trmnl' }], { pretend: { url: 'https://example.org/', model: 'trmnl' } }))
  assert.deepEqual([screens[0].panel, pretend?.panel], [panels.trmnl, panels.trmnl])
  for (const model of ['', 'toString', 5, null]) {
    assert.throws(() => readSettings(text([{ ...good, model }])), /reterminal-e1003, trmnl/)
    assert.throws(() => readSettings(text([], { pretend: { url: 'https://example.org/', model } })), /reterminal-e1003, trmnl/)
  }
})

test('a screen hears a pinch only when its settings say so', () => {
  const next = changeScreen(text([good]), 'kitchen', { pinch: true })
  assert.equal(readSettings(next).screens[0].pinch, true)
  assert.equal(readSettings(changeScreen(next, 'kitchen', { pinch: null })).screens[0].pinch, false)
  for (const wrong of [{ pinch: 1 }, { pinch: true, model: 'trmnl' }]) assert.throws(() => readSettings(text([{ ...good, ...wrong }])), /"pinch" of screen "kitchen" must be true or false/)
})

test('a screen that once chose other letters for its keyboard is still a good screen', () => {
  assert.deepEqual(readSettings(text([{ ...good, keyboard: 'AZERTY' }])), readSettings(text([good])))
})

test('a screen has a click and a correction of its thermometer, which can change without the rest', () => {
  const [{ click, tooWarm }] = readSettings(text([{ ...good, click: 3, tooWarm: 1.5 }])).screens
  assert.deepEqual([click, tooWarm], [3, 1.5])
  for (const wrong of [{ click: 7 }, { click: -1 }, { click: '3' }, { tooWarm: '1' }, { tooWarm: 11 }]) assert.throws(() => readSettings(text([{ ...good, ...wrong }])), new RegExp(`"${Object.keys(wrong)[0]}" of screen "kitchen"`))
  assert.throws(() => readSettings(text([{ ...good, model: 'trmnl', click: 1 }])), /no buzzer/)
  const changed = changeScreen(text([good]), 'kitchen', { click: 2, tooWarm: 1 })
  assert.deepEqual(JSON.parse(changed).screens, [{ ...good, click: 2, tooWarm: 1 }])
  assert.deepEqual(JSON.parse(changeScreen(changed, 'kitchen', { click: null })).screens, [{ ...good, tooWarm: 1 }])
})

test('a device can be set only where it has a part for it', () => {
  const settingsOf = (parts: readonly Part[]) => parts.flatMap(({ settings = [] }) => settings)
  const [e1003, buzzer] = [devices['reterminal-e1003'], { kind: 'buzzer', name: 'Buzzer', settings: [{ name: 'click', label: 'Tap', type: 'choice', options: [0, 1], usual: 1 }] } as const satisfies Part]
  assert.deepEqual(Object.fromEntries(settingsOf(e1003.parts).map(({ name, usual }) => [name, usual])), chosenFor('it', e1003, {}))
  assert.deepEqual([{}, { click: 0 }].map((given) => chosenFor('it', { parts: [buzzer] }, given).click), [1, 0])
  assert.throws(() => chosenFor('it', { parts: [buzzer] }, { click: 5 }), /"click" of it must be 0 or 1/)
  assert.throws(() => chosenFor('it', { parts: [buzzer] }, { tooWarm: 1 }), /"tooWarm" of it, because it has no thermometer/)
  assert.ok(readSettings(text([{ ...good, model: 'trmnl', deepClean: false }])), 'as before')
  assert.throws(() => chosenFor('it', { parts: [] }, { touch: false }), /no touch/)
  assert.throws(() => readSettings(text([], { pretend: { url: 'https://example.org/', model: 'kobo-clara' } })), /only be one of: reterminal-e1003, trmnl/)
  assert.deepEqual(Object.entries(devices).filter(([, { isTried }]) => isTried).map(([name]) => name), ['reterminal-e1003'])
})

test('each button of a device does what someone chose, else what is usual, and never opens a lock', () => {
  const film = { does: 'scene', from: 'house', id: 'scene.film', name: 'Film' }
  const buttons = { left: film, green: { does: 'dashboard', id: 'food' } }
  assert.deepEqual(readSettings(changeScreen(text([good]), 'kitchen', { buttons })).screens[0].buttons, { ...USUAL, ...buttons })
  const wrong = [{ does: 'unlock' }, { ...film, id: 'lock.front' }, { ...film, id: 'scene.film, lock.front' }, { ...film, id: 'alarm_control_panel.home' }, { does: 'scene', id: 'scene.film' }, { does: 'dashboard' }, 'next', null]
  for (const one of wrong) assert.throws(() => buttonsFor('it', devices['reterminal-e1003'], { left: one }), /The button "left" of it must be like/)
  for (const one of [{ middle: film }, 'next', null]) assert.throws(() => buttonsFor('it', devices['reterminal-e1003'], one), /some of: left, right, green/)
  assert.deepEqual(readSettings(text([{ ...good, model: 'trmnl' }])).screens[0].buttons, {})
  assert.throws(() => readSettings(text([{ ...good, model: 'trmnl', buttons }])), /Leave out "buttons" of screen "kitchen"/)
  const other = { parts: [{ kind: 'button', id: 'back', name: 'Back', usual: { does: 'clean' } }] } as const
  assert.deepEqual([buttonsFor('it', other), closesMessages(other, 'back'), closesMessages(other, 'green')], [{ back: { does: 'clean' } }, true, false])
})

test('nobody hears what the screens measure until the settings say so', () => {
  assert.deepEqual([readSettings(text([])).sensors, readSettings(text([], { sensors: ['house'] })).sensors], [[], ['house']])
  assert.throws(() => readSettings(text([], { sensors: 'house' })), /"sensors"/)
})

test('a screen that fetches a picture says how often, how it hangs and which device it is', () => {
  const small = { ...good, model: 'trmnl' }
  const [{ every, turn, mac, panel }] = readSettings(text([{ ...small, every: 30, turn: 90, mac: '94:a9:90:00:00:01' }])).screens
  assert.deepEqual([every, turn, mac, panel], [30, 90, '94:A9:90:00:00:01', { ...panels.trmnl, width: 480, height: 800 }])
  for (const wrong of [{ every: 0 }, { every: 1.5 }, { every: '5' }, { every: 1441 }, { turn: 45 }, { turn: '90' }, { mac: '94a990000001' }, { mac: 5 }]) {
    assert.throws(() => readSettings(text([{ ...small, ...wrong }])), new RegExp(`"${Object.keys(wrong)[0]}" of screen "kitchen"`))
  }
  for (const more of [{ every: 5 }, { mac: '94:A9:90:00:00:01' }]) assert.throws(() => readSettings(text([{ ...good, ...more }])), /changes at once/)
  const other = { ...small, id: 'hall', key: 'cd'.repeat(32), mac: '94:A9:90:00:00:01' }
  assert.throws(() => readSettings(text([{ ...small, mac: '94:a9:90:00:00:01' }, other])), /same "mac"/)
  assert.throws(() => readSettings(text([good, { ...good, id: 'hall' }])), /same key/)
  for (const one of Object.values(panels)) assert.ok(one.width % 8 === 0 && (one.listens === 'always' || one.height % 8 === 0))
})

test('any screen can hang upright, one with touch can go without, and one that we do not know says its size', () => {
  const [screen] = readSettings(text([{ ...good, turn: 90, touch: false }])).screens
  assert.deepEqual([screen.turn, screen.panel], [90, { ...panels['reterminal-e1003'], width: 1400, height: 1872, touch: 'none' }])
  const size = { width: 825, height: 1200, inches: 9.7, shades: 4 }
  const [other] = readSettings(text([{ ...good, model: 'other', size }])).screens
  assert.deepEqual([other.panel.width, other.panel.height, other.panel.dpi, other.panel.shades, other.panel.listens], [824, 1200, 150, 4, 'sometimes'])
  for (const wrong of [{ width: 100 }, { inches: 0 }, { shades: 3 }]) assert.throws(() => readSettings(text([{ ...good, model: 'other', size: { ...size, ...wrong } }])), /"size" of a screen/)
  assert.throws(() => readSettings(text([{ ...good, model: 'trmnl', touch: false }])), /"touch" of screen "kitchen"/)
})

test('a new screen has nothing on it, and leaves the others as they are', () => {
  const before = text([good], { mine: 1 })
  const after = addScreen(before, { id: 'hall', name: 'Hall', key: 'cd'.repeat(32), model: 'trmnl' })
  assert.deepEqual(readSettings(after).screens.map(({ id, dashboard, url }) => [id, dashboard, url]), [['kitchen', null, good.url], ['hall', null, null]])
  assert.deepEqual(JSON.parse(removeScreen(after, 'hall')), JSON.parse(before))
})

test('a screen shows a dashboard or a url, and only what was asked is changed in the file', () => {
  const connections = { house: { kind: 'home-assistant', access: 'home.json' } }
  const things = { counter: { from: 'house', id: 'light.a' } }
  const before = text([good, { ...good, id: 'hall', key: 'cd'.repeat(32), url: undefined, dashboard: 'clock' }], { connections, things, dashboards: { clock: { lamp: { thing: 'counter', can: ['dim'] } } }, pretend: 'https://example.org/', mine: 1 })
  assert.deepEqual([...readSettings(before).rights], [['clock', new Map([['lamp', { thing: 'counter', can: ['dim'] }]])]])
  assert.deepEqual(readSettings(before).screens.map(({ dashboard, url }) => [dashboard, url]), [[null, good.url], ['clock', null]])
  const after = changeScreen(changeScreen(before, 'kitchen', { dashboard: 'clock', name: 'Cook' }), 'pretend', { dashboard: 'clock' })
  const { screens, ...more } = JSON.parse(before)
  assert.deepEqual(JSON.parse(after), { ...more, pretend: { url: 'https://example.org/', dashboard: 'clock' }, screens: [{ ...good, name: 'Cook', dashboard: 'clock' }, screens[1]] })
  assert.deepEqual(JSON.parse(changeScreen(after, 'kitchen', { dashboard: null })).screens[0], { ...good, name: 'Cook' })
  assert.deepEqual(readSettings(changeScreen(before, 'hall', { dashboard: null })).screens.map(({ dashboard, dashboards }) => [dashboard, dashboards]).at(-1), [null, []])
  assert.throws(() => changeScreen(before, 'nobody', { name: 'x' }), /no screen "nobody"/)
  for (const wrong of [{ '../x': {} }, { clock: { lamp: { thing: 'other' } } }, { clock: { lamp: 'counter' } }, { clock: { lamp: { thing: 'counter', can: 'dim' } } }]) assert.throws(() => readSettings(text([], { connections, things, dashboards: wrong })), /dashboard/)
  for (const dashboard of ['../x', 'Clock', '', 'xn--a', null]) assert.throws(() => readSettings(text([{ ...good, dashboard }])), /name of a folder/)
})

test('a screen has a list of dashboards, and one alone is the same as a list of one', () => {
  const small = { ...good, url: undefined }
  const roundOf = (screen: object) => (({ dashboard, dashboards, turns }) => ({ dashboard, dashboards, turns }))(readSettings(text([screen])).screens[0])
  assert.deepEqual(roundOf({ ...small, dashboard: 'home' }), { dashboard: 'home', dashboards: ['home'], turns: null })
  assert.deepEqual(roundOf({ ...small, dashboards: ['home', 'week'], turns: { every: 10 } }), { dashboard: 'home', dashboards: ['home', 'week'], turns: { every: 10, unit: 'minutes' } })
  assert.equal(roundOf({ ...small, dashboard: 'week', dashboards: ['home', 'week'] }).dashboard, 'week')
  for (const wrong of [{ dashboards: 'home' }, { dashboards: ['home', 'home'] }, { dashboards: ['Home'] }, { dashboard: 'x', dashboards: ['home'] }, ...[{ every: 0 }, { every: 5, from: { home: '20:00' } }, { from: {} }, { from: { week: '20:00' } }, { from: { home: '24:00' } }, 'x'].map((turns) => ({ dashboards: ['home'], turns }))]) {
    assert.throws(() => roundOf({ ...small, ...wrong }), /of screen "kitchen" must/)
  }
})

test('a dashboard is added, taken off and moved', () => {
  const daily = (...blocks: object[]) => ({ plans: [{ on: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], blocks }], other: null })
  const change = (before: string, round: Record<string, unknown>) => changeScreen(before, 'kitchen', round)
  const roundOf = (one: string) => (({ dashboard, dashboards, turns }) => [dashboard, dashboards, turns])(JSON.parse(one).screens[0])
  const two = change(change(text([good]), { dashboard: 'home' }), { dashboard: 'week' })
  assert.deepEqual(roundOf(two), ['week', ['home', 'week'], undefined])
  const three = change(two, { dashboards: ['cook', 'week', 'home'], turns: { from: { cook: '17:00', home: '20:00' } } })
  assert.deepEqual(roundOf(three), ['week', ['cook', 'week', 'home'], { from: { cook: '17:00', home: '20:00' } }])
  assert.deepEqual(roundOf(change(three, { dashboards: ['home', 'cook'] })), ['home', ['home', 'cook'], daily({ at: '17:00', dashboard: 'cook' }, { at: '20:00', dashboard: 'home' })])
  assert.deepEqual(roundOf(change(three, { dashboards: ['week', 'home'] })), ['week', ['week', 'home'], daily({ at: '20:00', dashboard: 'home' })])
  assert.deepEqual(roundOf(change(three, { dashboards: ['week'] })), ['week', undefined, undefined])
  assert.deepEqual(roundOf(change(three, { turns: null })), ['week', ['cook', 'week', 'home'], undefined])
  for (const none of [{ dashboard: null }, { dashboards: [] }]) assert.deepEqual(JSON.parse(change(three, none)).screens[0], good)
})

test('things that go away also leave the dashboards, and all else in the file stays', () => {
  const light = { from: 'house', id: 'light.a' }
  const before = text([good], { mine: 1, connections: { house: { kind: 'home-assistant', access: 'home.json' } }, things: { a: light, b: light }, dashboards: { clock: { one: { thing: 'a' }, two: { thing: 'b' } } } })
  const after = changeHome(before, (settings) => withoutThings(settings, (name) => name === 'a'))
  assert.deepEqual(JSON.parse(after), { ...JSON.parse(before), things: { b: light }, dashboards: { clock: { two: { thing: 'b' } } } })
  assert.equal(readSettings(before, '/somewhere').things.connections.get('house')?.access, '/somewhere/home.json')
  assert.equal(readSettings(text([])).things.connections.size, 0)
})

test('odd settings that worked go on working', () => {
  const sky = { kind: 'open-meteo', latitude: 1, longitude: 2, title: 5, access: 5 }
  const odd = readSettings(text([{ ...good, model: 'other', size: { width: 825, height: 1200, inches: '9.7' } }, { ...good, id: 'hall', key: 'cd'.repeat(32), url: undefined, dashboard: null, dashboards: 5, turns: 'x' }], { connections: { constructor: sky }, things: { sky: { from: 'constructor', id: 'weather' } }, dashboards: { constructor: { sky: { thing: 'sky' } } }, messages: null }))
  const { settings: _, source, ...connection } = odd.things.connections.get('constructor')!
  assert.deepEqual([odd.screens[0].panel.dpi, odd.screens[1].dashboards, source.kind, connection, [...odd.rights.keys()], odd.messages], [150, [], 'open-meteo', { access: null, title: null }, ['constructor'], { from: [], apps: [] }])
  for (const none of [null, false, 5, []]) assert.equal(readSettings(text([], { connections: none, dashboards: none })).things.connections.size, 0)
})

test('mistakes are explained without showing the key', () => {
  const wrong = [null, { ...good, id: 'Kitchen!' }, { ...good, id: 'pretend' }, { ...good, name: '' }, { ...good, key: `${key}cd` }, { ...good, url: 'file:///etc/passwd' }]
  const house = { kind: 'home-assistant', access: 'x' }
  const texts = [...wrong.map((screen) => text([screen])), text([good, good]), text([], { port: 0 }), text([], { pretend: 'x' }), text([{ ...good, home: true }]), text([], { things: [] }), text([], { connections: { house }, things: { door: { from: 'house', id: 'lock.front' } } }), text([], { things: { door: { from: 'house', id: 'light.a' } } }),
    ...[{ kind: 'x' }, { kind: 'home-assistant' }, { kind: 'norish' }, { kind: 'open-meteo' }, { kind: 'open-meteo', latitude: 91, longitude: 0 }].map((one) => text([], { connections: { one }, things: {} })), text([], { things: {}, mayChange: 1 }), text(null), `{"key": "${key}"`, 'null']
  for (const one of texts) assert.throws(() => readSettings(one), (error: Error) => error.message.length > 10 && !error.message.includes(key))
})

test('the example only needs a key', () => {
  const example = readFileSync(new URL('../screens.example.json', import.meta.url), 'utf8')
  assert.throws(() => readSettings(example), /"kitchen" needs a "key"/)
  assert.equal(readSettings(example.replace(/make one with[^"]*/, key)).screens.length, 1)
})
