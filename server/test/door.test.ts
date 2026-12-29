import assert from 'node:assert/strict'
import test from 'node:test'
import { openDoor } from '../src/door.ts'

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Safari/604.1'
const START = Date.parse('2026-12-27T18:00:00Z')

const open = (kept: unknown = null) => {
  const told: (string | null)[] = []
  const saved: any[] = []
  const door = openDoor({ isNew: false, begun: async () => {}, owned: () => {}, kept, keep: async (all) => { saved.push(all) }, tell: (code) => { told.push(code) } })
  const ask = (method: string, path: string, body = '', headers = {}) => door.answer({ method, path, body, from: '192.168.0.20', headers: { accept: 'text/html', 'user-agent': PHONE, ...headers } })
  return { door, told, saved, ask, type: (code: string) => ask('POST', '/door', new URLSearchParams({ code }).toString()) }
}
const cookieOf = (answer: { more?: Record<string, string> }) => answer.more!['set-cookie'].split(';')[0]

test('a code opens it once, for a browser that is known from then on, also after a restart', async () => {
  const { door, told, saved, ask, type } = open()
  assert.deepEqual([(await ask('GET', '/')).code, (await ask('GET', '/api/screens', '', { accept: '*/*' })).code, told.length], [401, 401, 0])
  await ask('POST', '/door/code')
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
  await ask('POST', '/door/code')
  assert.equal(told.length, 1)
  t.mock.timers.setTime(START + 61_000)
  await ask('POST', '/door/code')
  assert.deepEqual([told.length, told[1]], [2, told[0]])
  for (let i = 0; i < 10; i++) assert.equal((await type('BBBBBBBB')).code, 401)
  assert.equal((await type(told[0]!)).code, 429)
  t.mock.timers.setTime(START + 10 * 60_000 + 1)
  assert.equal((await type(told[0]!)).code, 401)
  await ask('POST', '/door/code')
  assert.notEqual(told.at(-1), told[0])
})

test('the key of an agent is another one than that of a browser', async () => {
  const { door } = open()
  const { key, hash } = (await door.manage('POST', '/api/devices', '{"name":"Claude Code"}'))!.body as { key: string, hash?: string }
  assert.deepEqual([door.who({ authorization: `Bearer ${key}` }), door.who({ cookie: `aplat=${key}` }), door.who({ authorization: 'Bearer x' }), hash], ['agent', null, null, undefined])
  assert.equal((await door.manage('POST', '/api/devices', '{}'))!.code, 400)
  for (const path of ['/api/screens', '/api/devices/x', '/api/dashboards/one']) assert.equal(await door.manage('GET', path, ''), null)
})
