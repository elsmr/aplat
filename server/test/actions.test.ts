import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { MayChange, openActions } from '../src/actions/actions.ts'
import type { Live, News, Offer } from '../src/actions/actions.ts'
import { catalog, search, withIds } from '../src/actions/catalog.ts'
import { openVisit, readSamples, sampleFor } from '../src/actions/visit.ts'
import type { Samples, Told } from '../src/actions/visit.ts'
import { addressIn, openApi } from '../src/connections/app/api.ts'
import { openMcp } from '../src/connections/app/mcp.ts'
import { USUAL_SEND, doorOf } from '../src/connections/app/web.ts'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import { norish } from '../src/connections/norish/source.ts'
import { rehearse } from '../src/rehearse/rehearse.ts'
import { Old } from '../src/things/kinds.ts'
import { hurry } from './clock.ts'
import { TOKEN, pretendHome } from './pretend-home.ts'
import { MCP_KEY, pretendApi, pretendMcp } from './pretend-mcp.ts'
import { KEY, pretendNorish, uuid } from './pretend-norish.ts'

hurry()

const until = async (isTrue: () => unknown, most = 8000) => {
  const end = performance.now() + most
  while (!isTrue()) {
    assert.ok(performance.now() < end, `waited too long for ${isTrue}`)
    await wait(20)
  }
}
const door = (url: string, key = MCP_KEY, send = USUAL_SEND) => doorOf({ url, key, send })
const only = (id: string, offer: Offer | null) => openActions({ connected: () => [{ id, name: id, offer, problem: null }] })
const live = (actions: Live, samples: Samples) => rehearse(actions, () => null, { way: 'live', samples })
const washing = async (t: TestContext, ...how: Parameters<typeof pretendMcp>) => {
  const server = await pretendMcp(...how)
  t.after(server.stop)
  return { server, actions: only('washing', openMcp(door(server.url))) }
}

test('an MCP server of the old and of the new kind is used, with JSON or as a stream', async (t) => {
  for (const [style, asStream] of [['greets', true], ['greets', false], ['alone', true], ['alone', false]] as const) {
    const { server, actions } = await washing(t, style, { asStream })
    assert.equal(await openMcp(door(server.url)).name(), 'Washing machine')
    const [{ actions: all, problem }] = await actions.list()
    assert.deepEqual([problem, all.map(({ name, changes }) => [name, changes])], [null, [['get_washing', false], ['start_washing', true], ['get_note', true], ['leak', false], ['get_photo', false], ['list_photos', false], ['fail', false], ['get_picture', false]]])
    assert.deepEqual(all[0], { name: 'get_washing', what: 'How long the washing still takes', input: { type: 'object' }, changes: false })
    assert.deepEqual([await actions.call('washing', 'get_washing', {}), await actions.call('washing', 'start_washing', { left: 5 }), await actions.call('washing', 'get_washing', {})], [{ left: 40 }, { left: 5 }, { left: 5 }])
    assert.equal(await actions.call('washing', 'get_photo', {}), 'data:image/png;base64,AAEC')
    await assert.rejects(actions.call('washing', 'fail', {}), { message: 'No water.' })
    await assert.rejects(actions.call('washing', 'nope', {}), /has no action "nope"/)
    assert.equal(await actions.call('washing', 'leak', {}), 'the key is (key)')
  }
})

test('a server that forgot our session gets a new greeting, and a wrong key is said in words', async (t) => {
  const { server, actions } = await washing(t)
  assert.deepEqual(await actions.call('washing', 'get_washing', {}), { left: 40 })
  server.forget()
  await actions.call('washing', 'start_washing', {})
  assert.deepEqual([server.machine.starts, server.heard.filter(({ method }) => method === 'initialize').length], [1, 2])
  await assert.rejects(openMcp(door(server.url, 'wrong')).actions(), /does not accept the key/)
  await assert.rejects(openMcp(door(server.url, '')).actions(), /wants you to sign in/)
  await assert.rejects(openMcp(door('http://127.0.0.1:1/mcp')).actions(), /no connection/)
})

