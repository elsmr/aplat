import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { openDoor } from '../src/door.ts'

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Safari/604.1'
const START = Date.parse('2026-12-27T18:00:00Z')

const open = (kept: unknown = null, screens: readonly string[] = ['Kitchen']) => {
  const told: (string | null)[] = []
  const saved: any[] = []
  const removed: string[] = []
  const door = openDoor({ isNew: false, begun: async () => {}, owned: () => {}, screens: () => screens, kept, keep: async (all) => { saved.push(all) }, tell: (code) => { told.push(code) }, removed: (id) => { removed.push(id) } })
  const ask = (method: string, path: string, body = '', headers = {}) => door.answer({ method, path, body, from: '192.168.0.20', headers: { accept: 'text/html', 'user-agent': PHONE, ...headers } })
  return { door, told, saved, removed, ask, type: (code: string) => ask('POST', '/door', new URLSearchParams({ code }).toString()) }
}
const cookieOf = (answer: { more?: Record<string, string> }) => answer.more!['set-cookie'].split(';')[0]

test('a code opens it once, for a browser that is known from then on, also after a restart', async () => {
  const { door, told, saved, ask, type } = open()
  for (const headers of [{ accept: '*/*' }, { 'sec-purpose': 'prefetch' }]) assert.equal((await ask('GET', '/', '', headers)).code, 401)
  assert.equal(told.length, 0)
  assert.equal((await ask('GET', '/')).code, 401)
  const code = told[0]!
  assert.match(code, /^[A-Z]{4}-[A-Z]{4}$/)
  const entered = await type(` ${code.toLowerCase().replace('-', ' ')} `)
  assert.deepEqual([entered.code, entered.more!.location, told[1]], [303, '/', null])
  assert.match(entered.more!['set-cookie'], /; HttpOnly; SameSite=Lax$/)
  const cookie = `other=1; ${cookieOf(entered)}`
  assert.equal(door.who({ cookie }), 'browser')
  assert.ok(!JSON.stringify(saved).includes(cookieOf(entered).slice(6)), 'only the hash is kept')
  assert.equal((await type(code)).code, 401)

  const again = open(saved.at(-1)).door
  assert.equal(again.who({ cookie }), 'browser')
  const listFor = async (headers: { cookie?: string }) => (await again.manage('GET', '/api/devices', '', headers))!.body as { id: string, name: string, isThis: boolean }[]
  const [{ id, name, isThis }] = await listFor({ cookie })
  assert.deepEqual([name, isThis, (await listFor({}))[0].isThis], ['Safari on iPhone', true, false])
  await again.manage('DELETE', `/api/devices/${id}`, '')
  assert.equal(again.who({ cookie }), null)
})

test('a code ends after ten minutes, is told at most once a minute, and nobody can go through them all', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: START })
  const { told, ask, type } = open()
  assert.equal((await type('')).code, 401, 'no code opens it before anybody asked')
  await ask('POST', '/door/code')
  assert.equal(told.length, 1)
  t.mock.timers.setTime(START + 61_000)
  await ask('GET', '/')
  assert.equal(told.length, 1, 'a page that is open does not show it again and again')
  await ask('POST', '/door/code')
  assert.deepEqual([told.length, told[1]], [2, told[0]])
  for (let i = 0; i < 10; i++) assert.equal((await type('BBBBBBBB')).code, 401)
  assert.equal((await type(told[0]!)).code, 429)
  t.mock.timers.setTime(START + 10 * 60_000 + 1)
  assert.equal((await type(told[0]!)).code, 401)
  await ask('POST', '/door/code')
  assert.notEqual(told.at(-1), told[0])
})

