import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { openActions } from '../src/actions/actions.ts'
import type { Live, Offer } from '../src/actions/actions.ts'
import { openVisit } from '../src/actions/visit.ts'
import type { Told } from '../src/actions/visit.ts'
import { openApi } from '../src/connections/app/api.ts'
import { openMcp } from '../src/connections/app/mcp.ts'
import { USUAL_SEND, doorOf } from '../src/connections/app/web.ts'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import { OFFERS } from '../src/connections/norish/actions.ts'
import { norish } from '../src/connections/norish/source.ts'
import { openTools } from '../src/mcp/tools.ts'
import { make } from '../src/rehearse/make.ts'
import type { Making } from '../src/rehearse/make.ts'
import { openRehearsals } from '../src/rehearse/rehearsals.ts'
import { rehearse } from '../src/rehearse/rehearse.ts'
import type { How } from '../src/rehearse/rehearse.ts'
import { fromSchema, learn, merge } from '../src/rehearse/shape.ts'
import { TOKEN, pretendHome } from './pretend-home.ts'
import { MCP_KEY, pretendApi, pretendMcp } from './pretend-mcp.ts'
import { KEY, pretendNorish, uuid } from './pretend-norish.ts'

const NOW = Date.parse('2026-12-27T12:00:00Z')
const HOUR = 3_600_000
const until = async (isTrue: () => unknown) => {
  for (let i = 0; i < 250; i++, await wait(20)) if (isTrue()) return
  assert.fail(`waited too long for ${isTrue}`)
}
const door = (url: string, key: string, send = USUAL_SEND) => doorOf({ url, key, send })
const making = (more: Partial<Making> = {}): Making => ({ input: {}, now: NOW, seed: '1', topic: 'norish list_groceries', ...more })
const memory = (live: () => Live, kept: unknown = null) => {
  const saved: unknown[] = []
  return { saved, ...openRehearsals({ live, kept, keep: async (one) => { saved.push(one) }, nameOf: (id) => `my-${id}` }) }
}
const one = (id: string, offer: Offer) => {
  const all = memory(() => actions)
  const actions: Live = openActions({ connected: () => [{ id, name: id, offer, problem: null }], heard: all.heard })
  return { ...all, actions }
}

/** One of each kind of app, with what was done to them for real. */
const house = async (t: TestContext) => {
  const [machine, api, home, kitchen] = [await pretendMcp(), await pretendApi(), await pretendHome(), await pretendNorish()]
  const [ha, no] = [homeAssistant.open(null, { url: home.url, token: TOKEN }, [], () => {}, () => {}), norish.open(null, { url: kitchen.url, key: KEY }, [], () => {}, () => {})]
  t.after(() => { ha.close(); no.close(); return Promise.all([machine.stop(), api.stop(), home.stop(), kitchen.stop()]) })
  const offers = { washing: openMcp(door(machine.url, MCP_KEY)), app: openApi(door(api.url, 'k'), null), ha: ha.offer!, norish: no.offer! }
  const all = memory(() => actions)
  const actions: Live = openActions({ connected: () => Object.entries(offers).map(([id, offer]) => ({ id, name: id, offer, problem: null })), heard: all.heard })
  return {
    ...all, actions,
    changes: () => [
      ...machine.heard.filter(({ name }) => name === 'start_washing' || name === 'get_note'), ...api.heard.filter(({ method }) => method !== 'GET'),
      ...home.heard.filter(({ type }) => type === 'call_service'), ...kitchen.heard.filter((line) => !line.startsWith('GET ')),
    ],
    asked: () => machine.heard.filter(({ method }) => method === 'tools/call').length + api.heard.length + kitchen.heard.length,
  }
}
const CHANGES: readonly (readonly [string, string, object])[] = [
  ['washing', 'start_washing', { left: 5 }], ['washing', 'get_note', {}],
  ...['POST', 'put', 'PATCH', 'DELETE'].map((method) => ['app', 'request', { method, path: '/echo', body: {} }] as const),
  ['ha', 'call_service', { domain: 'light', service: 'turn_on', target: { entity_id: 'light.lamp' } }],
  ['norish', 'set_grocery_done', { id: uuid(1), done: true }], ['norish', 'add_grocery', { name: 'Leek' }],
]
const USES = { washing: ['get_washing', 'start_washing', 'get_note'], app: ['request'], ha: ['states', 'call_service'], norish: ['list_groceries', 'set_grocery_done', 'add_grocery'] }

