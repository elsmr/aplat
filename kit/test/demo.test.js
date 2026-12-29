import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { demoChoices, openDemo } from '../demo/demo.js'
import { demoCode, withDemo } from '../demo/script.js'
import { choicesFor, readPackage } from '../../server/src/dashboards/dashboard.ts'

const dashboard = (aplat) => readPackage(JSON.stringify({ aplat: { title: 'x', ...aplat } }))
const HOME = readPackage(readFileSync(new URL('../../dashboards/home/package.json', import.meta.url), 'utf8'))
const soon = () => new Promise((resolve) => { setTimeout(resolve) })
/** All that it told, the newest last. */
const heard = (listen) => { const all = []; listen((one) => all.push(one)); return all }

test('what one presses stays, and a page gets only what its package names', async () => {
  const { home } = openDemo({ dashboard: dashboard({ things: { 'kitchen.ceiling': { kind: 'light', can: ['dim'] }, lights: { kind: 'light', many: true }, weather: { kind: 'weather', many: true } } }) })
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
  const { aplat } = openDemo({ dashboard: dashboard({ connections: { ha: { actions: ['states', 'call_service'] }, norish: { actions: ['list_groceries', 'add_grocery'] }, tasks: { actions: ['list'] } } }), say: (text) => said.push(text) })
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
  const odd = openDemo({ dashboard: dashboard({ connections: { constructor: { actions: ['toString', 'name'] } } }) }).aplat
  assert.deepEqual([await odd.call('constructor', 'toString', {}), await odd.call('constructor', 'name', null)], [null, null])
  const { choices } = dashboard({ choices: { x: { ask: 'x', from: ['constructor', 'keys', {}] } } })
  assert.deepEqual(demoChoices(choices), { x: null })
})

test('an app that is away, empty lists, long ones and long texts', async () => {
  const about = dashboard({ connections: { calendar: { actions: ['list_events'] } }, things: { list: { kind: 'list', can: ['tick'], many: true } } })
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

test('what is chosen in Demo is of the home that does not exist, never of the real one', () => {
  const { choices } = dashboard({ choices: { hours: { ask: 'Time', of: ['24 hours', '12 hours'] }, washer: { ask: 'The washing machine', from: ['ha', 'states', { kind: 'sensor' }] }, who: { ask: 'Calendars', from: ['ha', 'states', { kind: 'calendar' }], many: true }, stop: { ask: 'Your stop', example: 'Harbour' }, all: { ask: 'Meters', none: 'All', from: ['ha', 'states', {}], many: true } } })
  const chosen = { hours: '12 hours', washer: { id: 'sensor.real', name: 'Real' }, who: [{ id: 'calendar.real', name: 'Real' }], stop: 'Real street' }
  const demo = demoChoices(choices, chosen)
  assert.deepEqual([demo.hours, demo.washer.id, demo.who.length, demo.stop, demo.all], ['12 hours', 'sensor.washing_machine_state', 2, 'Harbour', []])
  assert.ok(!JSON.stringify(demo).includes('Real'))
  assert.deepEqual(choicesFor(choices, null), { hours: '24 hours', washer: null, who: [], stop: 'Harbour', all: [] })
})

test('every action that Home and the examples use has an answer', async () => {
  const folder = new URL('../examples/', import.meta.url)
  const all = [HOME, ...readdirSync(folder, { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => readPackage(readFileSync(new URL(`${name}/package.json`, folder), 'utf8')))]
  const said = []
  for (const dashboard of all) {
    const { aplat } = openDemo({ dashboard, say: (text) => said.push(text) })
    for (const [app, actions] of Object.entries(dashboard.uses)) for (const action of actions) await aplat.call(app, action, { path: '/memories', id: 'risotto', recipeId: 'risotto', ids: ['sensor.solar_power'], name: 'x', date: '2026-12-29' })
    assert.ok(Object.values(dashboard.uses).length === dashboard.optional.length && Object.values(dashboard.needs).every(({ optional }) => optional), `${dashboard.name} needs nothing`)
  }
  assert.deepEqual(said, [])
})

test('as one text it is the same, holds a clock still, and has no way to ask anybody', async () => {
  const open = runInNewContext(demoCode, { setInterval, queueMicrotask, structuredClone })
  const [one, other] = [openDemo, open].map((open) => open({ dashboard: HOME, now: '2026-12-28T17:45' }))
  const [first, second] = await Promise.all([one, other].map(({ aplat }) => aplat.call('norish', 'get_planned_recipes', {}).then((answer) => JSON.stringify(answer))))
  assert.equal(first, second)
  assert.equal(one.aplat.now.getHours(), 17)
  assert.doesNotMatch(demoCode, /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|ipcRenderer|import|require)\b/)
  assert.match(withDemo('\n<!-- by Ada -->\n<!doctype html><p>', {}), /^\n<!-- by Ada -->\n<!doctype html><script>/, 'else the page is drawn as one of long ago')
  assert.match(withDemo('<!DOCTYPE html>\n<p>', { state: '</script>' }), /^<!DOCTYPE html><script>[^]*\\u003c\/script>[^]*<\/script>\n<p>$/)
})

test('the weather of Demo agrees with itself', async () => {
  const { aplat } = openDemo({ dashboard: dashboard({ connections: { 'open-meteo': { actions: ['request'] } } }), now: '2026-12-28T12:00' })
  const { hourly } = await aplat.call('open-meteo', 'request', { path: '/v1/forecast', query: { hourly: 'precipitation,precipitation_probability,weather_code' } })
  assert.ok(hourly.precipitation.some((mm) => mm > 0))
  hourly.precipitation.forEach((mm, i) => assert.equal(mm > 0, hourly.precipitation_probability[i] > 50 && hourly.weather_code[i] === 61))
})
