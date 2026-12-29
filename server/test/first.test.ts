import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import type { IncomingHttpHeaders } from 'node:http'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import test from 'node:test'
import { openDoor } from '../src/door.ts'
import { firstSettings, openManager } from '../src/manager.ts'
import { readSettings } from '../src/settings.ts'

const HOST = '192.168.0.5:4180'
const AT_HOME = { host: HOST, origin: `http://${HOST}` }

/** The door of an Aplat, with what it writes down. `slow` is how long that takes. */
const open = ({ isNew = true, kept = null as unknown, slow = 0, isBroken = false } = {}) => {
  const written = { isNew, devices: kept, codes: 0 }
  const door = openDoor({
    kept, isNew,
    keep: async (all) => { await wait(slow); written.devices = structuredClone(all) },
    begun: async () => { await wait(slow); if (isBroken) throw new Error('The disk is full.'); written.isNew = false },
    tell: () => { written.codes += 1 },
  })
  const ask = (method: string, path: string, headers: IncomingHttpHeaders = AT_HOME, from = '192.168.0.20') => door.answer({ method, path, headers: { accept: 'text/html', ...headers }, body: '', from })
  const people = async () => (await door.manage('GET', '/api/devices', ''))!.body as { id: string }[]
  return { door, written, ask, people, first: (headers?: IncomingHttpHeaders, from?: string) => ask('POST', '/door/first', headers, from) }
}
const cookieOf = ({ more }: { more?: Record<string, string> }) => more?.['set-cookie']?.split(';')[0]
const OFFER = /action="\/door\/first"/

test('the first browser owns a new Aplat after one click, and a second one needs a code', async () => {
  const { door, written, ask, first } = open()
  const page = await ask('GET', '/')
  assert.match(page.body, OFFER)
  assert.ok(!page.body.includes('name="code"'))
  assert.equal(written.isNew, true, 'looking takes nothing')

  const entered = await first()
  assert.deepEqual([entered.code, entered.more!.location, written.isNew, written.codes], [303, '/', false, 0])
  assert.match(entered.more!['set-cookie'], /; HttpOnly; SameSite=Lax$/)
  assert.equal(door.who({ cookie: cookieOf(entered) }), 'browser')

  const second = await first()
  assert.deepEqual([second.code, cookieOf(second)], [401, undefined])
  assert.match(second.body, /name="code"/)
  const again = await ask('GET', '/')
  assert.match(again.body, /name="code"/)
  assert.doesNotMatch(again.body, OFFER)
})

test('of two at once one wins, and a code that is typed meanwhile is not lost', async () => {
  const { door, written, first, people } = open({ slow: 20 })
  const [one, other, agent] = await Promise.all([first(), first(), door.manage('POST', '/api/devices', '{"name":"Claude Code"}')])
  assert.deepEqual([one.code, other.code, agent!.code], [303, 401, 200])
  assert.deepEqual([(await people()).length, (written.devices as unknown[]).length], [2, 2])
})

test('it stays so after a restart, and when all browsers are removed', async () => {
  const { written, first } = open()
  await first()
  const again = open({ isNew: written.isNew, kept: written.devices })
  assert.equal((await again.first()).code, 401)
  for (const { id } of await again.people()) await again.door.manage('DELETE', `/api/devices/${id}`, '')
  assert.deepEqual([await again.people(), (await again.first()).code], [[], 401])
  assert.equal((await open({ isNew: again.written.isNew, kept: again.written.devices }).first()).code, 401)
  assert.equal((await open({ isNew: false }).first()).code, 401, 'nobody in it does not make it new')
})

test('when it cannot be written down nobody gets in, and it can be tried again', async () => {
  const { door, first, people } = open({ isBroken: true })
  await assert.rejects(first(), /disk is full/)
  assert.deepEqual(await people(), [])
  await assert.rejects(door.begin(), /disk is full/)
  await assert.rejects(first(), /disk is full/, 'still new')
})

test('who comes in with a code first has set it up too', async () => {
  const told: (string | null)[] = []
  let isNew = true
  const door = openDoor({ kept: null, isNew, keep: async () => {}, begun: async () => { isNew = false }, tell: (code) => { told.push(code) } })
  const ask = (path: string, body = '') => door.answer({ method: 'POST', path, headers: AT_HOME, body, from: '192.168.0.20' })
  await ask('/door/code')
  assert.deepEqual([(await ask('/door', 'code=BBBBBBBB')).code, isNew], [401, true])
  assert.deepEqual([(await ask('/door', `code=${told[0]}`)).code, isNew, (await ask('/door/first')).code], [303, false, 401])
})

