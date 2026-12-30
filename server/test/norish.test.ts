import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import timers, { setTimeout as wait } from 'node:timers/promises'
import './temp.ts'
import { norish } from '../src/connections/norish/source.ts'
import { itemsOf, mealsOf, recipeOf } from '../src/connections/norish/translate.ts'
import { Old } from '../src/things/connection.ts'
import type { News } from '../src/things/connection.ts'
import { said } from './fits.ts'
import { readAllowed } from '../src/things/allowed.ts'
import type { View } from '../src/things/allowed.ts'
import { openThings } from '../src/things/things.ts'
import { KEY, pretendNorish, uuid } from './pretend-norish.ts'

const until = async (what: string, isTrue: () => unknown) => {
  const end = performance.now() + 5000
  while (!isTrue()) {
    assert.ok(performance.now() < end, `waited too long: ${what}`)
    await wait(5)
  }
}

/** Everything between a page and Norish, without Electron. */
const kitchen = async (t: TestContext, key = KEY) => {
  const server = await pretendNorish()
  t.after(server.stop)
  const access = `${mkdtempSync(`${tmpdir()}/norish-`)}/norish.json`
  writeFileSync(access, JSON.stringify({ url: `${server.url}/`, key }))
  const connections = new Map([['kitchen', { source: norish, settings: null, access }]])
  const allowed = readAllowed({
    shopping: { from: 'kitchen', id: 'groceries', can: ['tick'] }, dinners: { from: 'kitchen', id: 'meals', can: ['recipe'] }, looking: { from: 'kitchen', id: 'meals' },
  }, connections)
  const said: string[] = []
  const things = openThings({ connections, allowed, mayChange: true }, (_, text) => said.push(text))
  const items = () => Object(things.now().things.shopping).items?.map(({ text, group, done }: Record<string, unknown>) => [text, group, done])
  return { server, things, items, said, tick: (n: number, done = true) => things.act('shopping', 'tick', { item: uuid(n), done }) }
}
/** As if so much time went by, for how old an answer is. */
const later = (t: TestContext, ms: number) => {
  const now = Date.now
  t.mock.method(Date, 'now', () => now() + ms)
}
const SOUP = `/recipes/${uuid(50)}/soup.png`

test('groceries go by shop, meals by day, and a recipe can be asked', async (t) => {
  const { server, things, items } = await kitchen(t)
  await until('all is there', () => Object.keys(things.now().things).length === 3)
  assert.deepEqual(items(), [['Soap', 'Chemist', true], ['2 l Milk', 'Market', false], ['Bread', null, false]])
  assert.deepEqual(Object(things.now().things.dinners).meals.map(({ day, ...meal }: { day: string }) => meal), [
    { moment: 'lunch', title: 'Leftovers', people: null, recipe: null, picture: null },
    { moment: 'dinner', title: 'Soup', people: 4, recipe: uuid(50), picture: SOUP },
  ])
  const page = things.visit()
  assert.deepEqual(await page.ask('dinners', 'recipe', uuid(50)), { answer: { title: 'Soup', ingredients: ['0.33 leek', '1–1.5 l water'], steps: ['Cut, see stock', 'Cook'], minutes: 30, picture: SOUP } })
  const count = server.heard.length
  const refused = await Promise.all([['looking', 'recipe', uuid(50)], ['dinners', 'recipe', uuid(51)], ['dinners', 'recipe', '../groceries'], ['dinners', 'recipe', {}], ['shopping', 'tick', uuid(1)], ['dinners', 'constructor', 1]].map((wish) => page.ask(wish[0], wish[1], wish[2])))
  assert.deepEqual(refused.map((one) => Object(one).problem), ['This page may not do that.', 'This recipe is not planned.', 'This recipe is not planned.', '"recipe" does not know this value.', 'This page may not do that.', 'This page may not do that.'])
  assert.equal(await things.act('dinners', 'recipe', uuid(50)), 'This page may not do that.')
  for (const value of [true, { item: uuid(1) }, { item: 1, done: true }, { item: 'x'.repeat(101), done: true }]) assert.equal(await things.act('shopping', 'tick', value), '"tick" does not know this value.')
  assert.equal(server.heard.length, count)
})

