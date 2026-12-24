import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { panels } from '../src/panels/panel.ts'
import { changeScreen, readSettings } from '../src/settings.ts'

const key = 'ab'.repeat(32)
const good = { id: 'kitchen', name: 'Kitchen', key, url: 'http://127.0.0.1/' }
const text = (screens: unknown, more = {}) => JSON.stringify({ port: 4180, screens, ...more })

test('good settings are read', () => {
  const { port, screens, pretend } = readSettings(text([good], { pretend: 'https://example.org/' }))
  assert.deepEqual([port, screens], [4180, [{ ...good, key: Buffer.from(key, 'hex'), dashboard: null, home: false, model: 'reterminal-e1003', panel: panels['reterminal-e1003'] }]])
  assert.equal(pretend?.key.length, 32)
  assert.equal(readSettings(text([])).pretend, null)
  const connections = { house: { kind: 'home-assistant', access: 'home.json' }, outside: { kind: 'open-meteo', latitude: 1, longitude: 2 }, kitchen: { kind: 'norish', access: 'norish.json' } }
  const things = { lamp: { from: 'house', id: 'light.lamp' }, sky: { from: 'outside', id: 'weather' }, shopping: { from: 'kitchen', id: 'groceries', can: ['tick'] } }
  const withHome = readSettings(text([{ ...good, home: true }], { connections, things, pretend: { url: 'https://example.org/', home: true } }))
  assert.deepEqual([withHome.things?.mayChange, withHome.screens[0].home, withHome.pretend?.home], [false, true, true])
})

test('a screen may be another model', () => {
  const { screens, pretend } = readSettings(text([{ ...good, model: 'trmnl' }], { pretend: { url: 'https://example.org/', model: 'trmnl' } }))
  assert.deepEqual([screens[0].panel, pretend?.panel], [panels.trmnl, panels.trmnl])
  for (const model of ['', 'toString', 5, null]) {
    assert.throws(() => readSettings(text([{ ...good, model }])), /reterminal-e1003, trmnl/)
    assert.throws(() => readSettings(text([], { pretend: { url: 'https://example.org/', model } })), /reterminal-e1003, trmnl/)
  }
})

test('a screen shows a dashboard or a url, and only what was asked is changed in the file', () => {
  const connections = { house: { kind: 'home-assistant', access: 'home.json' } }
  const things = { counter: { from: 'house', id: 'light.a' } }
  const before = text([good, { ...good, id: 'hall', url: undefined, dashboard: 'clock' }], { connections, things, dashboards: { clock: { lamp: 'counter' } }, pretend: 'https://example.org/', mine: 1 })
  assert.deepEqual([...readSettings(before).rights], [['clock', new Map([['lamp', 'counter']])]])
  assert.deepEqual(readSettings(before).screens.map(({ dashboard, url }) => [dashboard, url]), [[null, good.url], ['clock', null]])
  const after = changeScreen(changeScreen(before, 'kitchen', { dashboard: 'clock', name: 'Cook' }), 'pretend', { dashboard: 'clock' })
  const { screens, ...more } = JSON.parse(before)
  assert.deepEqual(JSON.parse(after), { ...more, pretend: { url: 'https://example.org/', dashboard: 'clock' }, screens: [{ ...good, name: 'Cook', dashboard: 'clock' }, screens[1]] })
  assert.deepEqual(JSON.parse(changeScreen(after, 'kitchen', { dashboard: null })).screens[0], { ...good, name: 'Cook' })
  assert.throws(() => readSettings(changeScreen(before, 'hall', { dashboard: null })), /"hall" needs a "dashboard" or a "url"/)
  assert.throws(() => changeScreen(before, 'nobody', { name: 'x' }), /no screen "nobody"/)
  for (const wrong of [{ '../x': {} }, { clock: { lamp: 'other' } }, { clock: { lamp: 1 } }]) assert.throws(() => readSettings(text([], { connections, things, dashboards: wrong })), /dashboard/)
  for (const dashboard of ['../x', 'Clock', '', 'xn--a', null]) assert.throws(() => readSettings(text([{ ...good, dashboard }])), /name of a folder/)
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
