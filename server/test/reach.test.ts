import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { openKnocker, openReach, readAddress } from '../src/reach.ts'

const start = ({ own = [], there = [], names = {}, fixed, isContainer = false, isApp = false }: { own?: string[], there?: string[], names?: Record<string, string[]>, fixed?: string, isContainer?: boolean, isApp?: boolean } = {}) =>
  openReach({ port: 4180, fixed, own: async () => own, isContainer, isApp, numbersOf: async (name) => names[name] ?? [], knock: async (address) => there.includes(address) })
const [none, proven] = [{ address: null, isProven: false, others: [] }, (address: string, ...others: string[]) => ({ address, isProven: true, others })]

test('an address where no screen can ever find Aplat is refused, with the reason', () => {
  for (const [typed, reason] of [
    ['https://aplat.example.com', /cannot use https/], ['localhost:4180', /only finds itself/], ['http://127.0.0.1:4180', /only finds itself/], ['x.localhost', /only finds itself/], ['0.0.0.0:4180', /only finds itself/],
    ['nas.local:4180', /end in \.local/], ['', /number and a port/], ['[fd00::1]:4180', /number and a port/], ['192.168.0', /number and a port/], ['192.168.0.500:1', /number and a port/], ['a b', /number and a port/],
    ['192.168.0.5:4180/screens', /number and a port/], [`${'a'.repeat(65)}:1`, /number and a port/], ['192.168.0.5:0', /1 to 65535/], ['192.168.0.5:70000', /1 to 65535/],
  ] as const) assert.throws(() => readAddress(typed, 4180), reason, typed)
  for (const [typed, address] of [['192.168.0.5', '192.168.0.5:4180'], [' HTTP://192.168.0.5:81/ ', '192.168.0.5:81'], ['nas.lan:4180', 'nas.lan:4180']]) assert.equal(readAddress(typed, 4180), address)
})

test('the address for a screen is the number with which Aplat goes out, however the browser got here', async () => {
  const all = ['192.168.0.5', '172.17.0.1', '10.8.0.1', '100.80.1.2']
  const home = { own: all, there: all.map((one) => `${one}:4180`), names: { 'aplat.example.com': ['192.168.0.9'], 'nas.local': ['127.0.1.1'] } }
  for (const from of ['http://192.168.0.5:4180', 'http://nas.local:4180', 'http://nas', 'https://aplat.example.com', 'http://127.0.0.1:4180', 'http://10.8.0.1:4180', 'http://100.80.1.2:4180', 'nonsense', null]) {
    assert.deepEqual(await start(home).tell(from, null), proven('192.168.0.5:4180', '172.17.0.1:4180', '10.8.0.1:4180'), String(from))
  }
  assert.deepEqual(await start({ ...home, there: [] }).tell('http://nas.local:4180', null), none)
})

test('in a container it goes by the browser and by what a screen used, and else it asks', async () => {
  const [own, box] = [['172.18.0.2'], { isContainer: true, own: ['172.18.0.2'], there: ['192.168.0.5:8080', '172.18.0.2:4180'] }]
  const tell = (more: object, from: string) => start({ ...box, ...more }).tell(from, null)
  assert.deepEqual(await tell({}, 'http://192.168.0.5:8080'), proven('192.168.0.5:8080'))
  assert.deepEqual(await tell({ there: [] }, 'http://192.168.0.5:8080'), { ...none, address: '192.168.0.5:8080' }, 'a router can keep it from reaching itself')
  assert.deepEqual(await tell({ names: { nas: ['192.168.0.5'] } }, 'http://nas:8080'), proven('192.168.0.5:8080'))
  assert.deepEqual(await tell({ names: { aplat: own } }, 'http://aplat:4180'), none, 'its own number is only good inside')
  assert.deepEqual(await tell({ there: ['192.168.0.5:80', '192.168.0.5:4180'] }, 'http://192.168.0.5'), proven('192.168.0.5:4180', '192.168.0.5:80'), 'a proxy comes after Aplat itself')
  for (const from of ['http://nas.local:8080', 'https://192.168.0.5', 'http://127.0.0.1:8080', 'http://100.80.1.2:8080', 'http://8.8.8.8:80']) assert.deepEqual(await tell({}, from), none, from)
})

test('in Home Assistant the port in the bar of the browser is not the one of Aplat', async () => {
  const names = { 'homeassistant.local': ['192.168.0.7'] }
  const tell = (from: string, there = ['192.168.0.7:4180']) => start({ isContainer: true, isApp: true, own: ['172.30.33.4'], names, there }).tell(from, null)
  for (const from of ['http://homeassistant.local:8123', 'http://192.168.0.7:8123']) assert.deepEqual(await tell(from), proven('192.168.0.7:4180'), from)
  assert.deepEqual(await tell('http://192.168.0.7:8123', []), { ...none, address: '192.168.0.7:4180' })
  assert.deepEqual(await tell('https://abc.ui.nabu.casa'), none, 'from outside it asks')
})

test('what a screen used counts, and one that leaves out the port does not take away what is known', async () => {
  const [reach, hidden] = [['192.168.0.5:8080'], []].map((there) => start({ isContainer: true, there }))
  for (const one of [reach, hidden]) {
    one.heard('aplat.example.com', 80)
    one.heard('192.168.0.5')
    assert.deepEqual(await one.tell('https://aplat.example.com', null), none, 'the port was only a guess')
    one.heard('192.168.0.5:8080', 80)
    one.heard('192.168.0.5')
  }
  assert.deepEqual(await reach.tell('https://aplat.example.com', null), proven('192.168.0.5:8080'))
  assert.deepEqual(await hidden.tell('https://aplat.example.com', null), { ...none, address: '192.168.0.5:8080' })
})

test('what someone set or typed is used, and it says whether Aplat is there', async () => {
  const reach = (there: string[]) => start({ fixed: '10.0.0.2:80', there })
  assert.deepEqual(await reach(['10.0.0.2:80', '192.168.0.5:4180']).tell('http://192.168.0.5:4180', null), proven('10.0.0.2:80'))
  assert.deepEqual(await reach([]).tell('http://192.168.0.5:4180', null), { ...none, address: '10.0.0.2:80' })
  assert.deepEqual(await reach(['192.168.0.7:4180']).tell(null, '192.168.0.7'), proven('192.168.0.7:4180'))
  await assert.rejects(reach([]).tell(null, 'nas.local'), /\.local/)
  await assert.rejects(reach([]).tell(null, ''), /number and a port/)
})

test('it knows itself, and nobody else for itself', async (t) => {
  const [mine, other] = [openKnocker(), openKnocker()]
  const servers = await Promise.all([(url?: string) => mine.hear(url), () => true].map(async (hear) => {
    const server = createServer(({ url }, response) => { response.writeHead(hear(url) ? 200 : 404).end('This is Aplat') })
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) })
    t.after(() => server.close())
    return `127.0.0.1:${(server.address() as AddressInfo).port}`
  }))
  assert.deepEqual([await mine.knock(servers[0]), await other.knock(servers[0]), await mine.knock(servers[1]), await mine.knock('127.0.0.1:1')], [true, false, false, false])
  assert.deepEqual(['/reach/', `/reach/${'0'.repeat(36)}`, undefined].map(mine.hear), [false, false, false])
})