test('pages share one answer, hear only what is new, and a change is seen at once', async (t) => {
  const { server, actions } = await washing(t)
  const heard: News[][] = [[], []]
  const [first, second] = heard.map((all) => actions.follow('washing', 'get_washing', { a: 1, b: 2 }, { every: 5 }, (news) => all.push(news)))
  await until(() => heard.every(({ length }) => length))
  await Promise.all([actions.call('washing', 'get_washing', { b: 2, a: 1 }), actions.call('washing', 'get_washing', { a: 1, b: 2 })])
  assert.equal(server.calls('get_washing'), 1)
  assert.deepEqual([heard[0][0].answer, heard[0][0].problem, heard[0][0].isAsked], [{ left: 40 }, null, true])
  first()
  await actions.call('washing', 'start_washing', { left: 7 })
  await until(() => heard[1].length === 2, 2000)
  assert.deepEqual([heard[1][1].answer, heard[0].length], [{ left: 7 }, 1])
  await server.stop()
  await until(() => heard[1].length === 3)
  assert.deepEqual([heard[1][2].answer, /no connection/.test(heard[1][2].problem!), heard[1][2].at! >= heard[1][1].at!], [{ left: 7 }, true, true])
  second()
})

test('many at once wait for each other, and who may only look hears changes too', async () => {
  let [busy, most, value] = [0, 0, 1]
  const watching = new Set<() => void>()
  const what = (name: string, changes: boolean) => ({ name, what: '', input: {}, changes })
  const actions = only('app', {
    actions: async () => [what('look', false), what('change', true), what('live', false)],
    call: async (action, input) => {
      most = Math.max(most, ++busy)
      await wait(action === 'live' ? 0 : 10)
      busy--
      return action === 'live' ? value : input
    },
    watch: (action, changed) => {
      if (action !== 'live') return null
      watching.add(changed)
      return () => { watching.delete(changed) }
    },
  })
  assert.deepEqual(await Promise.all(Array.from({ length: 40 }, (_, i) => actions.call('app', 'look', i))), Array.from({ length: 40 }, (_, i) => i))
  assert.equal(most, 6)
  most = 0
  await Promise.all(Array.from({ length: 5 }, (_, i) => actions.call('app', 'change', i)))
  assert.equal(most, 1)
  assert.equal((await Promise.allSettled(Array.from({ length: 201 }, (_, i) => actions.call('app', 'change', i)))).filter(({ status }) => status === 'rejected').length, 1)
  const heard: unknown[] = []
  const end = actions.looking.follow('app', 'live', {}, {}, ({ answer }) => heard.push(answer))
  await until(() => heard.length === 1)
  value = 2
  for (const tell of watching) tell()
  await until(() => heard.length === 2, 1000)
  end()
  assert.deepEqual([heard, watching.size], [[1, 2], 0])
})

test('what changes something is not followed, and not done by who may only look', async (t) => {
  const { server, actions } = await washing(t)
  const heard: News[] = []
  t.after(actions.follow('washing', 'start_washing', {}, {}, (news) => heard.push(news)))
  await until(() => heard.length)
  assert.match(heard[0].problem!, /changes something, so a page cannot follow it/)
  for (const action of ['start_washing', 'get_note']) await assert.rejects(actions.looking.call('washing', action, {}), MayChange)
  assert.deepEqual([server.machine.starts, server.machine.note], [0, null])
  assert.equal(await actions.call('washing', 'get_note', {}), 'a note')
})