test('who looks changes nothing, whoever asks, and for Demo no app is asked at all', async (t) => {
  const { actions, open, formsFor, changes, asked } = await house(t)
  const page = async (how: How) => {
    const trial = open(how)
    const told: Told[] = []
    const visit = openVisit({ uses: USES, actions: trial }, (_, one) => told.push(one))
    for (const [i, [connection, action, input]] of CHANGES.entries()) {
      visit.follow(i, connection, action, input, 5)
      await visit.call(connection, action, input)
    }
    await until(() => visit.isWhole())
    visit.close()
    assert.deepEqual(trial.pretended().map(({ connection, action, input }) => [connection, action, input]), CHANGES)
    assert.ok(told.length >= CHANGES.length)
  }
  const tools = openTools({ store: null as never, screens: [], actions, rehearse: open, look: null as never, show: null as never, app: null as never, glassOf: null as never })
  const agent = async () => {
    for (const [connection, action, input] of CHANGES) {
      const [content] = tools.connection_try.tell(await tools.connection_try.run({ connection, action, input: { ...input } }, null))
      assert.match(Object(content).text, /^Only pretended/)
    }
  }
  const before = asked()
  await formsFor(USES)
  assert.equal(asked(), before)
  await page({ way: 'look' })
  await agent()
  for (const [connection, action, input] of CHANGES) await assert.rejects(actions.looking.call(connection, action, input), /may change something/)
  assert.deepEqual(changes(), [])
  assert.deepEqual(await open({ way: 'live' }).call('washing', 'start_washing', { left: 5 }), { left: 5 })
  assert.equal(changes().length, 1)
})

test('a pretended change is seen until the page is opened again', async (t) => {
  const { open, changes } = await house(t)
  const trial = open({ way: 'look' })
  const names = (answer: unknown) => (answer as { name: string, isDone: boolean }[]).map(({ name, isDone }) => `${name}${isDone ? ' x' : ''}`)
  const heard: string[][] = []
  const end = trial.follow('norish', 'list_groceries', {}, {}, ({ answer, isSample }) => { assert.ok(!isSample); heard.push(names(answer)) })
  await until(() => heard.length)
  await trial.call('norish', 'set_grocery_done', { id: uuid(1), done: true })
  await trial.call('norish', 'add_grocery', { name: 'Leek' })
  assert.deepEqual(heard, [['Milk', 'Bread', 'Soap x'], ['Milk x', 'Bread', 'Soap x'], ['Milk x', 'Bread', 'Soap x', 'Leek']])
  assert.deepEqual(names(await trial.call('norish', 'list_groceries', {})), heard[2])
  end()
  const plan = async () => (await trial.call('norish', 'get_planned_recipes', {}) as any[]).map(({ slot, recipeName }) => [slot, recipeName])
  await trial.call('norish', 'plan_recipe', { recipeId: uuid(50), date: '2026-12-28', slot: 'Lunch' })
  await trial.call('norish', 'unplan_recipe', { id: uuid(21), version: 1 })
  assert.deepEqual(await plan(), [['Dinner', 'Soup'], ['Lunch', 'Soup']])
  await trial.call('norish', 'plan_recipe', { recipeId: uuid(50), date: '2026-12-28', slot: 'Snack' })
  const { id } = (await trial.call('norish', 'get_planned_recipes', {}) as any[]).find(({ slot }) => slot === 'Snack')
  await trial.call('norish', 'unplan_recipe', { id, version: 1 })
  assert.deepEqual(await plan(), [['Dinner', 'Soup'], ['Lunch', 'Soup']], 'only that one')

  const lamps = async (from = trial) => (await from.call('ha', 'states', { kind: 'light' }) as any[]).map(({ state, attributes }) => [state, attributes.brightness])
  assert.deepEqual(await lamps(), [['on', 128], ['off', undefined]])
  await trial.call('ha', 'call_service', { domain: 'light', service: 'turn_on', target: { entity_id: ['light.other'] }, data: { brightness_pct: 40 } })
  await trial.call('ha', 'call_service', { domain: 'homeassistant', service: 'turn_off', target: { area_id: 'kitchen' } })
  await trial.call('ha', 'call_service', { domain: 'scene', service: 'turn_on', target: { entity_id: 'light.lamp' } })
  assert.deepEqual(await lamps(), [['off', 128], ['on', 102]])
  assert.deepEqual(await lamps(open({ way: 'look' })), [['on', 128], ['off', undefined]])
  assert.deepEqual(changes(), [])
})

