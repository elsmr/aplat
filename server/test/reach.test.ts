import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { openKnocker, openReach, readAddress } from '../src/reach.ts'

const start = ({ own = [], there = [], names = {}, fixed }: { own?: string[], there?: string[], names?: Record<string, string[]>, fixed?: string } = {}) =>
  openReach({ port: 4180, fixed, own: () => own, numbersOf: async (name) => names[name] ?? [], knock: async (address) => there.includes(address) })

test('an address where no screen can ever find Aplat is refused, with the reason', () => {
  for (const [typed, reason] of [
    ['https://aplat.example.com', /cannot use https/], ['localhost:4180', /only finds itself/], ['http://127.0.0.1:4180', /only finds itself/], ['x.localhost', /only finds itself/], ['0.0.0.0:4180', /only finds itself/],
    ['nas.local:4180', /end in \.local/], ['', /number and a port/], ['[fd00::1]:4180', /number and a port/], ['192.168.0', /number and a port/], ['192.168.0.500:1', /number and a port/], ['a b', /number and a port/],
    ['192.168.0.5:4180/screens', /number and a port/], [`${'a'.repeat(65)}:1`, /number and a port/], ['192.168.0.5:0', /1 to 65535/], ['192.168.0.5:70000', /1 to 65535/],
  ] as const) assert.throws(() => readAddress(typed, 4180), reason, typed)
  for (const [typed, address] of [['192.168.0.5', '192.168.0.5:4180'], [' HTTP://192.168.0.5:81/ ', '192.168.0.5:81'], ['nas.lan:4180', 'nas.lan:4180']]) assert.equal(readAddress(typed, 4180), address)
})

test('the address for a screen is one where Aplat found itself, however the browser got here', async () => {
  const [mine, home] = ['192.168.0.5:4180', { own: ['100.80.1.2', '192.168.0.5'], there: ['192.168.0.5:4180', '100.80.1.2:4180'] }]
  for (const from of ['http://192.168.0.5:4180', 'http://nas.local:4180', 'http://nas', 'https://aplat.example.com', 'http://127.0.0.1:4180', 'http://100.80.1.2:4180', 'nonsense', null]) {
    assert.deepEqual(await start({ ...home, names: { 'aplat.example.com': ['192.168.0.9'], 'nas.local': ['127.0.1.1'] } }).tell(from, null), { address: mine, isProven: true }, String(from))
  }
})

test('in a container it goes by the browser and by what a screen used, and else it asks', async () => {
  const outside = { there: ['192.168.0.5:8080'] }
  const none = { address: null, isProven: false }
  assert.deepEqual(await start(outside).tell('http://192.168.0.5:8080', null), { address: '192.168.0.5:8080', isProven: true })
  assert.deepEqual(await start().tell('http://192.168.0.5:8080', null), { address: '192.168.0.5:8080', isProven: false }, 'a router can keep it from reaching itself')
  assert.deepEqual(await start({ ...outside, names: { nas: ['192.168.0.5'] } }).tell('http://nas:8080', null), { address: '192.168.0.5:8080', isProven: true })
  for (const from of ['http://nas.local:8080', 'https://192.168.0.5', 'http://127.0.0.1:8080', 'http://100.80.1.2:8080', 'http://8.8.8.8:80']) assert.deepEqual(await start(outside).tell(from, null), none, from)

  const reach = start({ there: ['192.168.0.5:4180'] })
  reach.heard('aplat.example.com')
  assert.deepEqual(await reach.tell('https://aplat.example.com', null), none)
  reach.heard('192.168.0.5')
  assert.deepEqual(await reach.tell('https://aplat.example.com', null), { address: '192.168.0.5:4180', isProven: true })
  assert.deepEqual(await start({ fixed: '10.0.0.2:80' }).tell('http://192.168.0.5:8080', null), { address: '10.0.0.2:80', isProven: true })
  assert.deepEqual(await reach.tell(null, '192.168.0.7'), { address: '192.168.0.7:4180', isProven: false })
  await assert.rejects(reach.tell(null, 'nas.local'), /\.local/)
})

test('it knows itself, and nobody else for itself', async (t) => {
  const [mine, other] = [openKnocker(), openKnocker()]
  const servers = await Promise.all([({ url }: { url?: string }) => mine.answer(url), () => 'hello'].map(async (answer) => {
    const server = createServer((request, response) => { const said = answer(request); response.writeHead(said ? 200 : 404).end(said) })
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) })
    t.after(() => server.close())
    return `127.0.0.1:${(server.address() as AddressInfo).port}`
  }))
  assert.deepEqual([await mine.knock(servers[0]), await other.knock(servers[0]), await mine.knock(servers[1]), await mine.knock('127.0.0.1:1')], [true, false, false, false])
  assert.equal(mine.answer('/reach/'), null)
})