test('a page loads only pictures that something it got has named, and only real ones', async (t) => {
  const { server, things } = await kitchen(t)
  await until('all is there', () => Object.keys(things.now().things).length === 3)
  const [page, other] = [things.visit(), things.visit()]
  const problem = async (...wish: [unknown, unknown]) => Object(await page.picture(...wish)).problem
  const unknown = 'This page does not have this picture.'
  assert.equal(await problem('dinners', SOUP), unknown)
  await page.ask('dinners', 'recipe', uuid(50))
  assert.match(Object(await page.picture('dinners', SOUP)).answer, /^data:image\/png;base64,iVBOR/)
  assert.equal(Object(await other.picture('dinners', SOUP)).problem, unknown)
  other.listen(() => {})
  assert.match(Object(await other.picture('looking', SOUP)).answer, /^data:image\/png/)
  for (const wish of [['dinners', '/api/v1/groceries'], ['shopping', SOUP], ['dinners', [SOUP]], [{}, SOUP], ['nothing', SOUP]] as [unknown, unknown][]) assert.equal(await problem(...wish), unknown)
  server.data.pictures[SOUP] = { type: 'image/svg+xml', bytes: Buffer.from('<svg/>') }
  assert.match(await problem('dinners', SOUP), /not a picture/)
  server.data.pictures[SOUP] = { type: 'image/png', bytes: Buffer.alloc(5_000_001) }
  assert.match(await problem('dinners', SOUP), /too much/)
})

test('a tick uses the newest version, and tries once more when that is stale', async (t) => {
  const { server, items, tick } = await kitchen(t)
  await until('groceries', items)
  const patches = () => server.heard.filter((one) => one.startsWith('PATCH')).length
  assert.deepEqual([await tick(1), await tick(1, false), await tick(1), patches()], [null, null, null, 3])
  await until('the page sees it', () => items()[1][2])
  server.touch(2)
  assert.deepEqual([await tick(2), patches()], [null, 5])
  assert.ok(server.data.groceries[1].isDone)
  server.mood.before = () => server.touch(3)
  assert.deepEqual([await tick(3, false), patches()], ['Someone else changed this at the same moment.', 7])
  server.mood.before = () => {}
  server.data.groceries = server.data.groceries.filter(({ id }) => id !== uuid(2))
  assert.equal(await tick(2), 'Norish does not have this any more.')
  assert.equal(await tick(77), 'This is not on the list any more.')
})

test('a slow answer from before a tick does not undo it', async (t) => {
  const { server, things, items, tick } = await kitchen(t)
  await until('groceries', items)
  later(t, 60_000)
  const count = server.heard.length
  Object.defineProperty(server.mood, 'slow', { get: () => (server.heard.at(-1)!.startsWith('GET') ? { '/groceries': 400 } : {}) })
  things.visit().listen(() => {})
  await until('it asks again when a page listens', () => server.heard.slice(count).includes('GET /groceries'))
  assert.equal(await tick(1), null)
  await wait(600)
  assert.deepEqual(items()[1], ['2 l Milk', 'Market', true])
})

test('no answer is a reason, and the old list stays with its age', async (t) => {
  const { server, things, items, said, tick } = await kitchen(t)
  await until('groceries', items)
  const timeout = AbortSignal.timeout
  t.mock.method(AbortSignal, 'timeout', () => timeout.call(AbortSignal, 50))
  server.mood.slow = { '/': 300 }
  assert.equal(await tick(1), 'Norish does not answer.')
  later(t, 60_000)
  const views: View[] = []
  things.visit().listen((view) => views.push(view))
  await until('all is old', () => views.at(-1)!.things.shopping.oldSince && views.at(-1)!.things.dinners.oldSince)
  assert.equal(items().length, 3)
  assert.ok(said.includes('The groceries are offline: Norish does not answer.'))
})

