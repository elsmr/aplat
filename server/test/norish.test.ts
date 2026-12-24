import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import timers, { setTimeout as wait } from 'node:timers/promises'
import { norish } from '../src/connections/norish/source.ts'
import { itemsOf, mealsOf, recipeOf } from '../src/connections/norish/translate.ts'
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
  server.mood.slow = { '/groceries': 0 }
  const count = server.heard.length
  Object.defineProperty(server.mood, 'slow', { get: () => (server.heard.at(-1) === 'GET /groceries' ? { '/groceries': 400 } : {}) })
  things.visit().listen(() => {})
  await until('it asks again when a page listens', () => server.heard.length > count && server.heard.at(-1) === 'GET /groceries')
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
  const views: View[] = []
  things.visit().listen((view) => views.push(view))
  await until('all is old', () => views.at(-1)!.things.shopping.oldSince && views.at(-1)!.things.dinners.oldSince)
  assert.equal(items().length, 3)
  assert.ok(said.includes('The groceries are away: Norish does not answer.'))
})

test('a wrong key, too many requests and an answer from elsewhere are explained, never with the key', async (t) => {
  const { things, said } = await kitchen(t, 'wrong-key')
  await until('both fail', () => said.length === 2)
  assert.deepEqual(said.toSorted(), ['The groceries are away: Norish does not accept the key.', 'The meals are away: Norish does not accept the key.'])
  assert.deepEqual([things.now().things, await things.act('shopping', 'tick', { item: uuid(1), done: true })], [{}, '"shopping" is away.'])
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

test('groceries come every 15 seconds while a page listens, else every 5 minutes, and never more than 500 requests an hour', async (t) => {
  let now = 1
  let waiting: readonly { until: number, end: () => void }[] = []
  const timer = t.mock.method(timers, 'setTimeout', (ms: number, _: unknown, { signal }: { signal: AbortSignal }) => new Promise<void>((end, fail) => {
    waiting = [...waiting, { until: now + ms, end }]
    signal.addEventListener('abort', fail)
  }))
  syncBuiltinESMExports()
  t.after(() => { timer.mock.restore(); syncBuiltinESMExports() })
  t.mock.method(performance, 'now', () => now)
  const heard: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    heard.push(new URL(url).pathname.replace('/api/v1/', ''))
    return Response.json([])
  })
  const connection = norish.open(null, { url: 'http://norish', key: 'k' }, ['groceries', 'meals'], () => {}, () => {})
  const pass = async (seconds: number) => {
    heard.length = 0
    for (let i = 0; i < seconds; i++) {
      now += 1000
      const due = waiting.filter(({ until }) => until <= now)
      waiting = waiting.filter(({ until }) => until > now)
      for (const { end } of due) end()
      await new Promise(setImmediate)
    }
    return ['groceries', 'stores', 'planned-recipes'].map((path) => heard.filter((one) => one === path).length)
  }
  await pass(1)
  assert.deepEqual(await pass(3600), [12, 12, 12])
  connection.listening!(true)
  const [groceries, stores, planned] = await pass(3600)
  assert.ok(groceries >= 239 && groceries <= 241 && stores <= 13 && planned <= 13, `${[groceries, stores, planned]}`)
  await pass(3600)
  for (let i = 0; i < 600; i++) await connection.picture!('/x').catch(() => {})
  assert.equal(heard.filter((one) => one === '/x').length, 200)
  connection.close()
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