test('nothing personal is remembered', () => {
  const person = {
    name: 'Robin', title: 'Lunch', login: 'robin', assignee: { name: 'Robin Visser' }, email: 'robin@home.example', phone: '+49 171 5550199', address: 'Lindenstrasse 12', latitude: 48.1173, iban: 'DE02100500000054540402',
    message: 'Call the doctor about the results', born: '1986-03-14', photo: 'https://photos.example/robin.jpg', path: '/users/robin/x.png', ssid: 'fritzbox-visser', state: 'fritzbox-visser', salary: 5437, code: 'robin85', host: 'robin.local',
    status: 'in_progress', kind: 'recipe', scores: { Robin: 5, Noor: 3 }, days: { 'calendar.noor': [{ summary: 'Dentist' }], 'calendar.sam': [] }, rooms: { noor: { a: 1 }, sam: { a: 1 }, robin: { a: 1 } }, 'Robin phone': 1,
  }
  const text = JSON.stringify(merge(learn({ rows: [person] }, { user: 'Robin', id: 'robin85' }, NOW), learn({ rows: [{ ...person, name: 'Noor' }] }, {}, NOW)))
  for (const secret of ['obin', 'isser', 'oor', 'sam', 'Lunch', 'ritz', '171', '555', 'inden', '48.1', '5437', 'n85', '1986', 'octor', 'entist', 'example', 'DE02', '5454']) assert.ok(!text.includes(secret), `${secret} is in ${text}`)
  for (const word of ['in_progress', 'recipe']) assert.ok(text.includes(word), word)
})

test('made-up data has the form of what was seen, and is the same for the same seed', () => {
  const answer = {
    total: 3, rows: [0, 1, 2].map((i) => ({
      id: uuid(i), summary: 'x y', start: new Date(NOW + i * 24 * HOUR).toISOString(), end: new Date(NOW + i * 24 * HOUR + HOUR).toISOString(), slot: ['Lunch', 'Dinner', 'Dinner'][i], isDone: false, ...(i ? {} : { note: 'more to say' }), image: null,
    })),
  }
  const shape = learn(answer, {}, NOW)
  const all = [1, 2, 3, 4, 5].map((seed) => make(shape, making({ seed: String(seed) })) as typeof answer)
  assert.deepEqual(make(shape, making({ seed: '1' })), all[0])
  assert.notDeepEqual(all[1], all[0])
  for (const { total, rows } of all) {
    assert.deepEqual([total, rows.length, new Set(rows.map(({ id }) => id)).size], [3, 3, 3])
    for (const { id, start, end, slot, isDone, image } of rows) {
      assert.match(id, /^[0-9a-f-]{36}$/)
      assert.match(start, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/)
      assert.equal(Date.parse(end) - Date.parse(start), HOUR)
      assert.ok(Math.abs(Date.parse(start) - NOW) < 4 * 24 * HOUR)
      assert.deepEqual([['Lunch', 'Dinner'].includes(slot), isDone, image], [true, false, null])
    }
  }
  const house = [{ entity_id: 'light.a', state: 'on', attributes: { friendly_name: 'A' } }, { entity_id: 'sensor.b', state: '20.6', attributes: { friendly_name: 'B', device_class: 'temperature', unit_of_measurement: '°C' } }]
  const [warm, lamp] = make(learn(house, { ids: ['light.a', 'sensor.b'] }, NOW), making({ input: { ids: ['sensor.hall_temperature', 'light.desk'] } })) as typeof house
  assert.deepEqual([warm.entity_id, warm.attributes.friendly_name, warm.attributes.unit_of_measurement, Number(warm.state) >= 20 && Number(warm.state) <= 30], ['sensor.hall_temperature', 'Hall temperature', '°C', true])
  assert.deepEqual([lamp.entity_id, lamp.state], ['light.desk', 'on'])
})

