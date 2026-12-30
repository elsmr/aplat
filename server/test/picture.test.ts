import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { inflateSync } from 'node:zlib'
import { openMeter } from '../src/battery.ts'
import { panels } from '@elsmr/aplat-dashboard/panel'
import { inShades, openPictures } from '../src/screens/picture.ts'
import type { FetchingScreen, Turn } from '../src/screens/picture.ts'

const KEY = 'ab'.repeat(32)
const MAC = '94:A9:90:00:00:01'

const colour = (greys: readonly number[]) => Buffer.from(greys.flatMap((grey) => [grey, grey, grey, 255]))
const greysOf = (width: number, height: number, grey: (x: number, y: number) => number) =>
  colour(Array.from({ length: width * height }, (_, i) => grey(i % width, Math.floor(i / width))))

/** Size, bits and one number per pixel. */
const readPng = (image: Buffer) => {
  assert.equal(image.toString('latin1', 0, 16), '\x89PNG\r\n\x1a\n\0\0\0\rIHDR')
  const [width, height, bits, kind] = [image.readUInt32BE(16), image.readUInt32BE(20), image[24], image[25]]
  assert.equal(kind, 0)
  const rows = inflateSync(image.subarray(41, 41 + image.readUInt32BE(33)))
  const row = width * bits / 8 + 1
  assert.equal(rows.length, row * height)
  return { width, height, bits, at: (x: number, y: number) => rows[y * row + 1 + (x * bits >> 3)] >> 8 - bits - (x * bits & 7) & 2 ** bits - 1 }
}