test('a wrong key, too many requests and an answer from elsewhere are explained, never with the key', async (t) => {
  const { things, said } = await kitchen(t, 'wrong-key')
  await until('both fail', () => said.length === 2)
  assert.deepEqual(said.toSorted(), ['The groceries are offline: Norish does not accept the key.', 'The meals are offline: Norish does not accept the key.'])
  assert.deepEqual([things.now().things, await things.act('shopping', 'tick', { item: uuid(1), done: true })], [{}, '"shopping" is offline.'])
  for (const [status, reason] of [[429, 'Norish wants fewer requests.'], [302, 'Norish answered 302.']] as const) {
    const { server, items, tick } = await kitchen(t)
    await until('groceries', items)
    server.mood.status = status
    assert.equal(await tick(1), reason)
    assert.ok(!server.heard.includes('GET /elsewhere'))
  }
  for (const secret of [null, {}, { url: 'ftp://x', key: 'k' }, { url: 'http://x', key: 'secret\n' }]) {
    assert.throws(() => norish.open(null, secret, [], () => {}, () => {}), (error: Error) => /address and key/.test(error.message) && !error.message.includes('secret'))
  }
})

/** Norish with a clock that only goes when it `pass`es. `answer` gets the path, and can be a status or fail. */
const clocked = (t: TestContext, answer: (path: string) => unknown = () => [], folder?: string) => {
  let now = 1
  let waiting: readonly { until: number, end: () => void }[] = []
  const timer = t.mock.method(timers, 'setTimeout', (ms: number, _: unknown, { signal }: { signal: AbortSignal }) => new Promise<void>((end, fail) => {
    if (signal.aborted) return fail()
    waiting = [...waiting, { until: now + ms, end }]
    signal.addEventListener('abort', () => fail())
  }))
  syncBuiltinESMExports()
  t.after(() => { timer.mock.restore(); syncBuiltinESMExports() })
  t.mock.method(performance, 'now', () => now)
  t.mock.method(Date, 'now', () => now)
  const heard: string[] = []
  const news: News[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const { pathname } = new URL(url)
    const path = pathname.replace('/api/v1/', '')
    heard.push(path)
    const said = answer(path)
    return said instanceof Response ? said : Response.json(said)
  })
  const open = () => {
    const connection = norish.open(null, { url: 'http://norish', key: 'k' }, ['groceries', 'meals'], (one) => news.push(said(one)), () => {}, { folder })
    t.after(connection.close)
    return connection
  }
  const pass = async (seconds: number) => {
    heard.length = 0
    for (let i = 0; i < seconds; i++) {
      now += 1000
      const due = waiting.filter(({ until }) => until <= now)
      waiting = waiting.filter(({ until }) => until > now)
      for (const { end } of due) end()
      await new Promise(setImmediate)
    }
    // What the last second began can take some turns more.
    for (let i = 0; i < 20; i++) await new Promise(setImmediate)
    return ['groceries', 'stores', 'planned-recipes'].map((path) => heard.filter((one) => one === path).length)
  }
  return { open, pass, heard, news, call: (connection: ReturnType<typeof open>, action: string, input = {}) => connection.offer!.call(action, input) }
}
const times = async (count: number, work: (i: number) => Promise<unknown>) => { for (let i = 0; i < count; i++) await work(i).catch(() => {}) }

test('at rest it asks a few times an hour, also while a page listens, and often only while someone else is at the groceries', async (t) => {
  let list = [{ id: 'a', name: 'Milk' }]
  const { open, pass } = clocked(t, (path) => (path === 'groceries' ? list : []))
  const connection = open()
  const isCalm = async () => { const [groceries, stores, planned] = await pass(3600); return groceries >= 5 && groceries <= 6 && stores <= 1 && planned >= 5 && planned <= 6 }
  await pass(1)
  assert.ok(await isCalm())
  connection.listening!(true)
  await pass(1)
  assert.ok(await isCalm())
  list = [...list, { id: 'b', name: 'Bread' }]
  const [groceries] = await pass(3600)
  assert.ok(groceries >= 14 && groceries <= 17, `${groceries}`)
  assert.ok(await isCalm())
})

