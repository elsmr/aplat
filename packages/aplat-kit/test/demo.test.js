import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import * as v from 'valibot'
import { demoChoices, openDemo } from '../demo/demo.js'
import { demoCode, withDemo } from '../demo/script.js'
import { ACTIONS, MANY, SEEN } from '../things.ts'

const FOOD = { uses: { norish: ['get_planned_recipes'] } }
const soon = () => new Promise((resolve) => { setTimeout(resolve) })
/** All that it told, the newest last. */
const heard = (listen) => { const all = []; listen((one) => all.push(one)); return all }

test('what one presses stays, and a page gets only what its package names', async () => {
  const { home } = openDemo({ dashboard: { needs: { 'kitchen.ceiling': { kind: 'light', can: ['dim'] }, lights: { kind: 'light', can: [], many: true }, weather: { kind: 'weather', can: [], many: true } } } })
  const views = heard(home.listen)
  await soon()
  assert.equal(views[0].things['kitchen.ceiling'].label, 'Kitchen ceiling')
  assert.deepEqual([...new Set(Object.values(views[0].things).map(({ kind }) => kind))], ['light', 'weather'])
  await home.act('kitchen.ceiling', 'dim', 40)
  await soon()
  assert.deepEqual([views.at(-1).things['kitchen.ceiling'].level, views.at(-1).things['kitchen.ceiling'].isOn], [40, true])
  for (const [name, what, value] of [['lights/ha/light.desk', 'dim', 1], ['kitchen.ceiling', 'switch', true], ['nope', 'dim', 1], ['toString', 'dim', 1]]) await assert.rejects(home.act(name, what, value), /may not do that/)
  await assert.rejects(home.act('kitchen.ceiling', 'dim', 101), /does not know this value/)
})

test('an app is asked and changed as at home, and what follows it hears the change', async () => {
  const said = []
  const { aplat } = openDemo({ dashboard: { uses: { ha: ['states', 'call_service'], norish: ['list_groceries', 'add_grocery'], tasks: ['list'] } }, say: (text) => said.push(text) })
  const [lamps, groceries] = [['ha', 'states', { kind: 'light' }], ['norish', 'list_groceries', {}]].map((ask) => heard((fn) => aplat.follow(...ask, fn)))
  await soon()
  await aplat.call('ha', 'call_service', { domain: 'light', service: 'turn_on', target: { entity_id: 'light.desk' }, data: { brightness_pct: 100 } })
  await aplat.call('norish', 'add_grocery', { name: 'Leek' })
  await soon()
  assert.deepEqual([lamps[0], lamps.at(-1)].map(({ answer }) => answer.find(({ entity_id: id }) => id === 'light.desk').state), ['off', 'on'])
  assert.equal(groceries.at(-1).answer.at(-1).name, 'Leek')
  await assert.rejects(aplat.call('ha', 'history', {}), /may not use "history" of "ha"/)
  assert.equal(await aplat.call('tasks', 'list', {}), null)
  assert.match(said.join(), /no answer for "list" of "tasks"/)
  const odd = openDemo({ dashboard: { uses: { constructor: ['toString', 'name'] } } }).aplat
  assert.deepEqual([await odd.call('constructor', 'toString', {}), await odd.call('constructor', 'name', null)], [null, null])
  assert.deepEqual(demoChoices({ x: { ask: 'x', from: ['constructor', 'keys', {}] } }), { x: null })
})

test('an app that is away, empty lists, long ones and long texts', async () => {
  const about = { uses: { calendar: ['list_events'] }, needs: { list: { kind: 'list', can: ['tick'], many: true } } }
  const eventsIn = async (state) => openDemo({ dashboard: about, state }).aplat.call('calendar', 'list_events', {}).then(({ events }) => events)
  await assert.rejects(eventsIn('away'), /"Calendar" does not answer/)
  assert.deepEqual(await eventsIn('empty'), [])
  assert.ok((await eventsIn('many')).length >= 30)
  assert.ok((await eventsIn('long')).every(({ title, who }) => title.length > 60 && who.length < 12))
  const { home } = openDemo({ dashboard: about, state: 'away' })
  const view = await new Promise(home.listen)
  assert.ok(Object.values(view.things)[0].oldSince)
  await assert.rejects(home.act('list/norish/groceries', 'tick', { item: '1', done: true }), /is offline/)
})

test('as one text it is the same, holds a clock still, and has no way to ask anybody', async () => {
  const open = runInNewContext(demoCode, { setInterval, queueMicrotask, structuredClone })
  const [one, other] = [openDemo, open].map((open) => open({ dashboard: FOOD, now: '2026-12-28T17:45' }))
  const [first, second] = await Promise.all([one, other].map(({ aplat }) => aplat.call('norish', 'get_planned_recipes', {}).then((answer) => JSON.stringify(answer))))
  assert.equal(first, second)
  assert.equal(one.aplat.now.getHours(), 17)
  assert.doesNotMatch(demoCode, /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|ipcRenderer|import|require)\b/)
  assert.match(withDemo('\n<!-- by Ada -->\n<!doctype html><p>', {}), /^\n<!-- by Ada -->\n<!doctype html><script>/, 'else the page is drawn as one of long ago')
  assert.match(withDemo('<!DOCTYPE html>\n<p>', { state: '</script>' }), /^<!DOCTYPE html><script>[^]*\\u003c\/script>[^]*<\/script>\n<p>$/)
})

test('the weather of Demo agrees with itself', async () => {
  const { aplat } = openDemo({ dashboard: { uses: { 'open-meteo': ['request'] } }, now: '2026-12-28T12:00' })
  const { hourly } = await aplat.call('open-meteo', 'request', { path: '/v1/forecast', query: { hourly: 'precipitation,precipitation_probability,weather_code' } })
  assert.ok(hourly.precipitation.some((mm) => mm > 0))
  hourly.precipitation.forEach((mm, i) => assert.equal(mm > 0, hourly.precipitation_probability[i] > 50 && hourly.weather_code[i] === 61))
})

test('all that Demo has is as the schemas say, and it takes what a real home takes', async () => {
  const one = (kind, can = []) => ({ kind, can })
  const needs = { ...Object.fromEntries(MANY.map((kind) => [kind, { ...one(kind), many: true }])), scene: one('scene', ['start']), sensor: one('sensor') }
  for (const state of ['usual', 'empty', 'many', 'long', 'away']) {
    const { things } = await new Promise(openDemo({ dashboard: { needs }, state }).home.listen)
    assert.deepEqual(new Set(Object.values(things).map(({ kind }) => kind)), new Set(Object.keys(ACTIONS)))
    for (const [name, thing] of Object.entries(things)) assert.deepEqual(v.parse(SEEN, thing), JSON.parse(JSON.stringify(thing)), name)
  }
  const values = [true, false, 0, 40.6, 100, 101, -1, NaN, Infinity, '40', 'eco', 'auto', 'high', null, undefined, { item: '1', done: true }, { item: 1, done: true }]
  // The fan of Demo has no speeds to choose from.
  const { speed: _, ...fan } = ACTIONS.fan
  for (const [kind, actions] of Object.entries({ ...ACTIONS, fan })) for (const [what, { value }] of Object.entries(actions)) for (const given of values) {
    const { home } = openDemo({ dashboard: { needs: { it: one(kind, [what]) } } })
    assert.equal(await home.act('it', what, given).then(() => true, () => false), v.is(value, given), `${kind} ${what} ${JSON.stringify(given)}`)
  }
})