test('a page uses only what it lists, and gets examples while the app is not there', async (t) => {
  const { server, actions } = await washing(t)
  const told: [number, Told][] = []
  const page = openVisit({ uses: { washing: ['get_washing', 'start_washing', 'get_note'], norish: ['list_groceries'] }, actions: live(actions, { washing: { get_washing: { left: 1 } } }) }, (...what) => told.push(what))
  t.after(page.close)
  page.follow(1, 'washing', 'get_washing', {}, 5)
  for (const [i, wrong] of [['washing', 'get_photo'], ['toString', 'x'], ['ha', 'states'], ['washing', null]].entries()) {
    page.follow(i + 2, wrong[0], wrong[1], {}, 5)
    await assert.rejects(page.call(wrong[0], wrong[1], {}), /may not use/)
  }
  page.follow(9, 'norish', 'list_groceries', {}, 5)
  assert.equal(page.isWhole(), false)
  await until(page.isWhole)
  const of = (number: number) => told.find(([one]) => one === number)![1]
  assert.deepEqual([of(1).answer, of(1).isSample], [{ left: 40 }, false])
  for (const number of [2, 3, 4, 5]) assert.match(of(number).problem!, /may not use .* in "uses" in dashboard.json/)
  assert.deepEqual(of(9), { answer: null, problem: '"norish" is not connected.', at: null, isSample: false })
  assert.equal(server.calls('get_photo'), 0)
})

test('an app that is connected later takes the place of the examples', async (t) => {
  const { server } = await washing(t)
  let offer: Offer | null = null
  const actions = openActions({ connected: () => (offer ? [{ id: 'washing', name: 'Washing', offer, problem: null }] : []), others: () => [{ id: 'washing', name: 'Washing', actions: [] }] })
  assert.deepEqual(await actions.list(), [{ id: 'washing', name: 'Washing', isConnected: false, actions: [], problem: null }])
  const told: Told[] = []
  const page = openVisit({ uses: { washing: ['get_washing'] }, actions: live(actions, { washing: { get_washing: { left: 1 } } }) }, (_, one) => told.push(one))
  t.after(page.close)
  page.follow(1, 'washing', 'get_washing', {}, 300)
  await until(() => told.length)
  assert.deepEqual([told[0].isSample, told[0].answer, await page.call('washing', 'get_washing', {})], [true, { left: 1 }, { left: 1 }])
  offer = openMcp(door(server.url))
  actions.refresh()
  await until(() => told.length === 2)
  assert.deepEqual([told[1].isSample, told[1].answer], [false, { left: 40 }])
})

test('an example can be for one input', () => {
  const samples = readSamples('{ "at": "x", "immich": { "request /api/memories": [1], "request": "rest" } }')
  assert.equal(sampleFor({ ha: { 'states a': 1, 'states abc': 2 } }, 'ha', 'states', { ids: ['abc'] }), 2)
  assert.deepEqual([sampleFor(samples, 'immich', 'request', { path: '/api/memories' }), sampleFor(samples, 'immich', 'request', { path: '/x' }), sampleFor(samples, 'immich', 'other', {}), sampleFor(samples, 'constructor', 'name', {})], [[1], 'rest', undefined, undefined])
  for (const wrong of ['', '[]', 'null', '{']) assert.throws(() => readSamples(wrong), /sample.json must be/)
})

test('a path never leaves the app that is connected', () => {
  const app = { url: 'http://photos.local:2283/api/' }
  assert.equal(addressIn(app, '/a/../b?x=1#y', { q: 'a b', n: 5, list: [1, 2], none: null }).href, 'http://photos.local:2283/api/b?x=1&q=a+b&n=5&list=1&list=2')
  assert.equal(addressIn({ url: 'http://photos.local' }, '//elsewhere.example/x').host, 'photos.local')
  for (const wrong of ['/../admin', '/%2e%2e/admin', '/..\\admin', '/x/../../apix', 'http://elsewhere.example/', '@elsewhere.example', '.elsewhere.example', ':80/', '', null, 5]) assert.throws(() => addressIn(app, wrong), /"path"/, String(wrong))
})