test('who looks at it gets what is true now, at most every 30 seconds, also when it was away', async (t) => {
  let isAway = false
  const { open, pass, heard, news } = clocked(t, () => { if (isAway) throw new Error('No connection'); return [] })
  const connection = open()
  await pass(20)
  const look = async () => {
    heard.length = 0
    connection.fresh!('groceries')
    await new Promise(setImmediate)
    return [...heard]
  }
  assert.deepEqual([await look(), await look()], [[], []])
  assert.deepEqual([(await pass(9))[0], (await pass(2))[0], (await pass(60))[0]], [0, 1, 0], 'too soon, so it is asked as soon as it may')
  assert.deepEqual([await look(), await look()], [['groceries'], []])
  assert.equal((await pass(60))[0], 1)
  isAway = true
  await pass(800)
  assert.ok(news.at(-1)!.isAway)
  isAway = false
  await pass(30)
  assert.deepEqual(await look(), ['groceries'])
  assert.equal(news.at(-1)!.things.groceries.oldSince, null)
})

test('a look that came too soon is not lost when its timer ends a moment early', async (t) => {
  const { open, pass } = clocked(t)
  const connection = open()
  await pass(20)
  connection.fresh!('groceries')
  later(t, -1)
  assert.equal((await pass(11))[0], 1)
})

const PNG = () => new Response('png', { headers: { 'content-type': 'image/png' } })
const isPicture = (path: string) => path.startsWith('/')

test('pictures leave something for the text of recipes, and reading leaves something for what a person does', async (t) => {
  const { open, pass, heard, news, call } = clocked(t, (path) => (isPicture(path) ? PNG() : path === 'groceries' ? [{ id: 'a', name: 'Milk', version: 1 }] : path.startsWith('recipes/') ? { name: path, recipeIngredients: [], steps: [] } : []))
  const connection = open()
  await pass(1)
  await call(connection, 'get_recipe', { id: 'known' })
  await times(600, (i) => call(connection, 'get_picture', { path: `/${i}.png` }))
  assert.ok(heard.filter(isPicture).length > 290 && heard.length <= 300)
  await times(600, (i) => call(connection, 'get_recipe', { id: i }))
  assert.equal(heard.filter((path) => path.startsWith('recipes/')).length, 61)
  await pass(1800)
  assert.ok(heard.includes('groceries') && heard.includes('planned-recipes'), 'what is on the page stays up to date')
  await connection.act('groceries', 'tick', { item: 'a', done: true })
  await call(connection, 'plan_recipe', { recipeId: 'known', date: '2026-12-29' })
  assert.deepEqual(['groceries/a/done', 'planned-recipes'].map((path) => heard.includes(path)), [true, true])
  await times(600, () => call(connection, 'add_grocery', { name: 'Leek' }))
  await assert.rejects(call(connection, 'add_grocery', { name: 'Leek' }), /too many requests in this hour/)
  await pass(700)
  assert.deepEqual([news.at(-1)!.isAway, typeof news.at(-1)!.things.groceries.oldSince], [false, 'string'], 'old, and still something that can be changed')
  await pass(3600)
  await call(connection, 'get_picture', { path: '/599.png' })
})

test('a recipe is asked once, and again when a list has another version of it. When that fails the last one comes with its age', async (t) => {
  const recipe = (version: number) => ({ id: 'soup', name: `Soup ${version}`, version, updatedAt: `2026-12-0${version}`, recipeIngredients: [], steps: [] })
  let [version, isAway] = [1, false]
  const { open, pass, heard, call } = clocked(t, (path) => {
    if (isAway) throw new Error('No connection')
    return path === 'recipes/search' ? { recipes: [recipe(version)] } : path === 'recipes/soup' ? recipe(version) : []
  })
  const connection = open()
  const soup = async () => Object(await call(connection, 'get_recipe', { id: 'soup' })).name
  const list = () => call(connection, 'search_recipes', { limit: 200 })
  const asked = () => ['recipes/soup', 'recipes/search'].map((path) => heard.filter((one) => one === path).length)
  await pass(1)
  assert.deepEqual([await soup(), await soup(), (await list(), await list(), asked())], ['Soup 1', 'Soup 1', [1, 1]])
  version = 2
  await pass(3600)
  assert.deepEqual([await soup(), (await list(), await soup()), asked()], ['Soup 1', 'Soup 2', [1, 1]])
  await pass(3600)
  isAway = true
  await times(1000, list)
  await assert.rejects(list(), (error) => error instanceof Old && /no connection/.test(error.message) && Object(error.answer).recipes[0].version === 2)
  assert.equal(await soup(), 'Soup 2')
  isAway = false
  await list()
})