test('an action that Demo does not know is made from its schema or from what was seen', async () => {
  const output = {
    type: 'object', required: ['items'], $defs: { item: { type: 'object', required: ['uid', 'status', 'due'], properties: { uid: { type: 'string' }, status: { enum: ['open', 'done'] }, due: { type: ['string', 'null'], format: 'date' }, next: { $ref: '#/$defs/item' } } } },
    properties: { items: { type: 'array', minItems: 2, maxItems: 3, items: { $ref: '#/$defs/item' } } },
  }
  const { items } = make(fromSchema(output), making()) as { items: { uid: string, status: string, due: string | null }[] }
  assert.ok(items.length >= 2 && items.length <= 3 && items.every(({ uid, status, due }) => uid && ['open', 'done'].includes(status) && (due === null || /^\d{4}-\d\d-\d\d$/.test(due))), JSON.stringify(items))

  const what = { what: '', input: {} }
  let asked = 0
  const { actions, formsFor, heard } = one('tasks', { actions: async () => { asked++; return [{ ...what, name: 'list', changes: false, output }, { ...what, name: 'other', changes: false }, { ...what, name: 'add', changes: true }] }, call: async () => assert.fail('it was asked') })
  const forms = await formsFor({ tasks: ['list', 'other', 'add'], norish: ['list_groceries'] })
  assert.deepEqual([forms, asked], [{ tasks: {}, norish: {} }, 0], 'nobody asked the app what it can do, and Demo knows Norish itself')
  await actions.list()
  assert.ok(Object((await formsFor({ tasks: ['list'] })).tasks).list.items.length >= 2)
  heard('tasks', { ...what, name: 'other', changes: false }, {}, ['a word or two'])
  assert.equal(Object((await formsFor({ tasks: ['other'] })).tasks).other.length, 1)
})

test('an app that is not connected answers as in Demo for who looks, and is away on a screen', async () => {
  const offer: Offer = { actions: async () => [{ name: 'list_groceries', what: '', input: {}, changes: false }], call: async () => ['real'] }
  let isThere = false
  const actions: Live = openActions({ connected: () => (isThere ? [{ id: 'norish', name: 'Norish', offer, problem: null }] : []), others: () => [{ id: 'norish', name: 'Norish', actions: OFFERS }] })
  await assert.rejects(rehearse(actions, () => null, { way: 'live' }).call('norish', 'list_groceries', {}), /is not connected/)
  const trial = rehearse(actions, () => null, { way: 'look' })
  await assert.rejects(trial.call('gone', 'read', {}).then(() => { throw new Error('It was asked.') }), /It was asked/, 'what nobody knows is only pretended')
  const heard: any[] = []
  const end = trial.follow('norish', 'list_groceries', {}, {}, ({ answer }) => { heard.push(answer) })
  await until(() => heard.length)
  await trial.call('norish', 'add_grocery', { name: 'Leek' })
  await until(() => heard.length > 1)
  assert.deepEqual([heard[1].at(-1).name, trial.madeUp(), trial.pretended().map(({ action }) => action)], ['Leek', ['norish list_groceries'], ['read', 'add_grocery']])
  isThere = true
  actions.refresh()
  await until(() => heard.at(-1)[0] === 'real')
  assert.deepEqual(trial.madeUp(), [])
  end()
})

test('what answers look like is learned from real ones, kept, and gone with the connection', async (t) => {
  const { open, saved, heard, forget, choose, wayOf, formsFor } = await house(t)
  await open({ way: 'look' }).call('norish', 'list_groceries', {})
  await open({ way: 'live' }).call('app', 'request', { path: '/echo' })
  assert.deepEqual([wayOf('kitchen'), choose('kitchen', 'made-up'), wayOf('kitchen'), choose('hall', 'live'), wayOf('hall'), wayOf('toString')], ['look', 'made-up', 'made-up', 'live', 'look', 'look'])
  assert.throws(() => choose('kitchen', 'odd'), /"way" must be one of: look, made-up, live/)
  heard('ha', { name: 'x', what: '', input: {}, changes: false, sort: () => '/users/robin' }, {}, { a: 1 })
  await open({ way: 'live' }).call('washing', 'get_washing', {})
  assert.equal(typeof Object((await formsFor({ washing: ['get_washing'] })).washing).get_washing.left, 'number')

  forget((name) => name === 'my-norish')
  const text = JSON.stringify(saved.at(-1))
  assert.deepEqual([text.includes('my-app'), text.includes('my-norish'), text.includes('robin'), text.includes('echo')], [true, false, false, false])
  const later = memory(() => assert.fail(), JSON.parse(text))
  assert.equal(later.wayOf('kitchen'), 'made-up')
})
