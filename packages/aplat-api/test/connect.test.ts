import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { text } from 'node:stream/consumers'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { AplatError, connect, signIn } from '../index.ts'
import type { Reason } from '../index.ts'

type Told = { code?: number, body: object | string, headers?: Record<string, string> }
type Asked = { path: string, method: string, key: string | undefined, body: any }
/** What answers like an Aplat, in the words of the test. */
const pretend = async (t: TestContext, answer: (asked: Asked) => Told) => {
  const heard: Asked[] = []
  const server = createServer(async (request, response) => {
    const body = await text(request)
    const asked = { path: request.url!, method: request.method!, key: request.headers.authorization, body: body && JSON.parse(body) }
    heard.push(asked)
    const { code = 200, body: told, headers } = answer(asked)
    response.writeHead(code, headers).end(typeof told === 'string' ? told : JSON.stringify(told))
  })
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) })
  t.after(() => { server.close(); server.closeAllConnections() })
  return { address: `127.0.0.1:${(server.address() as AddressInfo).port}`, heard }
}
const failsWith = (reason: Reason, says: RegExp) => (error: unknown) => { assert.ok(error instanceof AplatError); assert.equal(error.reason, reason); assert.match(error.message, says); return true }

test('it does what is in the list, and sends nothing that is wrong', async (t) => {
  const { address, heard } = await pretend(t, () => ({ body: { screen: 'hall', stillAnOlderVersionOn: [], later: 'of a newer Aplat' } }))
  const aplat = connect({ address, key: 'k' })
  assert.deepEqual(await aplat.use('screen_show', { screen: 'hall', dashboard: 'month' }), { screen: 'hall', stillAnOlderVersionOn: [] })
  assert.deepEqual(heard, [{ path: '/computer/tools/screen_show', method: 'POST', key: 'Bearer k', body: { screen: 'hall', dashboard: 'month' } }])
  await assert.rejects(aplat.use('screen_show', { dashboard: 'month' } as never), failsWith('wrong-input', /^Give "screen": The id of the screen/))
  await assert.rejects(aplat.use('dashboard_write' as never, {} as never), failsWith('wrong-input', /There is no "dashboard_write", only: dashboard_list/))
  assert.throws(() => connect({ address: 'http://ada:secret@elsewhere', key: 'k' }), failsWith('wrong-input', /like 192\.168\.0\.5:4180/))
  assert.equal(heard.length, 1)
})

test('each way to fail has a reason and a sentence', async (t) => {
  const problem = (code: number, said: string): Told => ({ code, body: { problem: said } })
  const answers: readonly (readonly [Told, Reason, RegExp])[] = [
    [problem(400, 'There is no screen "x", only: hall.'), 'refused', /^There is no screen "x", only: hall\.$/], [problem(401, 'Log in with the command.'), 'signed-out', /This key does not open http:.*sign in/],
    [problem(404, 'There is no such command.'), 'outdated', /older than this program\. Update it\.$/], [{ body: { something: 'else' } }, 'outdated', /another way than this program knows/],
    [{ code: 404, body: '<h1>Not found' }, 'not-aplat', /is not an Aplat/], [{ body: '<h1>Welcome' }, 'not-aplat', /is not an Aplat/],
  ]
  for (const [told, reason, says] of answers) await assert.rejects(connect({ ...await pretend(t, () => told), key: 'k' }).use('screen_list'), failsWith(reason, says))
  const { address } = await pretend(t, () => problem(409, 'Somebody changed it.'))
  await assert.rejects(connect({ address, key: 'k' }).publish('month', { files: {}, version: null }), failsWith('changed', /^Somebody changed it\.$/))
  await assert.rejects(connect({ address: '127.0.0.1:1', key: 'k' }).use('screen_list'), failsWith('offline', /There is no Aplat that answers at http:\/\/127\.0\.0\.1:1\./))
})

test('files go there as a Map or an object, and come back as a zip', async (t) => {
  const { address, heard } = await pretend(t, ({ method }) => (method === 'POST' ? { body: { version: 'b', isWaiting: false } } : { body: 'PK', headers: { 'x-version': 'b' } }))
  const { publish, download } = connect({ address, key: 'k' })
  const files = { 'index.html': '<p>', 'a.png': Uint8Array.of(1, 2) }
  for (const one of [files, new Map(Object.entries(files))]) assert.deepEqual(await publish('month', { files: one, version: 'a' }), { version: 'b', isWaiting: false })
  for (const { path, body } of heard) assert.deepEqual([path, body], ['/computer/dashboards/month', { version: 'a', isOver: false, isFromOthers: false, files: { 'index.html': '<p>', 'a.png': { base64: 'AQI=' } } }])
  assert.deepEqual(await download('month'), { zip: Uint8Array.from(Buffer.from('PK')), version: 'b', isFromOthers: false })
})

test('who signs in waits for a yes, and the key is only sent once somebody there knows it', async (t) => {
  const states = ['waits', 'yes', 'no', 'gone']
  const { address, heard } = await pretend(t, ({ method }) => {
    if (method === 'POST') return { body: { id: 'i', sign: 'ABCD' } }
    const state = states.shift()!
    return state === 'gone' ? { code: 404, body: { problem: 'Nobody said yes in time.' } } : { body: { state } }
  })
  const said: object[] = []
  const ask = (signal?: AbortSignal) => signIn(address, { name: 'Night light', say: (what) => { said.push(what) }, signal })
  const login = await ask()
  assert.deepEqual([login.address, said], [`http://${address}`, [{ sign: 'ABCD', page: `http://${address}/settings/access` }]])
  assert.deepEqual([heard[0].body.name, /^[0-9a-f]{64}$/.test(heard[0].body.hash), heard[0].key, heard[1].key], ['Night light', true, undefined, `Bearer ${login.key}`])
  await assert.rejects(ask(), failsWith('refused', /Somebody said no/))
  await assert.rejects(ask(), failsWith('refused', /Nobody said yes in time/))
  await assert.rejects(ask(AbortSignal.timeout(50)), { name: 'AbortError' })
})