test('a plain API answers with JSON, words or a picture, and only GET changes nothing', async (t) => {
  const server = await pretendApi()
  t.after(server.stop)
  const actions = only('app', openApi(door(server.url, 'a-long-key', 'X-Api-Key: {key}'), null))
  const request = (input: object) => actions.call('app', 'request', input)
  assert.deepEqual(await request({ path: '/echo', query: { day: 1 } }), { method: 'GET', query: { day: '1' }, body: null, key: '(key)' })
  assert.equal(server.heard[0].key, 'a-long-key')
  assert.equal(Object(await request({ method: 'post', path: '/echo', body: { a: 1 } })).body.a, 1)
  assert.deepEqual([await request({ path: '/words' }), await request({ path: '/photo' })], ['only words', `data:image/png;base64,${Buffer.from('png').toString('base64')}`])
  await assert.rejects(request({ path: '/nope' }), { message: 'The app answered 404: Nothing at /base/nope' })
  await assert.rejects(request({ path: '/away' }), /another address/)
  await assert.rejects(request({ path: '/echo', method: 'TRACE' }), /"method" must be/)
  const count = server.heard.length
  await assert.rejects(actions.looking.call('app', 'request', { method: 'DELETE', path: '/echo' }), MayChange)
  assert.equal(server.heard.length, count)
  await openApi(door(server.url, 'k y'.replace(' ', '&'), '?appid={key}'), null).call('request', { path: '/words', query: { appid: 'mine' } })
  assert.equal(server.heard.at(-1)!.key, 'k&y')
  for (const send of ['Authorization', 'X: y', 'A: {key}\r\nB: c', 'A B: {key}']) assert.throws(() => doorOf({ url: server.url, key: 'x', send }), /"send" says/)
  assert.throws(() => doorOf({ url: server.url, key: 'a\nb' }), /cannot be in a key/)
})

test('Home Assistant: states change at once, services, calendars and history', async (t) => {
  const house = await pretendHome()
  t.after(house.stop)
  const connection = homeAssistant.open(null, { url: house.url, token: TOKEN }, [], () => {}, () => {})
  t.after(connection.close)
  const actions = only('ha', connection.offer!)
  assert.equal(house.sockets(), 0)
  house.set('light.lamp', 'on', { entity_picture: '/api/x?token=secret', access_token: 'secret' })
  const lamp = { entity_id: 'light.lamp', state: 'on', attributes: { friendly_name: 'Lamp', brightness: 128, supported_color_modes: ['brightness'] }, last_changed: '2026-06-21T00:00:00.500Z', area: 'Kitchen' }
  assert.deepEqual(await actions.call('ha', 'states', { ids: ['light.lamp', 'light.gone'] }), [lamp])
  const idsOf = async (input: object) => (await actions.call('ha', 'states', input) as { entity_id: string }[]).map(({ entity_id }) => entity_id)
  assert.deepEqual([await idsOf({ kind: 'light' }), await idsOf({ area: 'kitchen' }), (await idsOf({})).length], [['light.lamp', 'light.other'], ['light.lamp', 'lock.front'], 6])
  const heard: News[] = []
  t.after(actions.follow('ha', 'states', { ids: ['light.lamp'] }, {}, (news) => heard.push(news)))
  await until(() => heard.length === 1)
  const start = performance.now()
  house.set('light.other', 'on')
  house.set('light.lamp', 'off')
  await until(() => heard.length === 2)
  assert.ok(performance.now() - start < 1000)
  assert.equal(Object(heard[1].answer)[0].state, 'off')

  const [{ actions: all }] = await actions.list()
  assert.match(all.find(({ name }) => name === 'call_service')!.what, /light \(turn_on, turn_off\), lock \(unlock\), scene \(turn_on\), todo \(update_item\)\.$/)
  assert.match(all.find(({ name }) => name === 'ask_service')!.what, /calendar \(get_events\), todo \(get_items\)\.$/)
  await actions.call('ha', 'call_service', { domain: 'light', service: 'turn_on', target: { entity_id: 'light.lamp' }, data: { brightness_pct: 40 } })
  const { id, ...order } = house.heard.at(-1)!
  assert.deepEqual(order, { type: 'call_service', domain: 'light', service: 'turn_on', target: { entity_id: 'light.lamp' }, service_data: { brightness_pct: 40 } })
  await assert.rejects(actions.call('ha', 'ask_service', { domain: 'light', service: 'turn_on' }), /may change something/)
  await assert.rejects(actions.call('ha', 'call_service', { domain: 'light', service: 'explode' }), /no service "light.explode"/)

  const holiday = { start: '2026-12-26', end: '2026-12-27', summary: 'Holiday' }
  assert.deepEqual(await actions.call('ha', 'calendar', { start: '2026-12-26' }), { 'calendar.family': [holiday] })
  assert.equal(Object(house.heard.at(-1)!.service_data).start_date_time, new Date(2026, 11, 26).toISOString())
  await assert.rejects(actions.call('ha', 'calendar', { start: 'soon' }), /not a day/)
  assert.deepEqual(await actions.call('ha', 'history', { ids: ['light.lamp'] }), { 'light.lamp': [{ state: 'off', last_changed: '2026-06-21T00:00:00.000Z' }, { state: 'on', last_changed: '2026-06-21T00:01:00.000Z' }] })
  assert.equal(house.sockets(), 1)

  const wrong = homeAssistant.open(null, { url: house.url, token: 'wrong' }, [], () => {}, () => {})
  await assert.rejects(only('ha', wrong.offer!).call('ha', 'states', {}), /refuses the token/)
  wrong.close()
})

