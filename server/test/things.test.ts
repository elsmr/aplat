import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { connect, readAllowed } from '../src/things/allowed.ts'
import type { Connection, News, Source } from '../src/things/connection.ts'
import { oneByOne, openThings, reasonOf } from '../src/things/things.ts'

const SRC = resolve(import.meta.dirname, '../src')
const importsOf = (file: string) =>
  [...readFileSync(file, 'utf8').matchAll(/(?:^(?:import|export)\b[^'"=]*|\b(?:import|require)\(\s*)['"]([^'"]+)['"]/gm)].map(([, name]) => (name.startsWith('.') ? relative(SRC, resolve(dirname(file), name)) : name))
const filesIn = (folder: string) => readdirSync(`${SRC}/${folder}`, { recursive: true, encoding: 'utf8' }).filter((name) => /\.[cm]?[jt]s$/.test(name)).map((name) => `${folder}/${name}`)

test('a connection knows only itself and the kinds, and things know no connection', () => {
  const files = filesIn('connections')
  assert.ok(files.length >= 5)
  for (const file of files) {
    const own = `${file.split('/').slice(0, 2).join('/')}/`
    for (const name of importsOf(`${SRC}/${file}`)) {
      assert.ok(name.startsWith(own) || ['@elsmr/aplat-core', 'valibot', '@elsmr/aplat-kit', 'things/connection.ts', 'things/appointments.ts', 'home-assistant-js-websocket', 'node-ical', 'oauth4webapi'].includes(name) || name.startsWith('node:'), `${file} imports ${name}`)
    }
  }
  for (const file of filesIn('things')) for (const name of importsOf(`${SRC}/${file}`)) assert.ok(/^(things\/|node:|valibot$|@elsmr\/aplat-(core|kit|dashboard)$)/.test(name), `${file} imports ${name}`)
})

const light = { kind: 'light', label: 'Lamp', isThere: true, oldSince: null, isOn: true, level: 5, isDimmable: true, area: null, floor: null, members: null, others: 0 } as const
const there: News = { isAway: false, at: new Date(), things: { lamp: light } }
const source = (open: Source['open']): Source => ({ kind: 'made-up', label: 'Made up', fields: [], read: () => null, kinds: ['light'], kindOf: () => 'light', list: async () => [], open })
const answering = (act: Connection['act']) => source((_, _secret, _wanted, news) => {
  news(there)
  return { act, close: () => {} }
})

test('a connection that throws or hangs does not stop another', async () => {
  const done: unknown[] = []
  const sources = {
    good: answering(async (...wish) => { done.push(wish) }),
    throws: source(() => { throw new Error('broken') }),
    silent: source(() => ({ act: async () => {}, close: () => {} })),
    hangs: answering(() => new Promise(() => {})),
    refuses: answering(() => { throw new Error('not today') }),
  }
  const connections = new Map(Object.entries(sources).map(([name, one]) => [name, { source: one, settings: null, access: null }]))
  const allowed = readAllowed(Object.fromEntries(Object.keys(sources).map((from) => [from, { from, id: 'lamp', can: ['switch'] }])), connections)
  const said: string[][] = []
  const things = openThings({ connections, allowed, mayChange: true }, (...text) => said.push(text))
  await wait(100)
  assert.deepEqual(Object.keys(things.now().things), ['good', 'hangs', 'refuses'])
  assert.deepEqual(said, [['throws', 'This connection does not work: broken']])
  void things.act('hangs', 'switch', true)
  assert.deepEqual(await Promise.all(['good', 'throws', 'silent', 'refuses'].map((name) => things.act(name, 'switch', true))),
    [null, '"throws" is offline.', '"silent" is offline.', 'not today'])
  assert.deepEqual(done, [['lamp', 'switch', true]])
  assert.equal(await openThings({ connections, allowed, mayChange: false }, () => {}).act('good', 'switch', true), 'Changing things is switched off in the settings.')
  assert.equal(done.length, 1)
})

test('other settings open only what is different, and a page keeps what it had', async () => {
  const log: string[] = []
  let send: (news: News) => void = () => {}
  const following = (name: string, canWant: boolean): Source => source((_, _secret, wanted, news) => {
    log.push(`${name} opens ${wanted}`)
    send = news
    news({ ...there, things: Object.fromEntries(wanted.map((id) => [id, light])) })
    return { act: async () => {}, close: () => { log.push(`${name} closes`) }, ...(canWant && { want: (next: readonly string[]) => { log.push(`${name} wants ${next}`); news({ ...there, things: Object.fromEntries(next.map((id) => [id, light])) }) } }) }
  })
  const connections = new Map(Object.entries({ a: following('a', true), b: following('b', false) }).map(([name, one]) => [name, { source: one, settings: null, access: null }]))
  const having = (ids: Record<string, string>, mayChange = true) => ({ connections, mayChange, allowed: readAllowed(Object.fromEntries(Object.entries(ids).map(([id, from]) => [id, { from, id, can: ['switch'] }])), connections) })
  const things = openThings(having({ one: 'a', two: 'b' }), () => {})
  const seen: string[][] = []
  const stop = things.visit().listen((view) => { seen.push(Object.entries(view.things).filter(([, { oldSince }]) => oldSince === null).map(([name]) => name)) })
  await wait(80)
  things.become(having({ one: 'a', three: 'a', two: 'b' }))
  await wait(80)
  assert.deepEqual(log.splice(0), ['a opens one', 'b opens two', 'a wants one,three'])
  assert.deepEqual(seen.at(-1), ['one', 'three', 'two'])

  const count = seen.length
  things.become(having({ one: 'a', three: 'a', two: 'b' }), 'b')
  send({ isAway: true, at: null, things: {} })
  assert.deepEqual([things.stateOf('a').state, things.stateOf('b').state], ['works', 'away'])
  send(there)
  await wait(80)
  assert.deepEqual(log.splice(0), ['b closes', 'b opens two'])
  assert.equal(seen.length, count, 'opening it again changes nothing on a page')

  things.become(having({ one: 'a', three: 'a' }, false))
  await wait(80)
  assert.deepEqual([things.stateOf('b').state, seen.at(-1), things.now().things.one.can], ['unused', ['one', 'three'], []])
  things.become({ ...having({ one: 'a' }), connections: new Map([['a', connections.get('a')!]]) })
  assert.deepEqual(log.splice(0), ['b closes', 'b opens ', 'a wants one', 'b closes'])
  assert.equal(await things.act('three', 'switch', true), 'This page may not do that.')
  stop()
})

test('a wish that waits is refused when the owner allows it no more', async () => {
  const done: unknown[] = []
  const connections = new Map([['a', { source: answering(async (_id, _action, value) => { done.push(value) }), settings: null, access: null }]])
  const having = (mayChange: boolean) => ({ connections, mayChange, allowed: readAllowed({ lamp: { from: 'a', id: 'lamp', can: ['switch'] } }, connections) })
  const things = openThings(having(true), () => {})
  const wishes = [true, false].map((value) => things.act('lamp', 'switch', value))
  things.become(having(false))
  assert.deepEqual(await Promise.all(wishes), [null, 'This may not be changed any more.'])
  assert.deepEqual(done, [true])
})

test('a wish that waits is refused when its page may not do it any more, and one of another page is not', async () => {
  const done: unknown[] = []
  const connections = new Map([['a', { source: answering(async (_id, _action, value) => { done.push(value) }), settings: null, access: null }]])
  const having = (name: string) => readAllowed({ [name]: { from: 'a', id: 'lamp', can: ['switch'] } }, connections)
  const things = openThings({ connections, mayChange: true, allowed: having('lamp') }, () => {})
  let mine = having('mine')
  const [page, other] = [things.only(() => mine), things.only(() => having('other'))]
  const wishes = [page.act('mine', 'switch', true), page.act('mine', 'switch', true), other.act('other', 'switch', false)]
  mine = new Map()
  assert.deepEqual(await Promise.all(wishes), [null, 'This may not be changed any more.', null])
  assert.deepEqual(done, [true, false])
})

test('a file with a secret that is broken is not shown', async () => {
  const said: string[] = []
  const connections = new Map([['a', { source: answering(async () => {}), settings: null, access: import.meta.filename }]])
  openThings({ connections, allowed: new Map(), mayChange: false }, (_, text) => said.push(text))
  assert.match(said.join(), /not valid JSON.$/)
})

test('only what can be skipped is skipped, all else happens one by one and in order', async () => {
  const done: unknown[] = []
  const add = oneByOne(async (action, value) => { done.push([action, value]) }, 10)
  const dim = (value: number) => add({ action: 'dim', value, canSkip: true })
  const press = (value: boolean) => add({ action: 'switch', value, canSkip: false })
  await Promise.all([dim(1), dim(2), dim(3), press(true), press(true), press(true), dim(4), dim(5)])
  assert.deepEqual(done, [['dim', 1], ['dim', 3], ['switch', true], ['switch', true], ['switch', true], ['dim', 5]])
})

test('a wish without an answer fails and lets the next one go, and only so many can wait', async () => {
  const done: unknown[] = []
  const add = oneByOne((_, value) => (value ? new Promise(() => {}) : Promise.resolve(void done.push(value))), 1, 50)
  const press = (value: boolean) => add({ action: 'switch', value, canSkip: false })
  const [first, second] = [press(true), press(false)]
  await assert.rejects(first, /no answer/)
  await second
  assert.deepEqual(done, [false])
  await wait(50)
  const many = await Promise.allSettled(Array.from({ length: 30 }, () => press(false)))
  assert.equal(many.filter(({ status }) => status === 'rejected').length, 9)
})

test('everything of a kind is followed while a page wants it and no longer, also what comes later, and a source that was away is asked again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const settled = async () => { for (let i = 0; i < 5; i++) { await new Promise(setImmediate); t.mock.timers.tick(60) } }
  let ids: string[] | null = null
  let news: (news: News) => void = () => {}
  const tell = (wanted: readonly string[], isAway = false) => news({ isAway, at: new Date(), things: Object.fromEntries(wanted.map((id) => [id, light])) })
  const house: Source = {
    ...source((_, _secret, wanted, hear) => {
      news = hear
      tell(wanted)
      return { act: async () => {}, want: (next) => tell(next), close: () => {} }
    }),
    list: async () => {
      asked++
      if (!ids) throw new Error('away')
      return ids.map((id) => ({ id, kind: 'light', label: id, ...(id === 'hidden' && { isHidden: true }) }))
    },
  }
  let asked = 0
  const things = openThings({ connections: new Map([['house', { source: house, settings: null, access: null }]]), allowed: new Map(), mayChange: true }, () => {})
  const names = () => things.found().map(({ id }) => id)
  await settled()
  assert.equal(asked, 0, 'nobody looks')
  const page = things.only(() => connect({ lights: { kind: 'light', can: [], optional: true, many: true } }, new Map(), new Map(), things.found()).allowed, ['light'])
  const stop = page.visit().listen(() => {})
  await settled()
  assert.deepEqual([names(), await things.count()], [[], null])
  ids = ['one', 'hidden']
  t.mock.timers.tick(30_000)
  await settled()
  assert.deepEqual([names(), things.stateOf('house').state], [['one'], 'works'])
  ids = ['one', 'two']
  tell(['one'], true)
  tell(['one'])
  await settled()
  assert.deepEqual([names(), await things.count()], [['one', 'two'], { light: 2 }])
  assert.deepEqual(Object.keys(page.now().things), ['lights/house/one', 'lights/house/two'])
  stop()
  const again = page.visit().listen(() => {})
  t.mock.timers.tick(30_000)
  await settled()
  assert.equal(things.stateOf('house').state, 'works', 'a page that starts again finds all of it')
  again()
  t.mock.timers.tick(30_000)
  const before = asked
  t.mock.timers.tick(3_600_000)
  await settled()
  assert.deepEqual([names(), things.stateOf('house').state, asked], [[], 'unused', before], 'nobody looks any more')
})

test('a reason is words, also when a library wraps it', () => {
  assert.deepEqual([new Error('no answer'), { type: 'result', success: false, error: { code: 3, message: 'Connection lost' } }, 'gone'].map(reasonOf), ['no answer', 'Connection lost', 'gone'])
})