const open = async (t: TestContext, more: Partial<FetchingScreen> = {}, used: Parameters<typeof openPictures>[2] = { all: [], keep: async () => {} }) => {
  const said: string[] = []
  const page = { colours: greysOf(800, 480, (x) => (x < 10 ? 0 : 255)), isFresh: true }
  const state: { page: typeof page | null } = { page }
  const battery = openMeter()
  const pictures = openPictures([{ id: 'hall', key: Buffer.from(KEY, 'hex'), panel: panels.trmnl, every: 30, turn: 0, mac: MAC, battery, capture: async () => state.page, press: async () => {}, ...more }], (who, text) => said.push(`${who}: ${text}`), used)
  const server = createServer(async (request, response) => {
    const answer = await pictures.answer(request)
    response.writeHead(answer?.code ?? 404, { 'content-type': answer?.type ?? 'text/plain', ...answer?.more }).end(answer?.body)
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  t.after(() => { server.closeAllConnections(); server.close() })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const get = (path: string, headers = {}) => fetch(url + path, { headers })
  return { said, state, page, pictures, battery, url, get }
}

test('a TRMNL device goes from setup to a picture of its size and shades', async (t) => {
  const { said, state, page, pictures, battery, url, get } = await open(t)
  const headers = { ID: MAC, 'Content-Type': 'application/json', 'FW-Version': '1.7.8', Model: 'og', Width: '800', Height: '480', RSSI: '-60' }
  assert.equal(pictures.seen('hall'), null)
  const { status, api_key, friendly_id, is_paired } = await (await get('/api/setup', headers)).json()
  assert.deepEqual([status, api_key, friendly_id, is_paired], [200, KEY, 'hall', true])

  const known = { ...headers, 'Access-Token': api_key, 'Battery-Voltage': '4.05' }
  state.page = null
  const early = await get('/api/display', known)
  assert.deepEqual([early.status, early.headers.get('retry-after')], [503, '5'])
  state.page = { ...page, colours: Buffer.alloc(page.colours.length, 255) }
  assert.equal((await get('/api/display', known)).status, 503)
  state.page = page
  const display = await (await get('/api/display', known)).json()
  assert.deepEqual([display.status, display.refresh_rate], [0, 1800])
  assert.ok(display.filename.length <= 31 && !display.image_url.includes(KEY))
  assert.equal((await (await get('/api/display', known)).json()).filename, display.filename)

  state.page = { ...page, colours: greysOf(800, 480, (x) => (x < 20 ? 0 : 255)) }
  const answer = await fetch(display.image_url, { headers: { ID: MAC, 'Access-Token': api_key } })
  assert.equal(answer.headers.get('content-type'), 'image/png')
  const { width, height, bits, at } = readPng(Buffer.from(await answer.arrayBuffer()))
  assert.deepEqual([width, height, bits], [800, 480, 1])
  assert.deepEqual([at(9, 479), at(10, 0)], [0, 1], 'the picture that belongs to the name, not a newer one')
  assert.notEqual((await (await get('/api/display', known)).json()).filename, display.filename)

  const log = (body: string, key = KEY) => fetch(`${url}/api/log`, { method: 'POST', headers: { ID: MAC, 'Access-Token': key }, body })
  assert.equal((await log(JSON.stringify({ logs: [{ message: `WiFi\nlost ${KEY}` }] }))).status, 200)
  assert.equal((await log('{"logs":[')).status, 200)
  assert.equal((await log('x'.repeat(100_001))).status, 413)
  assert.equal((await log('{}', 'cd'.repeat(32))).status, 404)
  assert.ok(said.includes('hall: The device writes: "WiFi\\nlost ..."'))
  assert.equal(pictures.seen('hall')?.volts, 4.05)
  assert.ok(Date.now() - pictures.seen('hall')!.at.getTime() < 5000)
  assert.deepEqual(battery.state().battery, { power: 'battery', percent: 90 })
  await get('/api/display', { ...known, 'Battery-Charging': '1' })
  assert.equal(battery.state().battery?.power, 'charging')
  assert.ok(!said.join().includes(KEY))
})

test('the key is given to the right device, and only until it is used', async (t) => {
  const { said, get } = await open(t)
  for (const headers of [{}, { ID: 'x' }, { ID: '94:A9:90:00:00:02' }]) assert.equal((await get('/api/setup', headers)).status, 404)
  assert.deepEqual(said, ['server: A device wants to be set up. If it is yours, add "mac": "94:A9:90:00:00:02" to its screen'])
  for (const id of [MAC, MAC.toLowerCase()]) assert.equal((await get('/api/setup', { ID: id })).status, 200)
  for (const key of ['', 'ab', 'cd'.repeat(32), `${KEY}00`]) assert.equal((await get('/api/display', { ID: MAC, 'Access-Token': key })).status, 404)
  assert.equal((await get('/api/setup', { ID: MAC })).status, 200)
  await get('/api/display', { 'Access-Token': KEY })
  assert.equal((await get('/api/setup', { ID: MAC })).status, 404)
})

test('a key that was used stays used after a restart, and a new key is given once more', async (t) => {
  let all: readonly string[] = []
  const start = (more = {}) => open(t, more, { all, keep: async (now) => { all = now } })
  await (await start()).get('/api/display', { 'Access-Token': KEY })
  const { said, get } = await start()
  assert.equal((await get('/api/setup', { ID: MAC })).status, 404)
  assert.match(said.join(), /give its screen a new key/)
  assert.ok(all.length === 1 && !all[0].includes(KEY))
  const again = await start({ key: Buffer.from('cd'.repeat(32), 'hex') })
  assert.equal((await again.get('/api/setup', { ID: MAC })).status, 200)
})

test('anything else gets the picture with the key in its address', async (t) => {
  const { state, pictures, get } = await open(t, { mac: null })
  const answer = await get(`/screens/hall/picture.png?key=${KEY}`)
  assert.deepEqual([answer.status, answer.headers.get('refresh')], [200, '1800'])
  assert.deepEqual(readPng(Buffer.from(await answer.arrayBuffer())).width, 800)
  assert.equal(pictures.seen('hall')?.volts, null)
  for (const path of ['/screens/hall/picture.png', `/screens/hall/picture.png?key=${'cd'.repeat(32)}`, `/screens/other/picture.png?key=${KEY}`, `/screens/hall/chip.png?key=${KEY}`]) assert.equal((await get(path)).status, 404)
  state.page = null
  assert.equal((await get(`/screens/hall/picture.png?key=${KEY}`)).status, 503)
  state.page = { colours: Buffer.alloc(800 * 480 * 4, 255), isFresh: false }
  assert.equal((await get(`/screens/hall/picture.png?key=${KEY}`)).status, 200, 'a page may be white on purpose')
})

test('shades are rounded to the nearest one and never mixed', () => {
  const greys = Array.from({ length: 256 }, (_, i) => i)
  for (const shades of [2, 4, 16] as const) {
    const { bits, pixels } = inShades({ width: 256, height: 1, shades }, 0, colour(greys))
    const found = greys.map((x) => pixels[x * bits >> 3] >> 8 - bits - (x * bits & 7) & shades - 1)
    assert.deepEqual(found, greys.map((grey) => Math.round(grey * (shades - 1) / 255)))
  }
})

test('a turned page is turned clockwise', () => {
  const page = greysOf(16, 8, (x, y) => (x === 0 && y === 0 ? 0 : x === 15 && y === 0 ? 85 : 255))
  const corners = { 0: [16, 8, [0, 0], [15, 0]], 90: [8, 16, [7, 0], [7, 15]], 180: [16, 8, [15, 7], [0, 7]], 270: [8, 16, [0, 15], [0, 0]] } as const
  for (const [turn, [width, height, first, second]] of Object.entries(corners)) {
    const { size, pixels } = inShades({ width: 16, height: 8, shades: 4 }, Number(turn) as Turn, page)
    assert.deepEqual(size, { width, height })
    const at = ([x, y]: readonly [number, number]) => pixels[(y * width + x) >> 2] >> 6 - (x & 3) * 2 & 3
    assert.deepEqual([at(first), at(second)], [0, 1], `turned by ${turn}`)
    assert.equal(pixels.reduce((sum, byte) => sum + [6, 4, 2, 0].filter((by) => (byte >> by & 3) !== 3).length, 0), 2)
  }
})

test('a browser gets to its picture with a short address, and a device that nobody knows is remembered', async (t) => {
  const { pictures, get } = await open(t, { mac: null })
  const path = pictures.invite('hall')
  assert.equal(pictures.invite('hall'), path)
  const answer = await get(path.toUpperCase())
  assert.deepEqual([answer.status, answer.headers.get('content-type'), new URL(answer.url).pathname], [200, 'image/png', '/screens/hall/picture.png'])
  assert.equal((await get('/aaaaaa')).status, 404)
  await get('/api/setup', { ID: MAC })
  await get('/api/setup', { ID: 'nonsense' })
  assert.deepEqual(pictures.strangers(), [MAC])
  pictures.take('hall')
  assert.equal((await get(path)).status, 404)
})

test('a browser with touch gets a page that takes a press on this screen, and only with its key', async (t) => {
  const presses: object[] = []
  const { state, page, pictures, url, get } = await open(t, { mac: null, turn: 90, panel: { ...panels.trmnl, touch: 'one' }, press: async (at) => { presses.push(at); state.page = { ...page, colours: greysOf(800, 480, (x) => (x < 50 ? 0 : 255)) } } })
  const html = { accept: 'text/html,*/*' }
  const answer = await get(pictures.invite('hall'), html)
  assert.deepEqual([answer.status, new URL(answer.url).pathname, answer.headers.get('refresh')], [200, '/screens/hall/glass', '1800'])
  assert.equal(new URL((await get(`/screens/hall/picture.png?key=${KEY}`, html)).url).pathname, '/screens/hall/glass')
  const { width, height } = readPng(Buffer.from(await (await get(`/screens/hall/picture.png?key=${KEY}`)).arrayBuffer()))
  assert.deepEqual([width, height], [480, 800], 'as it lies on the glass')
  const press = (query: string) => fetch(`${url}/screens/hall/press?${query}`, { method: 'POST' })
  const pressed = await press(`key=${KEY}&x=479&y=799`)
  assert.equal(pressed.status, 200)
  assert.equal(readPng(Buffer.from(await (await get(`/screens/hall/picture.png?key=${KEY}&name=${await pressed.text()}`)).arrayBuffer())).at(200, 30), 0, 'the new one')
  assert.deepEqual(await Promise.all([`key=${KEY}&x=480&y=0`, `key=${KEY}&x=0`, `key=${KEY}&x=-1&y=0`, `key=${'cd'.repeat(32)}&x=1&y=1`, 'x=1&y=1'].map(async (query) => (await press(query)).status)), [400, 400, 400, 404, 404])
  assert.deepEqual(presses, [{ x: 479, y: 799 }])
})

test('a screen that gets another shape was still seen, and one with another key was not', async (t) => {
  const { pictures, get } = await open(t)
  await get(`/screens/hall/picture.png?key=${KEY}`)
  const seen = pictures.seen('hall')
  assert.ok(seen)
  const again = (key: string) => { pictures.take('hall'); pictures.put({ id: 'hall', key: Buffer.from(key, 'hex'), panel: panels.trmnl, every: 30, turn: 180, mac: null, battery: openMeter(), capture: async () => null, press: async () => {} }) }
  again(KEY)
  assert.deepEqual(pictures.seen('hall')?.at, seen.at)
  again('cd'.repeat(32))
  assert.equal(pictures.seen('hall'), null)
})

test('without touch a press goes nowhere, and the page leads back to the picture', async (t) => {
  const { url, get } = await open(t, { mac: null, press: async () => assert.fail('It was pressed.') })
  assert.equal(new URL((await get(`/screens/hall/glass?key=${KEY}`, { accept: 'text/html' })).url).pathname, '/screens/hall/picture.png')
  assert.equal((await fetch(`${url}/screens/hall/press?key=${KEY}&x=1&y=1`, { method: 'POST' })).status, 400)
})