test('who follows gets the last answer with its age when there is no new one, also who came later', async () => {
  const at = new Date('2026-12-26T09:00:00Z')
  const offer: Offer = { actions: async () => [{ name: 'look', what: '', input: {}, changes: false }], call: async () => { throw new Old(new Error('Too many requests.'), 'last', at) } }
  const actions = only('kitchen', offer)
  const heard: unknown[] = []
  const end = actions.follow('kitchen', 'look', {}, {}, (news) => heard.push(news))
  await until(() => heard.length)
  end()
  assert.deepEqual(heard, [{ answer: 'last', problem: 'Too many requests.', at: at.toISOString(), isSample: false, isAsked: true }])
  await assert.rejects(actions.call('kitchen', 'look', {}), /Too many requests/)
})

test('Norish: plans, recipes, pictures and groceries', async (t) => {
  const kitchen = await pretendNorish()
  t.after(kitchen.stop)
  const connection = norish.open(null, { url: kitchen.url, key: KEY }, [], () => {}, () => {})
  t.after(connection.close)
  const actions = only('norish', connection.offer!)
  const call = async (action: string, input = {}) => Object(await actions.call('norish', action, input))
  assert.equal((await call('get_planned_recipes', { from: '2026-12-26' }))[0].recipeName, 'Soup')
  assert.equal(kitchen.heard.at(-1), 'GET /planned-recipes?start=2026-12-26&end=2027-01-01&include=notes')
  assert.deepEqual([(await call('get_recipe', { id: uuid(50) })).name, (await call('search_recipes', { search: 'soup' })).total], ['Soup', 1])
  assert.match(await actions.call('norish', 'get_picture', { path: `/recipes/${uuid(50)}/soup.png` }) as string, /^data:image\/png;base64,/)
  await assert.rejects(call('get_picture', { path: '/api/v1/groceries' }), /not a picture/)
  await assert.rejects(call('get_picture', { path: '@elsewhere.example/x' }), /"path" must be/)
  assert.deepEqual((await call('get_recipe', { id: uuid(50) })).recipeIngredients.map(({ ingredientName, unit }: Record<string, unknown>) => [ingredientName, unit]), [['leek', null], ['water', 'l']])
  kitchen.touch(1)
  await call('set_grocery_done', { id: uuid(1), done: true })
  await call('add_grocery', { name: 'Leek' })
  assert.deepEqual((await call('list_groceries')).map(({ name, isDone }: { name: string, isDone: boolean }) => [name, isDone]), [['Milk', true], ['Bread', false], ['Soap', true], ['Leek', false]])
})