test('the page says where the code is, and with no screen how one finds the log', async () => {
  const pageWith = async (...screens: string[]) => (await open(null, screens).ask('GET', '/')).body
  assert.match(await pageWith('Kitchen'), /<h1>Look at your screen Kitchen<\/h1><p role="status">It shows a code for a minute/)
  assert.match(await pageWith('Hall', 'Kitchen', '<b>'), />Hall, Kitchen and &#60;b&#62; show a code/)
  assert.match(await pageWith(), /The code is in the log of Aplat\.[^]*docker compose logs/)
})

test('the key of an agent is another one than that of a browser', async () => {
  const { door } = open()
  const { key, hash } = (await door.manage('POST', '/api/devices', '{"name":"Claude Code"}'))!.body as { key: string, hash?: string }
  assert.deepEqual([door.who({ authorization: `Bearer ${key}` }), door.who({ cookie: `aplat=${key}` }), door.who({ authorization: 'Bearer x' }), hash], ['agent', null, null, undefined])
  assert.equal((await door.manage('POST', '/api/devices', '{}'))!.code, 400)
  for (const path of ['/api/screens', '/api/devices/x', '/api/dashboards/one']) assert.equal(await door.manage('GET', path, ''), null)
})

const KEY = 'made-up-key'
const HASH = createHash('sha256').update(KEY).digest('hex')
const SAID = { authorization: `Bearer ${KEY}` }

test('a computer waits for a yes in the app, and is out at once when it is removed', async () => {
  const { door, removed } = open()
  const ask = (method: string, path: string, headers = {}, body = '') => { const answer = door.askedBy(method, path, headers, body, '192.168.0.30')!; return { code: answer.code, body: JSON.parse(answer.body) } }
  const wishes = async () => (await door.manage('GET', '/api/wishes', ''))!.body as { id: string, name: string, sign: string }[]
  const { id, sign } = ask('POST', '/door/computers', {}, JSON.stringify({ name: 'aplat on Desk', hash: HASH })).body
  assert.match(sign, /^[A-Z]{4}$/)
  assert.deepEqual((await wishes()).map(({ since: _, ...one }: any) => one), [{ id, name: 'aplat on Desk', sign }])
  assert.deepEqual([ask('GET', `/door/computers/${id}`, SAID).body, door.who(SAID)], [{ state: 'waits' }, null])
  assert.equal(ask('GET', `/door/computers/${id}`, { authorization: 'Bearer other' }).code, 404)

  assert.equal((await door.manage('POST', `/api/wishes/${id}`, '{}'))!.code, 200)
  assert.equal((await door.manage('POST', `/api/wishes/${id}`, '{}'))!.code, 404, 'once')
  assert.deepEqual([ask('GET', `/door/computers/${id}`, SAID).body, door.who(SAID), await wishes()], [{ state: 'yes' }, 'computer', []])
  const device = door.deviceOf(SAID)!
  await door.manage('DELETE', `/api/devices/${device.id}`, '')
  assert.deepEqual([door.who(SAID), removed], [null, [device.id]])
})

test('no page can ask for a computer, a no is a no, and one that is gone leaves the list', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: START })
  const { door } = open()
  const ask = (headers = {}, body: object = { name: 'aplat on Desk', hash: HASH }, from = '192.168.0.30') => door.askedBy('POST', '/door/computers', headers, JSON.stringify(body), from)!
  for (const headers of [{ origin: 'http://evil.example' }, { origin: 'http://192.168.0.5:4180' }, { 'sec-fetch-site': 'none' }]) assert.equal(ask(headers).code, 403)
  for (const body of [{}, { name: '<b>x</b>', hash: HASH }, { name: 'x'.repeat(61), hash: HASH }, { name: 'x', hash: 'short' }, { name: 'A-plat', hash: HASH }]) assert.equal(ask({}, body).code, 400)
  const { id } = JSON.parse(ask().body)
  await door.manage('DELETE', `/api/wishes/${id}`, '')
  assert.equal(JSON.parse(door.askedBy('GET', `/door/computers/${id}`, SAID, '', '')!.body).state, 'no')
  assert.equal(door.who(SAID), null)
  assert.deepEqual(Array.from({ length: 3 }, () => ask({}, undefined, '192.168.0.66').code), [200, 200, 429], 'one device leaves room for others')
  const all = ['31', '32', '33', '34'].map((last) => ask({}, undefined, `192.168.0.${last}`))
  assert.deepEqual(all.map(({ code }) => code), [200, 200, 200, 429], 'one wish never takes the place of another')
  t.mock.timers.setTime(START + 10_000)
  door.askedBy('GET', `/door/computers/${JSON.parse(all[0].body).id}`, SAID, '', '')
  t.mock.timers.setTime(START + 20_000)
  assert.deepEqual((await door.manage('GET', '/api/wishes', ''))!.body, [JSON.parse(all[0].body)].map(({ id, sign }) => ({ id, name: 'aplat on Desk', sign, since: new Date(START).toISOString() })))
  assert.equal(door.askedBy('GET', '/door', {}, '', ''), null)
})

test('a computer never hears no while its yes is still being written down, and can get another yes when that fails', async () => {
  const writes: PromiseWithResolvers<void>[] = []
  const door = openDoor({ isNew: false, begun: async () => {}, owned: () => {}, screens: () => [], kept: [], keep: () => { writes.push(Promise.withResolvers()); return writes.at(-1)!.promise }, tell: () => {} })
  const { id } = JSON.parse(door.askedBy('POST', '/door/computers', {}, JSON.stringify({ name: 'aplat on Desk', hash: HASH }), '192.168.0.30')!.body)
  const state = () => JSON.parse(door.askedBy('GET', `/door/computers/${id}`, SAID, '', '')!.body).state
  const yes = () => door.manage('POST', `/api/wishes/${id}`, '{}')
  const first = yes().catch((error: Error) => error)
  await wait(5)
  assert.deepEqual([state(), (await yes())!.code], ['waits', 404], 'a second click finds nothing')
  writes[0].reject(new Error('the disk is full'))
  await first
  assert.deepEqual([state(), door.who(SAID)], ['waits', null])
  const second = yes()
  await wait(5)
  writes[1].resolve()
  assert.deepEqual([(await second)!.code, state(), door.who(SAID)], [200, 'yes', 'computer'])
})