test('after a change only what it changed is asked again, once for everybody', async (t) => {
  const { open, pass, heard, call } = clocked(t, (path) => (path.startsWith('recipes/') ? { recipes: [], recipeIngredients: [], steps: [] } : []))
  const connection = open()
  const told: string[] = []
  const looks = ['list_groceries', 'get_planned_recipes', 'list_stores', 'search_recipes', 'get_recipe']
  assert.deepEqual(looks.filter((action) => connection.offer!.watch!(action, () => told.push(action))), looks.slice(0, 2))
  const look = () => Promise.all(looks.map((action) => call(connection, action, { id: 'a' })))
  await pass(1)
  await look()
  const after = async (action: string, input: object) => {
    await pass(20)
    told.length = 0
    await call(connection, action, input)
    await call(connection, action, input)
    const [, ...more] = heard.splice(0)
    await look()
    await new Promise(setImmediate)
    const asked = heard.splice(0)
    return [more.length, asked, (await pass(3), [...heard]), [...told]]
  }
  assert.deepEqual(await after('plan_recipe', { recipeId: 'a', date: '2026-12-29' }), [1, ['planned-recipes'], [], ['get_planned_recipes']])
  assert.deepEqual(await after('add_grocery', { name: 'Leek' }), [1, ['groceries'], [], ['list_groceries']])
})

test('pictures are asked once, also after a restart, and one that is gone is not asked at every look', async (t) => {
  const folder = `${mkdtempSync(`${tmpdir()}/norish-`)}/kept`
  const { open, pass, heard, call } = clocked(t, (path) => (path === '/soup.png' ? PNG() : isPicture(path) ? new Response('', { status: 404 }) : []), folder)
  const asked = async () => {
    const connection = open()
    await pass(1)
    const pictures = [await call(connection, 'get_picture', { path: '/soup.png' }), `data:image/png;base64,${(await connection.picture!('/soup.png')).bytes.toString('base64')}`]
    assert.deepEqual(pictures, Array(2).fill(`data:image/png;base64,${Buffer.from('png').toString('base64')}`))
    for (let i = 0; i < 5; i++) await assert.rejects(call(connection, 'get_picture', { path: '/gone.png' }), /does not have this any more/)
    connection.close()
    return heard.filter(isPicture)
  }
  assert.deepEqual([await asked(), await asked()], [['/soup.png', '/gone.png'], ['/gone.png']])
})

test('odd and much too long data becomes something that fits', () => {
  const long = '😀'.repeat(1e6)
  const [item] = itemsOf([{ id: 'a', name: long, unit: long, amount: 1, storeId: 's' }, { id: 'b', name: null }, { name: 'no id' }, {}], [{ id: 's', name: long }])
  assert.ok(item.text.length < 250 && item.group!.length <= 200 && item.text.isWellFormed() && item.text.endsWith('…'))
  assert.equal(itemsOf([{ id: 'b', name: null }, { name: 'no id' }, {}], []).length, 0)
  assert.deepEqual(mealsOf([{ date: 'never', title: 'x' }, { date: '2026-12-25T00:00:00Z', slot: 'Brunch', title: 'x', recipeImage: 'https://elsewhere/x.png', servings: '4' }]),
    [{ day: '2026-12-25', moment: null, title: 'x', people: null, recipe: null, picture: null }])
  const { title, steps, ingredients } = recipeOf({ name: long, recipeIngredients: Array(1e4).fill({ ingredientName: 'x' }), steps: [{ step: long }], images: [] })
  assert.ok(title.length <= 200 && steps[0].length <= 2000 && ingredients.length === 500)
  for (const odd of [null, 'x', { name: 'x' }]) assert.throws(() => recipeOf(odd), /strange/)
})