test('Norish: a recipe is planned on a day and taken off again, and the meals on a page know it at once', async (t) => {
  const kitchen = await pretendNorish()
  t.after(kitchen.stop)
  let meals: readonly string[] = []
  const connection = norish.open(null, { url: kitchen.url, key: KEY }, ['meals'], ({ things }) => { if (things.meals?.kind === 'meals') meals = things.meals.meals.map(({ title }) => title) }, () => {})
  t.after(connection.close)
  const actions = only('norish', connection.offer!)
  const planned = async () => await actions.call('norish', 'get_planned_recipes', { from: '2026-12-26' }) as { id: string, date: string, slot: string, version: number }[]
  await until(() => meals.length === 2)
  const { id } = Object(await actions.call('norish', 'plan_recipe', { recipeId: uuid(50), date: '2026-12-28' }))
  const [one] = (await planned()).filter((row) => row.id === id)
  assert.deepEqual([one.date, one.slot], ['2026-12-28', 'Dinner'])
  await until(() => meals.length === 3)
  await assert.rejects(actions.call('norish', 'unplan_recipe', { id, version: 9 }), /Someone else changed/)
  await actions.call('norish', 'unplan_recipe', { id, version: one.version })
  await until(() => meals.length === 2)
  const count = kitchen.heard.length
  for (const wrong of [{}, { recipeId: uuid(50), date: 'monday' }, { recipeId: uuid(50), date: '2026-12-28', slot: 'Brunch' }]) await assert.rejects(actions.call('norish', 'plan_recipe', wrong), /Give a "recipeId"/)
  await assert.rejects(actions.call('norish', 'unplan_recipe', { id }), /Give the "id" and "version"/)
  assert.equal(kitchen.heard.length, count)
})

test('Norish: a day has more than a dinner, also the same recipe twice, and one goes without the others', async (t) => {
  const kitchen = await pretendNorish()
  t.after(kitchen.stop)
  let moments: readonly (string | null)[] = []
  const date = new Date(Date.now() + 3 * 24 * 3_600_000).toLocaleDateString('sv')
  const connection = norish.open(null, { url: kitchen.url, key: KEY }, ['meals'], ({ things }) => { if (things.meals?.kind === 'meals') moments = things.meals.meals.filter(({ day }) => day === date).map(({ moment }) => moment) }, () => {})
  t.after(connection.close)
  const actions = only('norish', connection.offer!)
  for (const slot of ['Snack', 'Dinner', 'Lunch', 'Breakfast']) await actions.call('norish', 'plan_recipe', { recipeId: uuid(50), date, slot })
  await until(() => moments.join() === 'breakfast,lunch,dinner,snack')
  const planned = await actions.call('norish', 'get_planned_recipes', { from: date, to: date }) as { id: string, date: string, slot: string, version: number }[]
  const { id, version } = planned.find((one) => one.date === date && one.slot === 'Lunch')!
  await actions.call('norish', 'unplan_recipe', { id, version })
  await until(() => moments.join() === 'breakfast,dinner,snack')
})

test('the catalog is whole, can be searched, and gives connections their ids', () => {
  assert.ok(catalog.length >= 12)
  assert.equal(new Set(catalog.map(({ id }) => id)).size, catalog.length)
  for (const { id, name, what, address, key, docs, sure, why } of catalog) {
    assert.ok(/^[a-z0-9-]{1,32}$/.test(id) && name && what && docs.startsWith('https://') && ['high', 'medium', 'low'].includes(sure) && why, id)
    assert.ok(address.startsWith('{address}') || URL.canParse(address), id)
    if (key) doorOf({ url: 'http://x', key: 'x', send: key.send })
  }
  assert.deepEqual([search('todo tasks').map(({ id }) => id), search('nothing like it'), search('')[0].isPopular], [['todoist'], [], true])
  const one = (name: string, kind: string, settings: unknown = null) => ({ name, source: { kind }, settings })
  assert.deepEqual(withIds([one('house', 'home-assistant'), one('hut', 'home-assistant'), one('mine', 'mcp', { app: null, label: 'Mine!' }), one('tasks', 'mcp', { app: 'todoist', label: 'Todoist' })]).map(({ id, title }) => [id, title]),
    [['ha', 'Home Assistant'], ['hut', 'hut'], ['mine', 'Mine!'], ['todoist', 'Todoist']])
})
