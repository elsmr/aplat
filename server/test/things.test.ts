import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { readAllowed } from '../src/things/allowed.ts'
import type { Connection, News, Source } from '../src/things/kinds.ts'
import { oneByOne, openThings } from '../src/things/things.ts'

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
      assert.ok(name.startsWith(own) || ['things/kinds.ts', 'home-assistant-js-websocket'].includes(name) || name.startsWith('node:'), `${file} imports ${name}`)
    }
  }
  for (const file of filesIn('things')) for (const name of importsOf(`${SRC}/${file}`)) assert.ok(/^(things\/|node:)/.test(name), `${file} imports ${name}`)
})

const light = { kind: 'light', label: 'Lamp', isThere: true, oldSince: null, isOn: true, level: 5 } as const
const there: News = { isAway: false, at: new Date(), things: { lamp: light } }
const source = (open: Source['open']): Source => ({ kind: 'made-up', read: () => null, kindOf: () => 'light', list: async () => [], open })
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
  things.act('hangs', 'switch', true)
  assert.deepEqual(await Promise.all(['good', 'throws', 'silent', 'refuses'].map((name) => things.act(name, 'switch', true))),
    [null, '"throws" is away.', '"silent" is away.', 'not today'])
  assert.deepEqual(done, [['lamp', 'switch', true]])
  assert.equal(await openThings({ connections, allowed, mayChange: false }, () => {}).act('good', 'switch', true), 'Changing things is switched off in the settings.')
  assert.equal(done.length, 1)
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