test('whoever uses it on its own computer first has set it up', async () => {
  const { door, written, first } = open()
  await door.begin()
  await door.begin()
  assert.deepEqual([written.isNew, (await first()).code], [false, 401])
})

test('a page of somebody else, a proxy and a stranger from outside do not get it', async () => {
  const evil = { host: 'evil.example.com:4180', origin: 'http://evil.example.com:4180' }
  for (const [what, headers, from] of [
    ['another page', { host: HOST, origin: 'http://evil.example.com' }], ['a page without a name', { host: HOST, origin: 'null' }], ['no origin', { host: HOST }], ['another port', { host: HOST, origin: 'http://192.168.0.5:8080' }],
    ['a name of the internet that leads here', evil], ['the same with https', { ...evil, origin: 'https://evil.example.com:4180' }], ['a name that looks like one of home', { host: 'x.fritz.box', origin: 'http://x.fritz.box' }], ['a number of the internet', { host: '8.8.8.8', origin: 'http://8.8.8.8' }],
    ['a proxy', { ...AT_HOME, 'x-forwarded-for': '192.168.0.20' }], ['another proxy', { ...AT_HOME, forwarded: 'for=192.168.0.20' }], ['no host', { origin: 'http://undefined' }],
    ['someone outside', AT_HOME, '203.0.113.9'], ['nobody', AT_HOME, ''],
  ] as [string, IncomingHttpHeaders, string?][]) {
    const { written, first, people } = open()
    const { code, body, more } = await first(headers, from)
    assert.deepEqual([code, cookieOf({ more }), written.isNew, (await people()).length], [401, undefined, true, 0], what)
    assert.match(body, /name="code"/, what)
  }
  const { ask } = open()
  assert.doesNotMatch((await ask('GET', '/', evil)).body, OFFER)
  for (const path of ['/door/first', '/door/first?x', '/door/first/']) assert.doesNotMatch(String((await ask('GET', path)).code), /303/)
  for (const [host, from] of [['192.168.0.5:4180', '192.168.0.20'], ['nas:4180', '172.18.0.1'], ['nas.local', '::ffff:192.168.0.20'], ['localhost:4180', '172.17.0.1'], ['aplat.lan:4180', 'fd00::2']]) {
    assert.equal((await open().first({ host, origin: `http://${host}` }, from)).code, 303, host)
  }
})

test('only an Aplat that nobody ever set up is new, and any change ends that', async () => {
  const folder = () => mkdtempSync(`${tmpdir()}/first-`)
  const fresh = `${folder()}/screens.json`
  assert.equal(readSettings(firstSettings(fresh)).isNew, true)
  for (const left of ['screens.json.devices', 'screens.json.house.secret', 'dashboards']) {
    const file = `${folder()}/screens.json`
    if (left === 'dashboards') mkdirSync(file.replace('screens.json', left))
    else writeFileSync(file.replace('screens.json', left), '[]')
    assert.equal(readSettings(firstSettings(file)).isNew, false, left)
  }
  assert.equal(readSettings('{ "port": 4180, "screens": [] }').isNew, false, 'an old file is not new')
  for (const more of ['"screens": [{ "id": "a", "name": "A", "key": "' + 'ab'.repeat(32) + '", "dashboard": null }]', '"screens": [], "connections": { "sky": { "kind": "open-meteo", "latitude": 1, "longitude": 2 } }']) assert.equal(readSettings(`{ "port": 4180, "isNew": true, ${more} }`).isNew, false, 'somebody filled it in by hand')
  for (const wrong of ['"yes"', '1', 'null']) assert.throws(() => readSettings(`{ "port": 4180, "screens": [], "isNew": ${wrong} }`), /"isNew"/)

  const managerOf = (file: string) => openManager({ file, screens: [], put: () => {}, own: () => {} } as unknown as Parameters<typeof openManager>[0])
  const isNew = (file: string) => 'isNew' in JSON.parse(readFileSync(file, 'utf8'))
  for (const change of [async (file: string) => { await managerOf(file).begun() }, async (file: string) => { await managerOf(file)('POST', '/api/screens', '{"name":"Kitchen","model":"trmnl"}') }, async (file: string) => { await managerOf(file)('POST', '/api/things', '{"mayChange":true}') }]) {
    const file = `${folder()}/screens.json`
    writeFileSync(file, firstSettings(file))
    assert.equal(isNew(file), true)
    await change(file)
    assert.equal(isNew(file), false, String(change))
  }
})
