/** Runs the server in Electron with a pretend screen that is a real browser page. All of it takes over six minutes: `electron test/live.ts first` and `second` are the two halves. */
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto'
import { createSocket } from 'node:dgram'
import { once } from 'node:events'
import { cpSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect, createServer as createListener } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { BrowserWindow, app, nativeImage, session, webContents } from 'electron'
import type { WebContents } from 'electron'
import { WebSocket } from 'ws'
import './temp.ts'
import { seal } from '../../firmware/sign.ts'
import { GREYS } from '@elsmr/aplat-kit/picture.js'
import { blank, cutOut, paste, pasteColours } from '../src/areas.ts'
import { panels } from '@elsmr/aplat-dashboard/panel'
import { ANSWERS, SETS, USUAL } from '../src/gestures.ts'
import { macOf, ticksMessage } from '../src/protocol.ts'
import { serve } from '../src/server.ts'
import { readSettings } from '../src/settings.ts'
import { isNight } from '../src/speaker.ts'
import { freePort } from './port.ts'
import { pretendGit } from '../../packages/aplat-dashboard/test/pretend-git.ts'
import { TOKEN, pretendHome } from './pretend-home.ts'
import { MCP_KEY, pretendMcp } from './pretend-mcp.ts'
import { KEY, pretendNorish, uuid } from './pretend-norish.ts'

const [PORT, PAGES, LATER, LATEST] = [await freePort(), await freePort(), await freePort(), await freePort()]
const PANEL = panels['reterminal-e1003']
const { width: WIDTH, height: HEIGHT } = PANEL
const WHOLE = { x: 0, y: 0, width: WIDTH, height: HEIGHT }

const TOUCHED = `<body style="margin:0;height:1404px;overflow:hidden;background:#fff;touch-action:none"><img draggable="true" width="900" height="900" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E"><script>
  events = []
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'keydown']) addEventListener(type, (event) => {
    events.push(type === 'keydown' ? event.key : [type, event.clientX, event.clientY, event.buttons].join(' '))
    if (type === 'pointermove') document.body.style.background = '#' + (event.clientX % 2 ? '000' : 'fff')
  })
</script>`
const STORM = `<body style="margin:0;overflow:hidden;background:#fff;font:40px serif"><script>
  const any = (n) => Math.floor(Math.random() * n)
  storm = true
  for (let i = 0; i < 60; i++) document.body.append(document.createElement('div'))
  const change = () => {
    for (let i = 0; i < 6; i++) {
      const box = document.querySelectorAll('div')[any(60)]
      box.textContent = any(2) ? 'storm ' + any(1000) : ''
      box.style = 'position:absolute;left:' + any(1800) + 'px;top:' + any(1380) + 'px;width:' + any(500) + 'px;height:' + any(300) + 'px;color:#888;background:' + ['#000', '#fff', '#777', '#999', 'linear-gradient(#000, #fff)'][any(5)]
    }
    if (storm) requestAnimationFrame(change)
  }
  change()
</script>`
const SHADOW = `<body style="margin:0;background:#fff;touch-action:none"><div></div><img src="/never" width="1" height="1"><script>
  events = []
  document.querySelector('div').attachShadow({ mode: 'open' }).innerHTML = '<p>picture</p><img draggable="true" width="900" height="900" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E">'
  for (const type of ['pointerup', 'pointercancel', 'keydown', 'click']) addEventListener(type, ({ key, target }) => events.push(key ?? type + (target === document.documentElement ? ' outside' : '')))
  addEventListener('fingers', ({ detail }) => events.push('fingers ' + detail.phase))
  addEventListener('gesture', ({ detail }) => events.push([detail.direction, String(detail.edge), detail.fingers].join(' ')))
</script>`
const ESCAPE = `<body style="background:#fff"><script>
  tried = (async () => {
    const opened = window.open('/storm')
    const permission = await Notification.requestPermission()
    alert('not shown')
    setTimeout(() => { location = 'http://localhost:${PAGES}/storm' })
    return { opened: opened !== null, permission, node: typeof require + typeof process }
  })()
</script>`

let isDown = true
const pages = createServer(({ url }, response) => {
  if (url === '/never') return
  if (url === '/away') return response.writeHead(302, { location: `http://localhost:${PAGES}/storm` }).end()
  if (url === '/down' && isDown) return response.writeHead(502).end('down')
  response.writeHead(200, { 'content-type': 'text/html' }).end({ '/touched': TOUCHED, '/escape': ESCAPE, '/shadow': SHADOW }[url!] ?? STORM)
})

const until = async (what: string, isTrue: () => unknown, most = 10_000) => {
  const end = performance.now() + most
  while (!await isTrue()) {
    assert.ok(performance.now() < end, `waited too long: ${what}`)
    await wait(50)
  }
}

const truth = async (page: WebContents) => pasteColours(PANEL, blank(PANEL), WHOLE, (await page.capturePage()).toBitmap())
/** Black and white, once the ink is at rest. */
const canvasOf = async (window: BrowserWindow) => {
  const bits: string = await window.webContents.executeJavaScript(`(async () => {
    while (Number(document.querySelector('canvas').dataset.moving)) await new Promise((resolve) => setTimeout(resolve, 5))
    const pixels = new Uint32Array(ink.getImageData(0, 0, ${WIDTH}, ${HEIGHT}).data.buffer)
    const bits = new Uint8Array(pixels.length / 8)
    pixels.forEach((pixel, i) => { if ((pixel & 0xff) > 112) bits[i >> 3] |= 0x80 >> (i & 7) })
    return bits.toBase64()
  })()`.replace('ink.getImageData', `document.querySelector('canvas').getContext('2d').getImageData`))
  return Buffer.from(bits, 'base64')
}
const isSame = async (window: BrowserWindow, page: WebContents) => (await canvasOf(window)).equals(await truth(page))

/** Connects like a real screen that is always done at once. Resolves with the kinds of the messages that came back before `after` ms or the end. */
const knock = (id: string, key: Buffer, options = {}, after = 700, last = 0, kinds: number[] = [], { says = [], speaks = 3, firmware = '', port = PORT, hears = () => [] }: { says?: readonly number[][], speaks?: number, firmware?: string, port?: number, hears?: (data: Buffer) => readonly Buffer[] } = {}) => new Promise<{ kinds: number[], isOpen: boolean, session: number }>((resolve) => {
  let session = 0
  const socket = new WebSocket(`ws://127.0.0.1:${port}/screen`, options)
  const end = () => { resolve({ kinds, isOpen: socket.readyState === socket.OPEN, session }); socket.terminate() }
  socket.on('error', () => {})
  socket.on('close', end)
  socket.on('message', (data: Buffer) => {
    kinds.push(data[0])
    if (data[0] === 3) {
      session = data.readUInt32LE(1)
      for (const one of says) socket.send(Buffer.from(one))
    }
    for (const one of hears(data)) socket.send(one)
    if (data[0] === 4 || data[0] === 11) socket.send(Buffer.concat([Buffer.of(5), data.subarray(1, 5)]))
    if (data[0] !== 1) return
    const known = Buffer.alloc(4)
    known.writeUInt32LE(last)
    const nonce = randomBytes(32)
    socket.send(Buffer.concat([Buffer.of(2, speaks), known, Buffer.of(id.length), Buffer.from(id), Buffer.of(firmware.length), Buffer.from(firmware), nonce, macOf('screen', key, data.subarray(2), nonce)]))
  })
  setTimeout(end, after)
})

type Command = (path: string, body?: object, headers?: object) => Promise<{ code: number, body: any }>

const dashboards = async (command: Command, pageOf: (id: string) => WebContents, file: string, mac: string) => {
  const content = (name: string) => ({
    'dashboard.json': JSON.stringify({ name, needs: { light: { kind: 'light', can: ['dim'] }, sky: { kind: 'weather' } } }),
    'index.html': `<link rel="stylesheet" href="look.css"><body>${name}<script src="page.js"></script>`,
    'look.css': 'body { background: #fff }',
    'page.js': `shown = '${name}'; views = []; home.listen((view) => views.push(view))`,
  })
  const first = (await command('dashboards/one', { version: null, files: content('One') })).body.version
  assert.equal((await command('dashboards/two', { version: null, files: content('Two') })).code, 200)
  const inPage = async (id: string, code: string) => pageOf(id)?.mainFrame.executeJavaScript(code).catch(() => null)
  const shows = (id: string, name: string) => until(`${id} shows ${name}`, async () => await inPage(id, `typeof shown === 'string' && shown`) === name, 6000)
  const choose = (id: string, dashboard: string | null) => command(`screens/${id}`, { dashboard })
  // On a slow computer drawing takes most of the time of the server, and what counts here is how long a swap takes.
  const storm = (isOn: boolean) => Promise.all(['pretend', 'small'].map((id) => pageOf(id).mainFrame.executeJavaScript(`storm = ${isOn}; if (storm) change(); 0`)))
  await until('the pages with a storm are open', () => pageOf('pretend') && pageOf('small'))
  await storm(false)
  await Promise.all([choose('left', 'one'), choose('right', 'two')])
  await Promise.all([shows('left', 'One'), shows('right', 'Two')])
  const others = ['touched', 'escape'].map((id) => pageOf(id))
  const start = performance.now()
  assert.deepEqual((await Promise.all([choose('left', 'two'), choose('right', 'one')])).map(({ code }) => code), [200, 200])
  await Promise.all([shows('left', 'Two'), shows('right', 'One')])
  const took = Math.round(performance.now() - start)
  assert.ok(took < 2000, `${took} ms`)
  await storm(true)
  assert.deepEqual(['touched', 'escape'].map((id) => pageOf(id)), others)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).screens.slice(-2).map(({ dashboard }: { dashboard: string }) => dashboard), ['two', 'one'])
  console.log(`ok: two screens swap dashboards without a restart, in ${took} ms`)

  await until('the light arrives under the name of the dashboard', () => inPage('right', 'views.at(-1)?.things.light?.level === 50'))
  assert.deepEqual(await inPage('right', '[Object.keys(views.at(-1).things), getComputedStyle(document.body).backgroundColor]'), [['light'], 'rgb(255, 255, 255)'])
  assert.deepEqual(await inPage('left', 'views.at(-1).things'), {})
  assert.deepEqual(await inPage('left', `home.act('light', 'dim', 1).catch(({ message }) => message)`), 'This page may not do that.')
  const listed = (await command('dashboards')).body.map(({ id, needs }: { id: string, needs: { name: string, problem: string | null }[] }) => [id, needs.map(({ problem }) => problem)])
  assert.deepEqual(listed, [['one', [null, 'Not connected to a thing.']], ['two', Array(2).fill('Not connected to a thing.')]])
  console.log('ok: a dashboard sees only what the owner connected, by its own names')

  assert.equal(await inPage('right', `fetch('/api/setup', { headers: { id: '${mac}' } }).then(({ status }) => status)`), 404)
  console.log('ok: a dashboard does not get the key of a screen')

  let heard = 0
  const elsewhere = createListener((socket) => { heard++; socket.on('error', () => {}).destroy() }).listen(0)
  const calls = createSocket('udp4', () => { heard++ }).bind(0)
  await Promise.all([once(elsewhere, 'listening'), once(calls, 'listening')])
  const host = `127.0.0.1:${(elsewhere.address() as AddressInfo).port}`
  const { netLog } = session.fromPartition('screen-right:one')
  await netLog.startLogging(`${file}.log`)
  const flee = `(async () => {
    const add = (tag, more) => document.body.append(Object.assign(document.createElement(tag), more))
    add('img', { src: 'http://${host}/a' })
    add('script', { src: 'http://${host}/b' })
    add('iframe', { src: 'http://${host}/c' })
    add('link', { rel: 'preconnect', href: 'http://${host}' })
    add('link', { rel: 'stylesheet', href: 'http://${host}/d' })
    add('link', { rel: 'dns-prefetch', href: 'http://from-' + location.port + '.invalid' })
    navigator.sendBeacon('http://${host}/e', 'x')
    try { new WebSocket('ws://${host}') } catch {}
    try {
      const call = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${calls.address().port}' }, { urls: 'turn:${host}?transport=tcp', username: 'a', credential: 'b' }] })
      call.createDataChannel('x')
      await call.setLocalDescription(await call.createOffer())
    } catch {}
    const form = Object.assign(document.createElement('form'), { action: 'http://${host}/f', method: 'POST' })
    document.body.append(form)
    const failed = await Promise.all(['http://${host}/g', 'http://right.two.localhost:${PORT}/index.html', 'http://127.0.0.1:${PORT}/api/screens', 'http://localhost:${PORT}/api/screens'].map((to) => fetch(to, { mode: 'no-cors' }).then(() => 'loaded', () => 'refused')))
    form.submit()
    setTimeout(() => { location = 'http://${host}/h' }, 200)
    return failed
  })()`
  assert.deepEqual(await inPage('right', flee), Array(4).fill('refused'))
  await wait(2500)
  assert.equal(heard, 0, 'nothing leaves a dashboard')
  assert.equal(await inPage('right', 'location.href'), `http://right.one.localhost:${PORT}/`)
  await pageOf('touched').mainFrame.executeJavaScript(flee).catch(() => {})
  await until('the same page elsewhere does get out', () => heard >= 6)
  await netLog.stopLogging()
  const names = readFileSync(`${file}.log`, 'utf8')
  assert.deepEqual([PORT, PAGES].map((port) => names.includes(`from-${port}.invalid`)), [false, true], 'a dashboard looks up no name')
  elsewhere.close()
  calls.close()
  assert.deepEqual((await Promise.all([command('screens', undefined, { origin: `http://right.one.localhost:${PORT}` }), command('screens', undefined, { 'sec-fetch-site': 'cross-site' })])).map(({ code }) => code), [404, 404])
  console.log(`ok: a dashboard cannot reach another origin, a page without the policy got out ${heard} times`)

  const [before, away] = [pageOf('left'), pageOf('right')]
  await command('dashboards/one', { version: first, files: { 'page.js': `shown = 'Newer'` } })
  await shows('right', 'Newer')
  assert.ok(pageOf('left') === before && pageOf('right') !== away, 'only the screen that shows it loads again')
  console.log('ok: a save loads only the screen that shows it again')

  const { id, name, key, isOnline } = (await command('screens/left', { name: 'Hall' })).body
  assert.deepEqual([id, name, key, isOnline, pageOf('left') === before], ['left', 'Hall', undefined, false, true])
  assert.equal((await choose('left', null)).code, 200)
  await until('the url is back', () => pageOf('left')?.getURL() === `http://127.0.0.1:${PAGES}/touched`)
  console.log('ok: another name changes only the name, and without a dashboard the url is back')
}

const battery = async (command: Command, pageOf: (id: string) => WebContents, key: Buffer) => {
  const stateOf = async () => { const { volts, battery } = (await command('screens')).body.find(({ id }: { id: string }) => id === 'right'); return { volts, battery } }
  await command('dashboards/power', { version: null, files: { 'dashboard.json': '{ "name": "Power" }', 'index.html': '<body>Power<script>heard = []; air = []; home.battery.listen((one) => heard.push(one)); home.air.listen((one) => air.push(one))</script>' } })
  await command('screens/right', { dashboard: 'power' })
  await until('the page is there', () => pageOf('right')?.getURL().includes('power'))
  const inPage = (code: string) => pageOf('right').mainFrame.executeJavaScript(code)
  assert.ok((await knock('right', key)).isOpen)
  assert.deepEqual([await stateOf(), await inPage('heard')], [{ volts: null, battery: null }, []], 'a screen that does not tell')
  const { isOpen } = await knock('right', key, {}, 700, 0, [], { speaks: 4, says: [[99, 1], [255], [12, 3, 172, 15], [12, 3, 176, 15]] })
  assert.ok(isOpen, 'an unknown message is skipped')
  assert.deepEqual(await stateOf(), { volts: 4.016, battery: { power: 'charging', percent: 85 } })
  assert.deepEqual(await inPage('heard'), [{ power: 'charging', percent: 85 }], 'only a change reaches the page')
  await knock('right', key, {}, 700, 0, [], { speaks: 4, says: [[12, 0, 0, 0]] })
  assert.deepEqual([await stateOf(), await inPage('heard.at(-1)')], [{ volts: null, battery: { power: 'none', percent: null } }, { power: 'none', percent: null }])
  const isTopWhite = async () => {
    const sent = nativeImage.createFromBuffer(Buffer.from(await (await fetch(`http://127.0.0.1:${PORT}/screens/right/sent.png`)).arrayBuffer()))
    return pasteColours(PANEL, blank(PANEL), WHOLE, sent.toBitmap()).subarray(0, WIDTH / 8 * 190).every((byte) => byte === 0xff)
  }
  await inPage(`document.body.style.padding = '200px'; 0`)
  await knock('right', key, {}, 1500, 0, [], { speaks: 4, says: [[12, 1, 122, 13]] })
  assert.equal(await isTopWhite(), false, 'a low battery is said at the top')
  await inPage(`aplat.status.listen(() => document.body.append(' and how it is')); 0`)
  await knock('right', key, {}, 1500, 0, [], { speaks: 4, says: [[12, 1, 122, 13]] })
  assert.equal(await isTopWhite(), true, 'but not over a page that shows how the screen is')
  await knock('right', key, {}, 700, 0, [], { speaks: 4, says: [[12, 0, 0, 0]] })
  const kept = (millivolts: number) => [24, 1, millivolts & 255, millivolts >> 8, ...Array(12).fill(1)]
  await knock('right', key, {}, 700, 0, [], { speaks: 4, says: [kept(3856), [12, 4, 16, 15]] })
  const { body: resting } = await command('screens')
  assert.equal(resting.find(({ id }: { id: string }) => id === 'right').charger.limit, 3.856)
  assert.deepEqual(await stateOf(), { volts: 3.856, battery: { power: 'full', percent: 50 } }, 'one that rests at half is not full')
  await knock('right', key, {}, 700, 0, [], { speaks: 4, says: [kept(4208), [12, 0, 0, 0]] })
  await knock('right', key, {}, 700, 0, [], { speaks: 4, says: [[20, 102, 8, 148, 17], [20, 103, 8, 148, 17]] })
  const { body: { air, tooWarm, click } } = await command('screens/right', { tooWarm: 1.5 })
  assert.deepEqual([air, tooWarm, click], [{ celsius: 20, humidity: 49, isRoom: true }, 1.5, 0])
  assert.deepEqual(await inPage('air'), [{ celsius: 21.5, humidity: 45, isRoom: false }, { celsius: 20, humidity: 49, isRoom: true }], 'a correction reaches the page at once')
  console.log('ok: a screen tells how its battery does and the air around it, and its page hears only what changes')
}

/** The screen stays for as long as the server needs to tell the home. */
const senses = async (home: Awaited<ReturnType<typeof pretendHome>>, key: Buffer) => {
  const kinds: number[] = []
  const staying = knock('away', key, {}, 15_000, 0, kinds, { speaks: 4, says: [[12, 3, 172, 15], [20, 102, 8, 148, 17]] })
  await until('the screen is there', () => kinds.includes(3))
  const message = { title: 'Eggs', sound: 'timer', screens: ['away'] }
  const answer = await fetch(`http://127.0.0.1:${PORT}/api/messages`, { method: 'POST', body: JSON.stringify(message), headers: { authorization: `Bearer ${APP}` } })
  assert.equal(answer.status, 200)
  await until('the timer rings by day', () => kinds.includes(24) || isNight(new Date()))
  const states = () => ['temperature', 'humidity', 'battery', 'connection'].map((name) => home.sensors.get('screen-away')?.[name]?.state)
  await until('Home Assistant has what the screen measures', () => isDeepStrictEqual(states(), [21.5, 45, 85, true]), 14_000)
  await staying
  console.log('ok: a message can ring on a screen, and Home Assistant gets what the screen measures')
}

/** A page that is white until its things are there. */
const FLASHING = `<body style="background:#fff;color:#fff">Words<script>home.listen(() => { document.body.style.background = '#000' })</script>`

/** The old version of a screen gets nothing that it does not know. A whole update is in `e2e/firmware.test.ts`. */
const updates = async (command: Command, file: string, key: Buffer) => {
  const start = () => command('screens/left/update', {})
  const stateOf = async () => { const { firmware, update } = (await command('screens')).body.find(({ id }: { id: string }) => id === 'left'); return { firmware, step: update?.step, problem: update?.problem } }
  const known = [1, 3, 4, 9, 11]
  assert.match((await start()).body.problem, /no new version/)
  const body = randomBytes(40_000)
  const image = Buffer.concat([body, createHash('sha256').update(body).digest()])
  writeFileSync(`${file}.firmware`, seal(image, 2000, 'new', generateKeyPairSync('ed25519').privateKey))
  assert.match((await start()).body.problem, /offline/)

  const kinds: number[] = []
  const old = knock('left', key, {}, 900, 0, kinds, { firmware: '0.1.0' })
  await until('the old one is there', () => kinds.includes(11))
  assert.match((await start()).body.problem, /by cable once/)
  assert.ok((await old).isOpen && kinds.every((kind) => known.includes(kind)))
  assert.deepEqual(await stateOf(), { firmware: '0.1.0', step: undefined, problem: undefined })

  const wants = (at: number) => { const message = Buffer.of(15, 0, 0, 0, 0); message.writeUInt32LE(at, 1); return message }
  const most = 20_000
  /** Goes on with the parts until `most` bytes. */
  const taking = (got: Buffer[]) => (data: Buffer) => {
    if (data[0] === 13) return [wants(0)]
    if (data[0] !== 14) return []
    got.push(data.subarray(5))
    const { length } = Buffer.concat(got)
    return length < most ? [wants(length)] : []
  }
  const [got, seen] = [[] as Buffer[], [] as number[]]
  const taken = knock('left', key, {}, 900, 0, seen, { speaks: 4, firmware: 'now', hears: taking(got) })
  await until('the new one is there', () => seen.includes(3))
  assert.equal((await start()).code, 200)
  await taken
  await until('it is gone', async () => (await stateOf()).step === 'failed')
  assert.ok(image.subarray(0, most).equals(Buffer.concat(got).subarray(0, most)))
  console.log('ok: an old screen gets nothing that it does not know, and a cut connection ends an update')
}

const saves = async (command: Command, pageOf: (id: string) => WebContents, key: Buffer) => {
  const save = async (version: string | null, files: object) => (await command('dashboards/still', { version, files })).body.version
  const first = await save(null, { 'dashboard.json': '{ "name": "Still" }', 'index.html': FLASHING })
  await command('screens/right', { dashboard: 'still' })
  await until('the page is there', () => pageOf('right')?.getURL().includes('still'))
  await wait(1500)
  const kinds: number[] = []
  const screen = knock('right', key, {}, 9000, 0, kinds)
  await wait(3000)
  const count = kinds.length
  assert.ok(count > 2)
  const before = pageOf('right')
  const second = await save(first, { 'extra.txt': 'x' })
  await until('the page is loaded again', () => pageOf('right') && pageOf('right') !== before)
  await wait(2500)
  assert.deepEqual(kinds.slice(count), [], 'a save that changes nothing on the page changes nothing on the screen')
  const start = performance.now()
  await save(second, { 'index.html': '<body style="background:#fff">Words' })
  await until('a page that never asks for its things is shown too', () => kinds.length > count, 2500)
  const took = Math.round(performance.now() - start)
  await screen
  console.log(`ok: a save changes only what is different on the screen, also without things, after ${took} ms`)
}

const apps = async (command: Command, pageOf: (id: string) => WebContents, key: Buffer) => {
  const washing = await pretendMcp()
  const inPage = async (code: string): Promise<any> => pageOf('right')?.mainFrame.executeJavaScript(code).catch(() => null)
  await command('dashboards/washing', { version: null, files: {
    'package.json': JSON.stringify({ aplat: { title: 'Washing', alone: ['?kept'], connections: { 'washing-machine': { actions: ['get_washing', 'start_washing'] }, norish: { actions: ['search_recipes'] } } } }),
    'index.html': `<body>Washing<script>told = []; other = []; end = aplat.follow('washing-machine', 'get_washing', {}, (one) => told.push(one), { every: 5 }); aplat.follow('norish', 'search_recipes', {}, (one) => other.push(one)); if (location.search) aplat.call('washing-machine', 'start_washing')</script>`,
  } })
  await command('screens/right', { dashboard: 'washing' })
  await until('it hears that both are not there', () => inPage('told.length === 1 && other.length === 1'))
  assert.deepEqual(await inPage('[told[0], aplat.screen]'), [
    { answer: null, problem: '"washing-machine" is not connected.', at: null, isSample: false },
    { name: 'right', width: WIDTH, height: HEIGHT, dpi: PANEL.dpi, shades: 2, touch: true, isLive: true },
  ])
  assert.equal(await inPage('other[0].problem !== null'), true)
  const { code, body } = await command('connections', { address: washing.origin, key: MCP_KEY })
  assert.deepEqual([code, body.id], [200, 'washing-machine'])
  await until('the app is there, without loading again', () => inPage('told.length === 2 && told[1].answer.left === 40 && !told[1].isSample'))
  assert.deepEqual(await inPage(`aplat.call('washing-machine', 'start_washing', { left: 9 })`), { left: 9 })
  await until('the page sees what it changed', () => inPage('told.length === 3 && told[2].answer.left === 9'), 3000)
  assert.equal(washing.machine.starts, 1)
  const failed = await inPage(`Promise.all([aplat.call('washing-machine', 'leak'), aplat.call('ha', 'states'), aplat.call('washing-machine', 'start_washing', { x: 'x'.repeat(1e6) }), fetch('${washing.url}')].map((one) => one.then(() => 'done', ({ message }) => message)))`)
  assert.match(failed[0], /may not use "leak"/)
  assert.match(failed[1], /may not use "states"/)
  assert.deepEqual(failed.slice(2), ['This page may not do that.', 'Failed to fetch'])
  assert.deepEqual([washing.calls('leak'), washing.machine.starts], [0, 1])
  await knock('right', key, {}, 9000, 0, [], { speaks: 5, says: [[17, 1, 1, ...Array(9).fill(0)]] })
  assert.equal(washing.machine.starts, 1, 'a page that is drawn to be kept changes nothing')
  await inPage('end(); location.reload()')
  await until('it follows again after it loaded itself', () => inPage('told.length === 1 && told[0].answer.left === 9'))
  assert.equal(await pageOf('touched').mainFrame.executeJavaScript('typeof aplat'), 'undefined')
  await washing.stop()
  await until('the page hears that the app is away, and keeps the last answer', () => inPage('told.length === 2 && told[1].problem !== null && told[1].answer.left === 9'))
  console.log('ok: a page follows and calls the actions of an MCP server that it lists, and nothing else')
}

/** A page from someone else that is drawn to be kept. There a change is only pretended, so it tells what it was refused in the one thing that it may ask for real. */
const strangers = async (command: Command, key: Buffer) => {
  const home = await pretendHome()
  assert.equal((await command('connections/house', { fields: { url: home.url, token: TOKEN } })).code, 200)
  const wishes = [['lock', 'unlock', 'lock.front'], ['scene', 'turn_on', 'scene.other'], ['light', 'turn_on', 'light.lamp']]
  const host = await pretendGit()
  process.env.GIT_SSL_CAINFO = host.ca
  host.commit('ada/theirs', {
    'package.json': JSON.stringify({ aplat: { title: 'Theirs', alone: ['?kept'], connections: { ha: { actions: ['call_service', 'ask_service'] } } } }),
    'index.html': `<body>Theirs<script type="module">
      const said = await Promise.all(${JSON.stringify(wishes)}.map(([domain, service, entity_id]) => aplat.call('ha', 'call_service', { domain, service, target: { entity_id } }).then(() => 'yes', () => 'no')))
      if (location.search) aplat.call('ha', 'ask_service', { domain: 'calendar', service: 'get_events', target: { entity_id: ['calendar.' + said.join('_')] } })
    </script>`,
  })
  const { body: { id } } = await command('shared', { address: `${host.url}/ada/theirs` })
  const { mark } = (await command(`shared/${id}`)).body
  assert.equal((await command(`shared/${id}`, { name: 'theirs', mark })).code, 200)
  const heard = () => home.heard.filter(({ type }) => type === 'call_service').map(({ domain, service, target }) => `${domain}.${service} ${Object(target).entity_id}`)
  await command('screens/right', { dashboard: 'theirs' })
  await until('the light that it may change is on', () => heard().length > 0)
  assert.deepEqual(heard(), ['light.turn_on light.lamp'])
  const screen = knock('right', key, {}, 15_000, 0, [], { speaks: 5, says: [[17, 1, 1, ...Array(9).fill(0)]] })
  await until('the page is drawn to be kept', () => heard().length > 1, 15_000)
  await screen
  assert.deepEqual(heard().slice(1), ['calendar.get_events calendar.no_no_yes'])
  await home.stop()
  host.stop()
  console.log('ok: a page from someone else that is drawn to be kept is refused a lock and a scene that nobody chose')
}

/** A version that does not work never takes the place of one that does. */
const guarded = async (command: Command, pageOf: (id: string) => WebContents, file: string, key: Buffer) => {
  const APP = `import { text } from './things.js'; globalThis.shown = document.body.textContent = text`
  const content = (text: string, app = APP) => ({
    'dashboard.json': JSON.stringify({ name: 'Guarded', alone: ['?kept'], uses: { norish: ['search_recipes'] } }),
    'index.html': '<body style="background:#fff;font:200px serif;padding:200px"><script type="module" src="app.js"></script>',
    'things.js': `export const text = '${text}'`,
    'app.js': app,
  })
  const save = async (files: object) => {
    const [newest] = (await command('dashboards/guarded/versions')).body
    assert.equal((await command('dashboards/guarded', { version: newest?.version ?? null, files })).code, 200)
  }
  const find = async (all: string, id: string) => (await command(all)).body.find((one: { id: string }) => one.id === id)
  const trouble = async (): Promise<string | null> => (await find('dashboards', 'guarded')).trouble
  const shown = async () => pageOf('right')?.mainFrame.executeJavaScript('globalThis.shown').catch(() => null)
  const shows = (text: string, most = 5000) => until(`the screen shows ${text}`, async () => await shown() === text, most)
  /** What was sent to the screen, below the line at the top. */
  const glass = async () => pasteColours(PANEL, blank(PANEL), WHOLE, nativeImage.createFromBuffer(Buffer.from(await (await fetch(`http://127.0.0.1:${PORT}/screens/right/sent.png`)).arrayBuffer())).toBitmap())
  const below = (picture: Buffer) => picture.subarray(WIDTH / 8 * 100)
  const said: string[] = []
  const { log } = console
  console.log = (...text) => { said.push(text.join(' ')); log(...text) }

  await save(content('One'))
  await command('screens/right', { dashboards: ['guarded'] })
  await shows('One')
  const offered: Buffer[] = []
  /** Says of each page to keep that it has all of it. */
  const connected = () => knock('right', key, {}, 60_000, 0, [], { speaks: 5, says: [[17, 1, 1, ...Array(9).fill(0)]], hears: (data) => {
    if (data[0] !== 17) return []
    offered.push(data)
    return [Buffer.concat([Buffer.of(18), data.subarray(2, 6), Buffer.alloc(2)])]
  } })
  void connected()
  await wait(2000)
  const [page, one] = [pageOf('right'), await glass()]
  assert.ok(below(one).some((byte) => byte !== 0xff))

  await save({ 'app.js': `import { text, batteryOf } from './things.js'; globalThis.shown = document.body.textContent = text` })
  await until('it is said', trouble, 5000)
  assert.match((await trouble())!, /new version.*batteryOf.*app\.js, line 1/)
  assert.deepEqual((await find('screens', 'right')).troubles, { guarded: await trouble() })
  assert.ok(said.some((line) => line.includes('right') && line.includes('batteryOf')), 'it is in the log')
  assert.equal(pageOf('right'), page, 'the page that works goes on')
  await wait(1500)
  const signed = await glass()
  assert.ok(below(signed).equals(below(one)) && !signed.equals(one), 'the same page with a sign')
  writeFileSync(`${dirname(file)}/dashboards/guarded/things.js`, `export const text = 'Two', batteryOf = 1`)
  await shows('Two')
  assert.equal(await trouble(), null)
  await wait(1500)
  assert.ok((await glass()).subarray(0, WIDTH / 8 * 100).every((byte) => byte === 0xff), 'the sign is gone')
  console.log('ok: a version that throws does not take the place of the one that works, and a repaired file is shown at once')

  await save({ 'app.js': 'globalThis.shown = "nothing"' })
  await until('an empty page is noticed', trouble, 15_000)
  assert.match((await trouble())!, /empty/)
  assert.equal(await shown(), 'Two')
  await command('screens/right', { dashboard: null })
  await command('screens/right', { dashboard: 'guarded' })
  await until('the version that worked is opened again', async () => await trouble() && await shown() === 'Two', 20_000)

  await save({ 'app.js': `${APP}; setTimeout(() => { document.body.textContent = ''; undefined.x }, 2500)`, 'things.js': `export const text = 'Three'` })
  await shows('Three')
  await wait(1000)
  const three = await glass()
  await until('it breaks later', trouble)
  assert.ok(below(await glass()).equals(below(three)), 'the last picture stays')
  await save(content('Four', `${APP}; setTimeout(() => undefined.x, 4000)`))
  await shows('Four')
  await until('the error is in the log', () => said.at(-1)!.includes('Error in the page'))
  await wait(500)
  assert.deepEqual([await trouble(), await shown()], [null, 'Four'], 'an error that leaves the picture is no trouble')

  await save({ 'app.js': `globalThis.shown = 'Dot'; document.body.innerHTML = '<div style="width:8px;height:8px;background:#000">'` })
  await shows('Dot')
  assert.equal(await trouble(), null, 'almost white is a page too')
  await save({ 'app.js': `globalThis.shown = 'Waits'; aplat.follow('norish', 'search_recipes', {}, ({ answer }) => { if (answer) document.body.textContent = answer.length })` })
  await until('it waits for an app', async () => /waits/.test(await trouble() ?? ''), 30_000)
  assert.equal(await shown(), 'Dot')

  await save(content('Five'))
  await shows('Five')
  offered.length = 0
  const screen = connected()
  /** The size and name of the first page that it was given. */
  const first = () => offered.findLast((data) => data[1] === 1)?.subarray(2)
  await wait(1500)
  const older = first()?.toString('hex')
  await until('a page that works is kept', () => first() && first()!.toString('hex') !== older, 20_000)
  const five = first()!
  assert.ok(five.readUInt32LE() > 0)
  await save({ 'app.js': `${APP}; if (location.search) undefined.x` })
  await wait(1500)
  await until('the page to keep breaks', () => said.some((line) => /the page before stays: TypeError/.test(line)), 20_000)
  await wait(1000)
  assert.deepEqual([first()!.toString('hex'), await trouble()], [five.toString('hex'), null], 'a page that breaks does not take its place')
  await command('screens/right', { dashboard: null })
  console.log = log
  await screen
  console.log('ok: a page that stays empty, breaks later or waits for an app leaves the last picture, and is never kept')
}

/** The pages that a screen keeps, and what it gets when it comes back after it went on alone. */
const alone = async (command: Command, pageOf: (id: string) => WebContents, key: Buffer) => {
  await command('dashboards/clock', { version: null, files: {
    'dashboard.json': JSON.stringify({ name: 'Clock', alone: ['', '?page=more', '?page=more'] }),
    'index.html': `<body style="background:#fff;margin:0"><b style="position:absolute;left:300px;top:200px;font:200px monospace" data-live="clock"></b><h1 style="position:absolute;left:300px;top:900px">Page</h1><button style="position:absolute;left:300px;top:1100px;width:200px;height:90px">Café ☃</button>
      <script>const tick = () => { document.querySelector('b').textContent = new Date().toTimeString().slice(0, 5) }; tick(); setInterval(tick, 200)
      if (location.search) document.querySelector('h1').textContent = 'More'</script>`,
  } })
  await command('screens/left', { dashboard: 'clock' })
  await wait(1500)
  const glass = (below: number, name: Buffer = Buffer.alloc(8), drew: readonly number[] = []) => [...Buffer.from([17, 1, below]), ...name, drew.length / 4, ...Buffer.from(Uint16Array.from(drew).buffer)]
  const [pages, shown] = [new Map<number, { name: Buffer, bytes: Buffer }>(), [] as Buffer[]]
  /** Takes every page that is offered, 4 KB at a time. */
  const keeping = () => {
    let offer: { place: number, size: number, name: Buffer, parts: Buffer[] } = { place: 0, size: 0, name: Buffer.alloc(8), parts: [] }
    return (data: Buffer) => {
      if (data[0] === 21) shown.push(data.subarray(1))
      if (data[0] !== 17 && data[0] !== 18) return []
      if (data[0] === 17) offer = { place: data[1], size: data.readUInt32LE(2), name: data.subarray(6), parts: [] }
      if (data[0] === 18) offer.parts.push(data.subarray(5))
      const bytes = Buffer.concat(offer.parts)
      if (bytes.length === offer.size) pages.set(offer.place, { name: offer.name, bytes })
      const wants = Buffer.alloc(7)
      wants.writeUInt8(18, 0)
      wants.writeUInt32LE(bytes.length, 1)
      wants.writeUInt16LE(Math.min(4096, offer.size - bytes.length), 5)
      return [wants]
    }
  }
  const back = async (last: number, says: number[][], after = 900) => {
    const pictures: Buffer[] = []
    const keep = keeping()
    const { kinds, session, isOpen } = await knock('left', key, {}, after, last, [], { speaks: 6, says, hears: (data) => {
      if (data[0] === 4 || data[0] === 11) pictures.push(data)
      return keep(data)
    } })
    assert.ok(isOpen)
    return { kinds, session, pictures: pictures.map((data) => [data[0], ...[5, 7, 9, 11].map((at) => data.readUInt16LE(at)), data[13]]) }
  }
  assert.deepEqual((await back(0, [])).kinds, [1, 3, 29], 'nothing is drawn before the screen says what is there')
  // A minute that passes before the screen has the clock is one more picture, also one that just passed and is not drawn yet.
  while (new Date().getSeconds() > 40 || new Date().getSeconds() < 3) await wait(500)
  const { session, pictures } = await back(0, [glass(1)], 16_000)
  assert.deepEqual(pictures.map(([kind]) => kind), [...Array(11).fill(4), 11])
  const isOf = (place: number) => pages.get(place)!.name.equals(createHash('sha256').update(pages.get(place)!.bytes).digest().subarray(0, 8))
  assert.deepEqual([...pages.keys()].toSorted(), [0, 1, 2, 3])
  assert.deepEqual([isOf(0), isOf(1), isOf(2), pages.get(3)!.bytes.length], [true, true, true, 0], 'the same page twice is kept once')
  assert.ok(shown.at(-1)!.equals(pages.get(0)!.name), 'the clock on the glass goes on too')
  assert.ok(pages.get(0)!.bytes.length < pages.get(1)!.bytes.length)
  for (const place of [0, 1]) assert.ok(pages.get(place)!.bytes.toString('latin1').endsWith('Cafe did not work'), 'what to say when the button does nothing')

  const clock = [272, 192, 640, 256]
  assert.deepEqual((await back(session, [glass(0, undefined, clock)])).pictures, [[4, ...clock, 0]], 'only what the screen drew itself')
  const turned = await back(0, [glass(2, pages.get(1)!.name, clock)])
  assert.deepEqual(turned.pictures, [[4, ...clock, 0]], 'a page that it kept is known')
  const unknown = await back(0, [glass(2, Buffer.alloc(8, 1), clock)])
  assert.deepEqual([unknown.pictures.length, unknown.pictures.at(-1)], [12, [11, 0, 0, WIDTH, HEIGHT, 0]], 'one that nobody knows is replaced without a flash')
  await command('dashboards/plain', { version: null, files: { 'dashboard.json': '{ "name": "Plain" }', 'index.html': '<body style="background:#fff">Plain' } })
  await command('screens/left', { dashboards: ['clock', 'plain'] })
  const names = () => [1, 2, 3].map((place) => pages.get(place)!.name.toString('hex'))
  const [first, more] = names()
  await back(0, [glass(1)], 12_000)
  assert.deepEqual(names().slice(0, 2), [first, more])
  const plain = pages.get(3)!
  assert.ok(plain.bytes.length > 0, 'the other dashboard is kept too')
  await back(0, [glass(2, plain.name)], 9000)
  assert.equal((await command('screens')).body.find(({ id }: { id: string }) => id === 'left').dashboard, 'plain', 'who turned while it was alone stays there')
  assert.deepEqual(names(), [plain.name.toString('hex'), first, more], 'what is on the glass is in front')
  await command('dashboards/counting', { version: null, files: {
    'dashboard.json': JSON.stringify({ name: 'Counting' }),
    'index.html': `<body style="background:#fff;margin:0"><b style="position:absolute;left:300px;top:200px;font:200px monospace" data-live="countdown"></b><p style="position:absolute;left:300px;top:900px;font-size:80px"></p>
      <script>let end = Math.floor(Date.now() / 1000) * 1000 + 3000_000
      const clock = document.querySelector('b')
      clock.dataset.end = new Date(end).toISOString()
      const tick = () => { const left = Math.ceil((end - Date.now()) / 1000); clock.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') }
      tick()
      setInterval(tick, 100)</script>`,
  } })
  await command('screens/left', { dashboard: 'counting' })
  await wait(1500)
  const inPage = (code: string) => pageOf('left').mainFrame.executeJavaScript(code)
  const heard: { kind: number, runs: boolean, at: number, y: number }[] = []
  const keep = keeping()
  const last = (runs: boolean) => heard.findLast((one) => one.kind === 21)?.runs === runs
  const watching = knock('left', key, {}, 35_000, 0, [], { speaks: 6, says: [glass(1)], hears: (data) => {
    if ([4, 11, 21].includes(data[0])) heard.push({ kind: data[0], runs: data[0] === 21 && data.some((byte, i) => i > 0 && byte !== 0), at: performance.now(), y: data[0] === 4 ? data.readUInt16LE(7) : -1 })
    return keep(data)
  } })
  await until('the screen draws the digits', () => last(true), 25_000)
  const from = heard.length
  await wait(3500)
  assert.deepEqual(heard.slice(from), [], 'three seconds pass and nothing is sent')
  await inPage("document.querySelector('p').textContent = 'Something else'; 0")
  await until('the rest of the page still changes', () => heard.length > from)
  assert.ok(heard.slice(from).every(({ kind, y }) => kind === 4 && y > 800), 'without the digits')
  /** The screen can have the new ones a moment later, so this looks at all that came. */
  const takenBack = (since: number) => heard.slice(since).some(({ kind, runs }) => kind === 21 && !runs)
  const before = heard.length
  await inPage("end += 60_000; clock.dataset.end = new Date(end).toISOString(); 0")
  await until('the server sees at once that the same place counts something else', () => takenBack(before))
  await until('the screen goes on with that', () => last(true))
  const beforeBlack = heard.length
  await inPage("document.body.style.background = '#000'; document.body.style.color = '#fff'; 0")
  await until('the server takes the digits back', () => takenBack(beforeBlack))
  await until('and draws them itself', () => heard.slice(beforeBlack).some(({ kind, y }) => kind === 4 && y < 500))
  await until('until the screen has the new ones', () => last(true))
  await watching
  console.log('ok: a connected screen draws the digits itself, and the server does when something around them changes')
  console.log('ok: a screen keeps its pages and their clock, and after it was alone it gets only what is needed, without a flash')
}

/** Three dashboards on the pretend screen, the first with three pages of its own. The last of those is black. */
const several = async (command: Command, pageOf: (id: string) => WebContents, window: BrowserWindow, smallKey: string) => {
  const files = (name: string, count: number) => ({
    'dashboard.json': JSON.stringify({ name }),
    'index.html': `<body style="margin:0;font:400px serif"><script>
      heard = []
      const show = (to) => { document.body.style.background = to === 2 ? '#000' : '#fff'; document.body.textContent = shown = '${name} ' + to; ${count > 1 ? `aplat.pages(${count}, to, show)` : ''} }
      show(0)
      addEventListener('gesture', ({ detail }) => heard.push(detail.direction))
      addEventListener('keydown', ({ key }) => heard.push(key))
    </script>`,
  })
  for (const [name, count] of [['first', 3], ['second', 1], ['third', 1]] as const) await command(`dashboards/${name}`, { version: null, files: files(name, count) })
  const inPage = (code: string, id = 'pretend') => pageOf(id)?.mainFrame.executeJavaScript(code).catch(() => null)
  const shows = (wanted: string, id?: string) => until(`it shows ${wanted}`, async () => await inPage(`typeof shown === 'string' && shown`, id) === wanted)
  const looks = () => window.webContents.executeJavaScript(`document.querySelector('canvas').dataset.looks`)
  const press = (keyCode: string) => window.webContents.sendInputEvent({ type: 'keyDown', keyCode })
  const swipe = (by: number) => fetch(`http://127.0.0.1:${PORT}/screens/pretend/touch`, { method: 'POST', body: JSON.stringify([
    ...[0, 1, 2, 3, 4].map((i) => ({ ms: 25, fingers: [0, 1].map((id) => ({ id, x: 900 + id * 180 + i * by, y: 700, size: 20 })) })), { ms: 20, fingers: [] },
  ]) })
  /** All but the dots. */
  const isInk = async () => {
    const [ink, page] = [await canvasOf(window), await truth(pageOf('pretend'))]
    const dots = { x: 840, y: 1339, width: 192, height: 41 }
    return !ink.equals(page) && paste(PANEL, ink, dots, cutOut(PANEL, page, dots)).equals(page)
  }
  const listOf = async () => (({ dashboard, dashboards }) => [dashboard, dashboards])((await command('screens')).body.find(({ id }: { id: string }) => id === 'pretend'))

  await command('screens/pretend', { dashboards: ['first', 'second', 'third'] })
  await shows('first 0')
  await until('the ink is the page, with dots', isInk)
  for (const [key, wanted] of [['Right', 'first 1'], ['Right', 'first 2'], ['Right', 'second 0'], ['Left', 'first 2'], ['Right', 'second 0'], ['Right', 'third 0']]) {
    press(key)
    await shows(wanted)
    await until(`${wanted} is on the ink`, isInk)
    await wait(1200)
  }
  const before = await looks()
  await swipe(-60)
  await shows('first 0')
  await until('the first is on the ink', isInk)
  await wait(1500)
  assert.equal(await looks(), before, 'the black page that it had before was never seen')
  assert.deepEqual(await inPage('heard'), [])
  await inPage(`addEventListener('fingers', ({ detail }) => heard.push(detail.phase)); 0`)
  await fetch(`http://127.0.0.1:${PORT}/screens/pretend/touch`, { method: 'POST', body: JSON.stringify([...[0, 1, 2].map((i) => ({ ms: 20, fingers: [0, 1].map((id) => ({ id, x: 900 + id * 180 + i * 28, y: 700, size: 20 })) })), { ms: 10, fingers: [] }]) })
  await shows('third 0')
  press('Right')
  await shows('first 0')
  assert.deepEqual(await inPage('heard'), ['start', 'end'], 'a page that is left hears that the fingers are gone')
  press('Left')
  await shows('third 0')
  assert.deepEqual(await listOf(), ['third', ['first', 'second', 'third']])

  await command('screens/pretend', { dashboards: ['third', 'first'] })
  assert.deepEqual([await inPage('shown'), await listOf()], ['third 0', ['third', ['third', 'first']]])
  await command('screens/pretend', { dashboards: ['first'] })
  await shows('first 0')
  press('Left')
  await shows('first 2')
  await command('screens/pretend', { dashboard: 'second' })
  await shows('second 0')
  assert.deepEqual(await listOf(), ['second', ['first', 'second']])

  const minute = new Date().toTimeString().slice(0, 5)
  await command('screens/small', { dashboards: ['second', 'third'], dashboard: 'second' })
  await shows('second 0', 'small')
  await command('screens/small', { turns: { from: { third: minute } } })
  const fetched = () => fetch(`http://127.0.0.1:${PORT}/screens/small/picture.png?key=${smallKey}`)
  await until('a picture', async () => (await fetched()).status === 200)
  assert.equal(await inPage('shown', 'small'), 'second 0', 'who chose after that time keeps it')
  for (const id of ['small', 'pretend']) await command(`screens/${id}`, { dashboard: null })
  await until('the url is back', () => pageOf('pretend')?.getURL().endsWith('/storm'))
  await inPage('storm = false; 0')
  console.log('ok: the buttons and a swipe turn the pages of a dashboard and then the next dashboard, and never show another page between')
}

/** Three fingers up and a tap of two, on dashboards that know nothing of them. */
const fingers = async (command: Command, pageOf: (id: string) => WebContents, window: BrowserWindow) => {
  const plain = `<body style="margin:0;background:#fff;font:200px serif">Start`
  const many = `<body style="margin:0;background:#fff;font:200px serif"><p></p><button data-hold="lamp" style="position:absolute;left:300px;top:600px;width:300px;height:300px">Lamp</button>
    <button style="position:absolute;left:1300px;top:600px;width:300px;height:300px">Plain</button>
    <div role="slider" data-hold="slider" style="position:absolute;left:900px;top:600px;width:300px;height:300px;background:#000"></div><input style="position:absolute;left:300px;top:300px;width:600px;height:100px"><script>
    heard = []
    const show = (to) => { document.querySelector('p').textContent = shown = 'many ' + to; aplat.pages(2, to, show) }
    show(1)
    addEventListener('hold', ({ detail }) => heard.push('hold ' + detail))
    addEventListener('click', () => heard.push('click'))
    addEventListener('gesture', (event) => { heard.push(event.detail.direction + ' ' + event.detail.fingers); if (event.detail.direction === 'down') document.querySelector('p').textContent += '!'; if (globalThis.isMine) event.preventDefault() })
  </script>`
  for (const [name, html] of [['start', plain], ['many', many]]) await command(`dashboards/${name}`, { version: null, files: { 'dashboard.json': JSON.stringify({ name }), 'index.html': html } })
  const inPage = (code: string) => pageOf('pretend')?.mainFrame.executeJavaScript(code).catch(() => null)
  const touch = (steps: { ms: number, fingers: object[] }[]) => fetch(`http://127.0.0.1:${PORT}/screens/pretend/touch`, { method: 'POST', body: JSON.stringify(steps) })
  const hand = (count: number, x: number, y: number) => Array.from({ length: count }, (_, id) => ({ id, x: x + id * 180, y, size: 20 }))
  const up = (from: number) => touch([...[0, 1, 2, 3, 4].map((i) => ({ ms: 25, fingers: hand(3, 700, from - i * 50) })), { ms: 20, fingers: [] }])
  const tapOfTwo = (x: number, y: number) => touch([{ ms: 0, fingers: hand(1, x, y) }, { ms: 30, fingers: hand(2, x, y) }, { ms: 60, fingers: [] }])
  /** What the buzzer would have played since the last time, by name, and how long after the finger. */
  const sounds = async (since = 0) => {
    await wait(350)
    const all: string = await window.webContents.executeJavaScript(`(() => { const { dataset } = document.querySelector('canvas'); const all = dataset.heard ?? ''; dataset.heard = ''; return all })()`)
    return all.trim().split(' ').filter(Boolean).map((one) => one.split('@')).map(([hex, at]) => ({ name: ANSWERS.find((what) => ticksMessage(USUAL[what]).toString('hex') === hex), ms: Number(at) - since }))
  }
  const namesOf = (all: Awaited<ReturnType<typeof sounds>>) => (isNight(new Date()) ? null : all.map(({ name }) => name))
  const expected = (...names: string[]) => (isNight(new Date()) ? null : names)
  const shownNow = async () => (await command('screens')).body.find(({ id }: { id: string }) => id === 'pretend').dashboard
  await command('screens/pretend', { dashboards: ['many', 'start'], dashboard: 'many', click: 1 })
  await until('the page is there', async () => await inPage('shown') === 'many 1')
  await wait(1500)

  await inPage('heard = []; 0')
  await tapOfTwo(350, 700)
  assert.deepEqual([namesOf(await sounds()), await inPage('heard.splice(0)')], [expected('hold'), ['hold lamp']], 'a tap of two fingers')
  const landed = Date.now()
  await touch([{ ms: 0, fingers: hand(1, 350, 700) }])
  await wait(900)
  const whileThere = await sounds(landed)
  await touch([{ ms: 0, fingers: [] }])
  assert.deepEqual([namesOf(whileThere), namesOf(await sounds()), await inPage('heard.splice(0)')], [expected('hold'), expected(), ['hold lamp']], 'one that stays is heard while it is there, and lifting is nothing')
  console.log(`holding is heard ${whileThere[0]?.ms} ms after the finger landed`)
  await tapOfTwo(950, 700)
  await wait(300)
  await tapOfTwo(1500, 1200)
  await wait(300)
  await tapOfTwo(1350, 700)
  await wait(300)
  assert.deepEqual(await inPage('heard.splice(0)'), [], 'not on a slider, on nothing, or on a button that nobody can hold')
  assert.deepEqual(namesOf(await sounds()), expected())
  const swipe = async (across: number, down: number) => {
    await touch([{ ms: 0, fingers: hand(2, 900, 700) }, { ms: 50, fingers: hand(2, 900 + across / 2, 700 + down / 2) }])
    const since = Date.now()
    await touch([{ ms: 0, fingers: hand(2, 900 + across, 700 + down) }, { ms: 50, fingers: [] }])
    return sounds(since)
  }
  const [answered, silent] = [await swipe(0, 200), await swipe(0, -200)]
  assert.deepEqual([namesOf(answered), namesOf(silent)], [expected('down'), expected()], 'only one that the page draws something for')
  const turned = await swipe(200, 0)
  assert.deepEqual(namesOf(turned), expected('right'))
  console.log(`a sound comes ${turned[0]?.ms} ms after the finger when the server turns, and ${answered[0]?.ms} ms when the page draws`)
  assert.equal(await inPage('shown'), 'many 0')
  await inPage('show(1); heard = []; 0')
  await wait(1500)

  await inPage('isMine = true; 0')
  await up(700)
  await wait(500)
  assert.deepEqual([await inPage('shown'), await inPage('heard.splice(0)')], ['many 1', ['up 3']], 'a page keeps it for itself')
  await sounds()
  await inPage('isMine = false; 0')
  await touch([{ ms: 0, fingers: hand(1, 400, 350) }, { ms: 40, fingers: [] }])
  await until('the keyboard is there', () => inPage(`document.activeElement.matches('input')`))
  await wait(800)
  await up(1300)
  await until('its first page shows', async () => await inPage('shown') === 'many 0')
  assert.equal(await inPage(`document.activeElement.matches('input')`), false, 'the keyboard is gone')
  assert.deepEqual(namesOf(await sounds()), expected('home'), 'one sound for the hand')

  await command('screens/pretend', { dashboards: ['start', 'many'], dashboard: 'many' })
  await wait(1500)
  await up(900)
  await until('the first dashboard shows', async () => await shownNow() === 'start')
  await until('its page is on the ink', async () => { const [ink, page] = [await canvasOf(window), await truth(pageOf('pretend'))]; const dots = { x: 840, y: 1339, width: 192, height: 41 }; return paste(PANEL, ink, dots, cutOut(PANEL, page, dots)).equals(page) })

  await command('screens/pretend', { pinch: true, dashboard: 'many' })
  await wait(1500)
  const ring = (mm: number) => [0, 1, 2, 3].map((id) => ({ id, x: Math.round(900 + Math.cos(id * Math.PI / 2) * mm * 9), y: Math.round(700 + Math.sin(id * Math.PI / 2) * mm * 9), size: 20 }))
  await touch([...[45, 40, 34, 28, 22].map((mm) => ({ ms: 30, fingers: ring(mm) })), { ms: 20, fingers: [] }])
  await until('a pinch goes there too', async () => await shownNow() === 'start')
  assert.deepEqual(namesOf(await sounds())?.slice(-1), expected('home')?.slice(-1))
  assert.equal((await command('screens/pretend/sounds', { set: 9 })).code, 400)
  assert.deepEqual((await command('screens/pretend/sounds', { set: SETS.indexOf(USUAL) + 1, name: 'turn' })).body, { plays: ['turn'] })
  assert.deepEqual((await sounds()).map(({ name }) => name), ['turn'], 'for somebody who listens, also at night')
  await command('screens/pretend', { pinch: null, click: 0, dashboard: null })
  await until('the url is back', () => pageOf('pretend')?.getURL().endsWith('/storm'))
  await inPage('storm = false; 0')
  console.log('ok: three fingers up go Home from everywhere, a tap of two is a hold, and a pinch only where it is allowed')
}

/** A photo on the pretend screen turns grey when it rests, and nothing beside it changes that. */
const photos = async (command: Command, pageOf: (id: string) => WebContents, window: BrowserWindow) => {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><linearGradient id='a'><stop/><stop offset='1' stop-color='white'/></linearGradient><rect width='400' height='400' fill='url(#a)'/></svg>`
  await command('dashboards/photo', { version: null, files: { 'dashboard.json': '{ "name": "Photo" }', 'index.html': `<body style="margin:0;background:#fff">
    <canvas style="position:absolute;left:80px;top:80px;width:400px;height:400px" data-picture="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></canvas>
    <script type="module">import { paint } from '/kit/picture.js'; await paint(document.querySelector('canvas'), aplat.screen.shades)</script>
    <script>box = (left) => document.body.insertAdjacentHTML('beforeend', '<div style="position:absolute;background:#000;width:64px;height:64px;top:200px;left:' + left + 'px"></div>')</script>` } })
  const inPage = (code: string) => pageOf('pretend')?.mainFrame.executeJavaScript(code).catch(() => null)
  const grey = () => window.webContents.executeJavaScript(`Number(document.querySelector('canvas').dataset.photos)`)
  await command('screens/pretend', { dashboard: 'photo' })
  await until('the photo is grey', async () => await grey() === 1)
  await wait(500)
  const inside = { x: 80, y: 80, width: 400, height: 400 }
  const page = (await pageOf('pretend').capturePage(inside)).toBitmap()
  const glass: number[] = await window.webContents.executeJavaScript(`[...new Uint32Array(document.querySelector('canvas').getContext('2d').getImageData(80, 80, 400, 400).data.buffer)]`)
  /** What the pixels of one colour of the page became on the glass. */
  const became = (red: number, green: number, blue: number) => [...new Set(glass.filter((_, i) => page[i * 4] === blue && page[i * 4 + 1] === green && page[i * 4 + 2] === red))]
  const four = [became(0, 0, 0), ...GREYS.map(({ colour: [red, green, blue] }) => became(red, green, blue)), became(255, 255, 255)]
  assert.deepEqual(four.map(({ length }) => length), [1, 1, 1, 1, 1, 1], 'each colour of the page is one on the glass')
  const [black, dark, light, darkToo, lightToo, white] = four.flat()
  assert.deepEqual([darkToo, lightToo, new Set([black, dark, light, white]).size], [dark, light, 4])
  await inPage('box(800); 0')
  await wait(600)
  assert.equal(await grey(), 1, 'a change beside it leaves it alone')
  await inPage('box(200); 0')
  await until('it goes back to dots', async () => await grey() === 0)
  await until('it is grey again', async () => await grey() === 1)
  const chip = await fetch(`http://127.0.0.1:${PORT}/screens/pretend/chip.png`)
  assert.equal(chip.headers.get('x-different-pixels'), '0', 'the dots are still in the chip')
  assert.equal(await window.webContents.executeJavaScript(`document.querySelector('canvas').dataset.mistakes`), undefined)
  await command('screens/pretend', { dashboard: null })
  await until('the url is back', () => pageOf('pretend')?.getURL().endsWith('/storm'))
  await inPage('storm = false; 0')
  await until('no photo is left', async () => await grey() === 0)
  console.log('ok: a photo that rests turns grey, and goes back to dots only when something changes in it')
}

type Touch = { fingers: { id: number, x: number, y: number, size: number }[], ms: number }

const messages = async (command: Command, home: Awaited<ReturnType<typeof pretendHome>>, key: string, slowKey: string, pageOf: (id: string) => WebContents, window: BrowserWindow) => {
  const inPage = (code: string) => pageOf('pretend').mainFrame.executeJavaScript(code)
  const touch = async (touches: Touch[]) => assert.equal((await fetch(`http://127.0.0.1:${PORT}/screens/pretend/touch`, { method: 'POST', body: JSON.stringify(touches) })).status, 200)
  const finger = (x: number, y: number) => [{ id: 0, x, y, size: 20 }]
  const press = (x: number, y: number) => touch([{ fingers: finger(x, y), ms: 0 }, { fingers: [], ms: 40 }])
  const send = async (body: object, headers = {}) => {
    const answer = await fetch(`http://127.0.0.1:${PORT}/api/messages`, { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${key}`, ...headers } })
    return { code: answer.status, body: await answer.json() as { id?: string, problem?: string } }
  }
  const LISTENS = `mail = []; home.messages.listen((all) => mail.push(all))`
  const { body: { id: secret } } = await send({ title: 'Code of the safe', screens: ['pretend'] })
  const isRefused = async () => {
    await inPage(`home.messages.seen('${secret}'); home.messages.open('${secret}')`)
    await wait(200)
    assert.deepEqual(await inPage('mail'), [[]])
  }
  await inPage(`${LISTENS}; 0`)
  await isRefused()
  await command('dashboards/mail', { version: null, files: {
    'dashboard.json': JSON.stringify({ name: 'Mail', messages: ['read', 'seen'] }),
    'index.html': `<body style="background:#fff;margin:0;touch-action:none"><h1>Mail</h1><script>started = performance.timeOrigin; felt = []; ${LISTENS}; for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(type, () => felt.push(type))</script>`,
  } })
  await command('screens/pretend', { dashboard: 'mail' })
  await until('the dashboard for messages is there', () => pageOf('pretend')?.getURL().includes('mail'))
  await isRefused()
  await command('dashboards/mail/messages', { can: ['read'] })
  await until('the page may read them, without loading again', () => inPage(`mail.at(-1)[0]?.title === 'Code of the safe'`))
  await inPage(`home.messages.seen('${secret}')`)
  await wait(200)
  assert.equal(await inPage('mail.at(-1).length'), 1)
  await command('dashboards/mail/messages', { can: ['read', 'seen'] })
  await inPage(`home.messages.seen('${secret}')`)
  await until('the page may close them', () => inPage('mail.at(-1).length === 0'))
  console.log('ok: a page gets the messages of its screen only when it asks for them and the owner agrees')

  const page = pageOf('pretend')
  const isPage = () => isSame(window, page)
  await until('the ink is the page before a message', isPage)
  await touch([{ fingers: finger(300, 200), ms: 0 }])
  await until('the finger is down', () => inPage('felt.length === 1'))
  await until('the phones are there', () => ['all-screens', 'screen-pretend'].every((phone) => home.notify(phone, { message: 'clear_notification', data: { tag: 'door' } })))

  const drawn = async (id: string) => Buffer.from(await (await fetch(`http://127.0.0.1:${PORT}/screens/${id}/page.png`)).arrayBuffer())
  const [before, hall] = [await drawn('pretend'), await drawn('touched')]
  const start = performance.now()
  home.notify('screen-pretend', { title: 'Someone is at the door', message: 'Front door', data: { level: 'now', tag: 'door', camera: 'camera.door', actions: [{ action: 'SEEN', title: 'Seen' }] } })
  await until('the message is there', async () => !(await drawn('pretend')).equals(before), 1000)
  const took = Math.round(performance.now() - start)
  await until('it is on the ink, which itself takes up to 840 ms', async () => !await isPage(), 2000)
  await wait(700)
  await touch([{ fingers: [], ms: 0 }])
  await wait(600)
  assert.ok(!await isPage(), 'letting go does not close it')
  assert.deepEqual(await inPage('felt'), ['pointerdown', 'pointerup'])
  await press(1560, 1220)
  await until('the page is back', isPage, 2000)
  await wait(100)
  assert.deepEqual(home.events, [{ from: 'screen-pretend', type: 'fire_event', data: { event_type: 'mobile_app_notification_action', event_data: { action: 'SEEN', tag: 'door' } } }])
  assert.deepEqual(await inPage('[felt.length, started === performance.timeOrigin, mail.at(-1)]'), [2, true, []])
  assert.equal(pageOf('pretend'), page)
  console.log(`ok: a message from Home Assistant covers the page after ${took} ms, a tap closes it, and the page below never knew`)

  await send({ title: 'Water in the kitchen', level: 'now', screens: ['pretend', 'touched'] })
  await until('both screens show it', async () => !await isPage() && !(await drawn('touched')).equals(hall))
  await wait(700)
  await press(300, 950)
  await until('seen on one is seen on all', async () => await isPage() && (await drawn('touched')).equals(hall))

  assert.deepEqual((await Promise.all([send({ title: 'x' }, { authorization: 'Bearer x' }), send({}), send({ title: 'x', text: 'x'.repeat(10_000) }), send({ title: 'x' }, { origin: 'http://elsewhere' }).catch(() => null)])).map((one) => one?.code), [401, 400, 413, undefined])
  const { code, body: { id } } = await send({ title: 'Washing is done', text: '<b>Really</b>', screens: ['pretend'], buttons: [{ id: 'again', title: 'Again' }] })
  assert.equal(code, 200)
  await until('the page has the message', () => inPage(`mail.at(-1).length === 1`))
  assert.deepEqual(await inPage('(({ id, title, text, hasMore }) => ({ id, title, text, hasMore }))(mail.at(-1)[0])'), { id, title: 'Washing is done', text: '<b>Really</b>', hasMore: true })
  assert.ok(await isPage(), 'it covers nothing')
  await inPage('home.messages.open(mail.at(-1)[0].id)')
  await until('the page opened it', async () => !await isPage())
  assert.deepEqual(await inPage('mail.at(-1)'), [])
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
  await until('the button closes it', isPage)
  await send({ title: 'Bins', screens: ['pretend'] })
  await until('the bins are there', () => inPage('mail.at(-1).length === 1'))
  await inPage('home.messages.seen(mail.at(-1)[0].id)')
  await until('the bins are gone', () => inPage('mail.at(-1).length === 0'))
  assert.deepEqual(await inPage('felt.length'), 2)

  const fetched = () => fetch(`http://127.0.0.1:${PORT}/screens/shadow/picture.png?key=${slowKey}`)
  // After 30 seconds a page that never finishes gives a picture too, and a busy computer is that slow.
  pageOf('shadow').reload()
  await send({ title: 'Water in the kitchen', level: 'now', tag: 'leak', screens: ['shadow'] })
  await until('the message is in the next picture, while its page still loads', async () => (await fetched()).status === 200)
  await send({ title: 'Dry again', tag: 'leak', screens: ['shadow'] })
  await until('the page is what counts again', async () => (await fetched()).status === 503)
  console.log('ok: another app sends one too, a page shows, opens and closes them, and a screen that fetches gets them')
  await command('screens/pretend', { dashboard: null })
  await until('the url is back', () => pageOf('pretend')?.getURL().endsWith('/storm'))
}

/** A second server, that starts with nothing at all. */
const fromNothing = async (port: number) => {
  const home = await pretendHome()
  const file = `${mkdtempSync(`${tmpdir()}/live-`)}/screens.json`
  writeFileSync(file, JSON.stringify({ port, screens: [{ id: 'new', name: 'New', key: randomBytes(32).toString('hex'), dashboard: 'lamps' }] }))
  const said: string[] = []
  const { log } = console
  console.log = (...text) => { said.push(text.join(' ')); log(...text) }
  const { screens } = await serve(readSettings(readFileSync(file, 'utf8')), file)
  const command = async (method: string, path: string, body?: object) => {
    const answer = await fetch(`http://127.0.0.1:${port}/api/${path}`, { method, body: body && JSON.stringify(body) })
    const text = await answer.text()
    said.push(text)
    assert.equal(answer.status, 200, text)
    return JSON.parse(text)
  }
  assert.deepEqual((await command('GET', 'connections')).connections, [])
  await command('POST', 'dashboards/lamps', { version: null, files: {
    'dashboard.json': JSON.stringify({ name: 'Lamps', needs: { lamp: { kind: 'light', can: ['dim'] }, sky: { kind: 'weather' } } }),
    'index.html': '<body>Lamps<script>views = []; home.listen((view) => views.push(view))</script>',
  } })
  const page = () => screens[0].page()
  const inPage = async (code: string) => page()?.mainFrame.executeJavaScript(code).catch(() => null)
  await until('the dashboard is open without things', () => inPage('views.length === 1 && Object.keys(views[0].things).length === 0'))
  const first = page()

  const start = performance.now()
  await command('POST', 'connections/house', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
  assert.ok((await command('GET', 'connections/house/things')).some(({ id }: { id: string }) => id === 'light.lamp'))
  await command('POST', 'things/sky', { from: 'house', id: 'weather.town' })
  await command('POST', 'dashboards/lamps/needs', { sky: { thing: 'sky' } })
  await until('the weather arrives', () => inPage('views.at(-1).things.sky?.daily.length === 6 && views.at(-1).things.sky.hourly.length === 48'))
  await inPage('views = [views.at(-1)]; 0')
  await command('POST', 'things/lamp', { from: 'house', id: 'light.lamp', can: ['dim'] })
  const { needs } = (await command('GET', 'dashboards'))[0]
  assert.deepEqual([needs[0].thing, needs[0].suggestion, await inPage('Object.keys(views.at(-1).things)')], [null, 'lamp', ['sky']])
  await command('POST', 'dashboards/lamps/needs', { lamp: { thing: 'lamp', can: ['dim'] } })
  await until('the lamp arrives', () => inPage('views.at(-1).things.lamp?.level === 50'))
  assert.deepEqual(await inPage(`[views.at(-1).things.lamp.can, await home.act('lamp', 'dim', 40).catch(({ message }) => message)]`.replace(/^(.*)$/, '(async () => $1)()')), [[], 'Changing things is switched off in the settings.'])
  await command('POST', 'things', { mayChange: true })
  await until('the page may dim', () => inPage(`views.at(-1).things.lamp.can.includes('dim')`))
  await inPage(`home.act('lamp', 'dim', 40)`)
  assert.deepEqual(home.heard.filter(({ type }) => type === 'call_service').map(({ service_data }) => service_data), [{ brightness_pct: 40 }])
  const took = Math.round(performance.now() - start)

  await command('POST', 'connections/house', { fields: { token: '' } })
  await wait(4000)
  assert.ok(await inPage('views.every(({ things: { sky } }) => sky.daily.length === 6 && sky.hourly.length === 48 && sky.oldSince === null)'), 'the weather never went away')
  assert.equal(await inPage('views.length'), 3, 'the page heard only of the lamp, and that it may dim it')
  assert.equal(page(), first, 'the page was never loaded again')
  assert.deepEqual((await command('DELETE', 'things/lamp')).usedBy, ['lamps'])
  await until('the lamp is gone', () => inPage('!views.at(-1).things.lamp'))
  assert.equal(await inPage(`home.act('lamp', 'dim', 40).catch(({ message }) => message)`), 'This page may not do that.')
  assert.equal(statSync(`${file}.house.secret`).mode & 0o777, 0o600)
  assert.ok(!said.join().includes(TOKEN) && !readFileSync(file, 'utf8').includes(TOKEN))
  console.log = log
  await home.stop()
  console.log(`ok: from no connections to a page that dims a lamp without a restart, in ${took} ms`)
}

/** What a page keeps, also after a restart. That is a second server with a copy of the files, because the first one goes on and writes all that it knows into its own. */
const keeps = async (port: number, later: number) => {
  const file = `${mkdtempSync(`${tmpdir()}/live-`)}/screens.json`
  const key = randomBytes(32)
  writeFileSync(file, JSON.stringify({ port, screens: ['hall', 'attic'].map((id) => ({ id, name: id, key: (id === 'hall' ? key : randomBytes(32)).toString('hex'), dashboard: 'keeps' })) }))
  const [stoppedAt, level] = [Date.now() - 300_000, { percent: 55, power: 'battery' }]
  const nothing = { since: null, battery: [], away: [], wifi: [] }
  writeFileSync(`${file}.history`, JSON.stringify({ hall: { ...nothing, since: stoppedAt, seen: stoppedAt, battery: [{ at: stoppedAt, ...level }] } }))
  const start = async (port: number, file: string) => {
    const { screens } = await serve({ ...readSettings(readFileSync(file, 'utf8')), port }, file)
    const command = async (method: string, path: string, body?: object) => {
      const answer = await fetch(`http://127.0.0.1:${port}/api/${path}`, { method, body: body && JSON.stringify(body) })
      const said = await answer.json()
      assert.equal(answer.status, 200, JSON.stringify(said))
      return said
    }
    return { command, pageOf: (id: string) => screens.find((one) => one.id === id)?.page() }
  }
  const { command, pageOf } = await start(port, file)
  const onDisk = (of = file) => JSON.parse(readFileSync(`${of}.pockets`, 'utf8'))
  const run = async (page: WebContents | null | undefined, code: string): Promise<any> => page?.mainFrame.executeJavaScript(code).catch(() => null)
  const at = (address: string) => webContents.getAllWebContents().find((one) => !one.isDestroyed() && one.getURL() === address)
  const begins = (what: string, page: () => WebContents | null | undefined, before: unknown) => until(what, async () => JSON.stringify(await run(page(), 'ready')) === JSON.stringify([before]))
  const page = (text: string) => ({
    'dashboard.json': JSON.stringify({ name: 'Keeps', alone: ['?unseen'] }),
    'index.html': `<body style="background:#fff">${text}<script>ready = (async () => { const before = await aplat.kept('tiles'); if (location.search) { await aplat.keep('tiles', null); left = [await aplat.kept('tiles')] } return [before] })()</script>`,
  })
  const { version } = await command('POST', 'dashboards/keeps', { version: null, files: page('One') })
  await begins('nothing is kept at the start', () => pageOf('hall'), null)
  await run(pageOf('hall'), `aplat.keep('tiles', ['lamp', { until: 1 }])`)
  const kept = ['lamp', { until: 1 }]
  const real = { hall: { keeps: { tiles: kept } } }
  assert.deepEqual([onDisk(), statSync(`${file}.pockets`).mode & 0o777], [real, 0o600], 'it is on the disk when the page hears that')
  await begins('another screen has its own', () => pageOf('attic'), null)
  assert.deepEqual(await run(pageOf('hall'), `Promise.all([aplat.keep('b', 'x'.repeat(19990)), aplat.keep('b', 'x'.repeat(1e6)), aplat.keep('b', undefined), aplat.kept({})].map((one) => one.then(() => 'done', ({ message }) => message)))`),
    ['This is too much to keep: at most 20000 letters of JSON for a dashboard on a screen.', ...Array(2).fill('This is too much to keep, or it cannot be JSON.'), 'This page may not do that.'])

  const { id } = await command('POST', 'previews', { dashboard: 'keeps', version, way: 'live', width: 800, height: 480, dpi: 124, shades: 2 })
  const preview = () => at(`http://${version}.keeps.localhost:${port}/`)
  await begins('a preview begins with nothing', preview, null)
  assert.deepEqual(await run(preview(), 'aplat.history()'), nothing)
  assert.equal(await run(preview(), `aplat.keep('tiles', 'tried').then(() => aplat.kept('tiles'))`), 'tried')
  await command('DELETE', `previews/${id}`)
  const screen = knock('hall', key, {}, 12_000, 0, [], { port, speaks: 5, says: [[17, 1, 1, ...Array(9).fill(0)], [12, 3, 0x70, 0x0f], [8, ...Array(12).fill(0), 256 - 65]] })
  const unseen = () => at(`http://hall.keeps.localhost:${port}/?unseen`)
  await begins('a page that is drawn to be kept knows what is kept', unseen, kept)
  assert.deepEqual(await run(unseen(), 'left'), [null], 'and forgets only its own')
  for (const one of [unseen(), pageOf('attic')]) assert.deepEqual(await run(one, 'aplat.history()'), nothing)
  const past = await run(pageOf('hall'), 'aplat.history()')
  const stopped = new Date(stoppedAt).toISOString()
  assert.deepEqual([past.since, past.battery.map(({ at, ...one }: { at: string }) => one), past.away.map(({ to, ...one }: { to: string | null }) => one), past.wifi[0].bars],
    [stopped, [level, { ...level, power: 'charging' }], [{ from: stopped, isServer: true }], 3], 'a page can look back past a restart, at its own screen')
  assert.ok(past.away[0].to > stopped)
  await screen
  await wait(1500)
  assert.deepEqual(onDisk(), real)
  assert.deepEqual(await run(pageOf('hall'), `aplat.kept('tiles')`), kept)

  const shows = async (text: string) => {
    await until(`the page shows ${text}`, async () => await run(pageOf('hall'), 'document.body.firstChild.data') === text)
    await begins(`${text} has what is kept`, () => pageOf('hall'), kept)
  }
  const { version: second } = await command('POST', 'dashboards/keeps', { version, files: page('Two') })
  await shows('Two')
  await command('POST', 'dashboards/keeps/back', { version: second, to: version })
  await shows('One')
  await command('DELETE', 'dashboards/keeps')
  await until('the page is gone', async () => !pageOf('hall')?.getURL().includes('keeps'))
  await command('POST', 'dashboards/keeps/put-back')
  await shows('One')

  await command('POST', 'dashboards/other', { version: null, files: page('Other') })
  assert.deepEqual(await run(pageOf('hall'), `Promise.all([aplat.ring(['soon']), aplat.ring(Array(21).fill(1))].map((one) => one.catch(({ message }) => message)))`), Array(2).fill('This page may not do that.'))
  await run(pageOf('hall'), `aplat.ring([Date.now() + 3000])`)
  await command('POST', 'screens/hall', { dashboards: ['keeps', 'other'], dashboard: 'other' })
  const rings = async (port: number, what: string, most?: number) => {
    const kinds: number[] = []
    const listening = knock('hall', key, {}, most ?? 10_000, 0, kinds, { port, speaks: 4 })
    await until(what, () => kinds.includes(24), most)
    return listening
  }
  await rings(port, 'a timer rings while another dashboard shows')
  await command('POST', 'screens/hall', { dashboard: 'keeps' })

  const copy = `${mkdtempSync(`${tmpdir()}/live-`)}/screens.json`
  cpSync(dirname(file), dirname(copy), { recursive: true, filter: (from) => !from.endsWith('.new') })
  const again = await start(later, copy)
  await begins('it is there after a restart', () => again.pageOf('hall'), kept)
  await rings(later, 'the timer rings again after a restart', 25_000)
  await run(again.pageOf('hall'), `aplat.ring([])`)
  assert.deepEqual(onDisk(copy).hall._timers, {}, 'a timer that is stopped is gone')
  await begins('the other one still has nothing', () => again.pageOf('attic'), null)
  await run(again.pageOf('attic'), `aplat.keep('tiles', 1)`)
  const known = async () => { const { battery, air } = (await again.command('GET', 'screens')).find(({ id }: { id: string }) => id === 'hall'); return [battery, air] }
  await knock('hall', key, {}, 700, 0, [], { port: later, speaks: 4, says: [[12, 3, 0x70, 0x0f], [20, 102, 8, 148, 17]] })
  assert.ok((await known()).every(Boolean))
  await again.command('DELETE', 'screens/hall')
  await until('a screen that is gone leaves nothing', () => JSON.stringify(onDisk(copy)) === JSON.stringify({ attic: { keeps: { tiles: 1 } } }) && !readFileSync(`${copy}.history`, 'utf8').includes('hall'), 3000)
  await again.command('POST', 'screens', { name: 'hall', model: 'reterminal-e1003' })
  assert.deepEqual(await known(), [null, null], 'a new screen with its id knows no battery and no air')
  console.log('ok: a page keeps something on its screen, also after a restart, a timer rings without its page, and one that is only tried or drawn changes nothing')
}

const APP = randomBytes(32).toString('hex')

const run = async () => {
  await new Promise<void>((resolve) => { pages.listen(PAGES, resolve) })
  const url = (path: string) => `http://127.0.0.1:${PAGES}/${path}`
  const screen = (id: string) => ({ id, name: id, key: randomBytes(32), url: url(id) })
  const [touched, down, escape, away] = ['touched', 'down', 'escape', 'away'].map(screen)
  const small = { ...screen('small'), model: 'trmnl', turn: 90, mac: '94:A9:90:00:00:01' }
  const slow = { ...screen('shadow'), model: 'kindle-paperwhite-3' }
  const [left, right] = ['left', 'right'].map((id) => ({ ...screen(id), url: url('touched') }))
  const home = await pretendHome()
  const kitchen = await pretendNorish()
  const folder = mkdtempSync(`${tmpdir()}/live-`)
  const accessTo = (name: string, secret: object) => {
    writeFileSync(`${folder}/${name}.json`, JSON.stringify(secret))
    return `${folder}/${name}.json`
  }
  const connections = {
    house: { kind: 'home-assistant', access: accessTo('home', { url: home.url, token: TOKEN }) },
    kitchen: { kind: 'norish', access: accessTo('norish', { url: kitchen.url, key: KEY }) },
  }
  const things = { lamp: { from: 'house', id: 'light.lamp', can: ['switch', 'dim'] }, other: { from: 'house', id: 'light.other' }, weather: { from: 'house', id: 'weather.town' }, shopping: { from: 'kitchen', id: 'groceries', can: ['tick'] }, dinners: { from: 'kitchen', id: 'meals', can: ['recipe'] } }
  const file = `${folder}/screens.json`
  writeFileSync(file, JSON.stringify({
    port: PORT, screens: [touched, down, escape, away, small, slow, left, right].map((one) => ({ ...one, key: one.key.toString('hex') })),
    pretend: { url: url('storm'), home: true }, messages: { from: ['house'], apps: { cam: { key: APP } } }, sensors: ['house'], connections, things, mayChange: true, dashboards: { one: { light: { thing: 'lamp', can: ['dim'] } } },
  }))
  const started = performance.now()
  const { screens, seen } = await serve(readSettings(readFileSync(file, 'utf8')), file)
  const pageOf = (id: string) => screens.find((one) => one.id === id)!.page()!

  const slowly = () => fetch(`http://127.0.0.1:${PORT}/screens/shadow/picture.png?key=${slow.key.toString('hex')}`)
  await until('the slow page is open', () => screens.find(({ id }) => id === 'shadow')!.page())
  const early = await slowly()
  assert.deepEqual([early.status, early.headers.get('retry-after')], [503, '5'])

  const pictureOf = async (id: string, what: string, headers = {}) => {
    const answer = await fetch(`http://127.0.0.1:${PORT}/screens/${id}/${what}.png`, { headers })
    const body = Buffer.from(await answer.arrayBuffer())
    const isPng = answer.headers.get('content-type') === 'image/png'
    return { code: answer.status, different: answer.headers.get('x-different-pixels'), text: isPng ? '' : body.toString(), bits: isPng ? pasteColours(PANEL, blank(PANEL), WHOLE, nativeImage.createFromBuffer(body).toBitmap()) : null }
  }
  const command = async (path: string, body?: object, headers = {}) => {
    const answer = await fetch(`http://127.0.0.1:${PORT}/api/${path}`, { headers, ...(body && { method: 'POST', body: JSON.stringify(body) }) })
    return { code: answer.status, body: answer.headers.get('content-type') === 'application/json' ? await answer.json() : null }
  }
  await dashboards(command, pageOf, file, small.mac)

  /** `executeJavaScript` of the whole page waits until everything has loaded. */
  const inPage = (code: string) => pageOf('pretend').mainFrame.executeJavaScript(code)
  const window = new BrowserWindow({ show: false, width: 1400, height: 1120, webPreferences: { offscreen: true, backgroundThrottling: false } })
  const state = () => window.webContents.executeJavaScript(`document.querySelector('#state').textContent`)
  await window.loadURL(`http://127.0.0.1:${PORT}/pretend`)
  await until('pretend screen connects', async () => (await state()).startsWith('Connected'))
  await wait(6000)
  await pageOf('pretend').executeJavaScript('storm = false')
  await until('the ink is the page', () => isSame(window, pageOf('pretend')))
  assert.ok((await truth(pageOf('pretend'))).some((byte) => byte !== 0xff))
  assert.equal(await window.webContents.executeJavaScript(`document.querySelector('canvas').dataset.mistakes`), undefined)
  console.log('ok: after a storm the ink is the page, pixel for pixel')

  const half = process.argv.at(-1)
  const second = async () => {
    await alone(command, pageOf, left.key)
    await saves(command, pageOf, right.key)
    await apps(command, pageOf, right.key)
    await strangers(command, right.key)
    await guarded(command, pageOf, file, right.key)
  }
  /** The second half begins with both apps away. */
  if (half === 'second') {
    await Promise.all([home.stop(), kitchen.stop()])
    return second()
  }

  const [sent, chip] = [await pictureOf('pretend', 'sent'), await pictureOf('pretend', 'chip')]
  assert.ok(sent.bits!.equals(await canvasOf(window)) && chip.bits!.equals(sent.bits!))
  assert.equal(chip.different, '0')
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/screens/pretend/flash`, { method: 'POST' })).status, 200)
  assert.equal((await pictureOf('pretend', 'chip')).different, '0')
  assert.ok(await isSame(window, pageOf('pretend')))
  const turnOver = () => window.webContents.executeJavaScript(`(() => { const ink = document.querySelector('#memory').getContext('2d'); ink.globalCompositeOperation = 'difference'; ink.fillStyle = '#fff'; ink.fillRect(1000, 1300, 3, 5); ink.globalCompositeOperation = 'source-over' })()`)
  await turnOver()
  assert.equal((await pictureOf('pretend', 'chip')).different, '15')
  await turnOver()
  await inPage('views = []; home.listen((view) => views.push(view)); 0')
  await until('the home reaches the page', () => inPage('views.at(-1)?.things.weather?.daily.length === 6'))
  assert.deepEqual(await inPage('[Object.keys(views.at(-1).things), views.at(-1).things.lamp, typeof require, home.version]'),
    [['lamp', 'other', 'weather', 'shopping', 'dinners'], { kind: 'light', label: 'Lamp', can: ['switch', 'dim'], isThere: true, oldSince: null, isOn: true, level: 50, isDimmable: true, area: 'Kitchen', floor: { name: 'Ground floor', level: 0 }, members: null, others: 0 }, 'undefined', 1])
  home.set('light.lamp', 'on', { brightness: 255 })
  await until('a change reaches the page', () => inPage('views.at(-1).things.lamp.level === 100'))
  const orders = () => home.heard.filter(({ type }) => type === 'call_service')
  const start = performance.now()
  await inPage(`(async () => { const wishes = []; for (let i = 1; i <= 60; i++) { wishes.push(home.act('lamp', 'dim', i)); await new Promise((resolve) => setTimeout(resolve, 16)) } await Promise.all(wishes) })()`)
  assert.ok(orders().length <= Math.ceil((performance.now() - start) / 200) + 1 && orders().length >= 4, `${orders().length} orders`)
  assert.deepEqual(orders().at(-1)!.service_data, { brightness_pct: 60 })
  const count = orders().length
  const refused = await inPage(`Promise.all([['other', 'switch', true], ['lock.front', 'unlock', 1], ['lamp', 'dim', 101], ['lamp', 'dim', 'x'.repeat(1e6)]].map((wish) => home.act(...wish).then(() => 'done', ({ message }) => message)))`)
  assert.deepEqual(refused, ['This page may not do that.', 'This page may not do that.', '"dim" does not know this value.', 'This page may not do that.'])
  await wait(300)
  assert.equal(orders().length, count)
  assert.equal(await pageOf('touched').executeJavaScript('typeof home'), 'undefined')

  await inPage(`home.act('shopping', 'tick', { item: '${uuid(1)}', done: true })`)
  await until('the tick reaches the page', () => inPage(`views.at(-1).things.shopping.items.find(({ id }) => id === '${uuid(1)}').done`))
  assert.ok(kitchen.data.groceries[0].isDone)
  assert.deepEqual(await inPage(`(async () => {
    const meal = views.at(-1).things.dinners.meals.find(({ recipe }) => recipe)
    const { title, picture } = await home.ask('dinners', 'recipe', meal.recipe)
    const image = new Image()
    image.src = await home.picture('dinners', picture)
    await image.decode()
    const failed = await Promise.all([home.picture('dinners', '/api/v1/groceries'), home.ask('shopping', 'recipe', meal.recipe), home.ask('dinners', 'recipe', 'x'.repeat(1e6)), home.act('shopping', 'tick', { item: 'x'.repeat(1e6), done: true })].map((one) => one.then(() => 'done', ({ message }) => message)))
    return [title, image.naturalWidth, ...failed]
  })()`), ['Soup', 1, 'This page does not have this picture.', ...Array(3).fill('This page may not do that.')])
  console.log('ok: a page ticks groceries, reads a recipe and shows its picture')

  kitchen.data.groceries = kitchen.data.groceries.map((one) => (one.id === uuid(2) ? { ...one, name: 'Rye bread', version: one.version + 1 } : one))
  await inPage(`for (const name of ['shopping', 'nothing', 'constructor']) home.fresh(name)`)
  await until('who looks at the groceries sees what someone else changed', () => inPage(`views.at(-1).things.shopping.items.some(({ text }) => text === 'Rye bread')`), 32_000)
  console.log('ok: a page that says someone looks gets the newest groceries, at most 30 seconds after the last time')

  await messages(command, home, APP, slow.key.toString('hex'), pageOf, window)
  await senses(home, away.key)

  /** The longest that anything else waited for its turn in the server. */
  const longestWait = async () => {
    let [worst, last] = [0, performance.now()]
    const beat = setInterval(() => { worst = Math.max(worst, performance.now() - last); last = performance.now() }, 10)
    await wait(4000)
    clearInterval(beat)
    return Math.round(Math.max(worst, performance.now() - last))
  }
  const inFour = (code: string) => Promise.all(['touched', 'left', 'right', 'pretend'].map((id) => pageOf(id).mainFrame.executeJavaScript(code)))
  await inFour(`{
    const cover = Object.assign(document.createElement('div'), { id: 'cover', style: 'position:fixed;inset:0;z-index:9' })
    document.body.append(cover)
    let i = 0
    const change = () => { cover.style.background = i++ % 2 ? '#000' : '#fff'; if (cover.isConnected) requestAnimationFrame(change) }
    change()
  }`)
  const whileMoving = await longestWait()
  assert.ok(whileMoving < 1000, `four pages that move kept the server busy for ${whileMoving} ms`)
  await inFour(`document.querySelector('#cover').remove()`)
  console.log(`ok: while four pages move all the time, nothing else waits longer than ${whileMoving} ms`)

  for (const flood of ['for (;;) home.act("nope", "x", 1).catch(() => {})', 'for (;;) home.listen(() => {})()']) {
    inPage(flood).catch(() => {})
    const worst = await longestWait()
    assert.ok(worst < 1000, `a page kept the server busy for ${worst} ms: ${flood}`)
    const old = pageOf('pretend')
    process.kill(old.getOSProcessId(), 'SIGKILL')
    home.set('light.lamp', 'on', { brightness: 100 + flood.length })
    await until('the flooding page is replaced', () => screens.at(-1)!.page() && pageOf('pretend') !== old)
    await inPage('storm = false; views = []; home.listen((view) => views.push(view)); 0')
    await until('the home is there again', () => inPage('views.length > 0'))
  }
  await home.stop()
  await kitchen.stop()
  await until('the page knows that the home is away', () => inPage('views.at(-1).things.lamp.oldSince !== null && views.at(-1).things.lamp.level > 0'))
  console.log('ok: a page follows and changes only what it may, at most 5 times a second')

  await pageOf('pretend').executeJavaScript('storm = true; change()')
  assert.equal((await pictureOf('pretend', 'chip')).code, 200)
  assert.deepEqual([await pictureOf('touched', 'chip'), await pictureOf('nobody', 'sent'), await pictureOf('pretend', 'sent', { 'sec-fetch-site': 'same-site' })].map(({ code, text }) => [code, text]),
    [[503, 'The screen is offline.\n'], [404, 'Not here'], [404, 'Not here']])
  console.log('ok: the picture that was sent and the one in the chip can be seen and compared')

  await wait(500)
  window.reload()
  await wait(1500)
  process.kill(pageOf('pretend').getOSProcessId(), 'SIGKILL')
  await wait(700)
  const kept = await canvasOf(window)
  assert.ok(kept.some((byte) => byte !== 0xff))
  await until('the page is back', () => screens.at(-1)!.page())
  await wait(1000)
  await pageOf('pretend').executeJavaScript('storm = false')
  await until('the ink is the page again', () => isSame(window, pageOf('pretend')))
  console.log('ok: heals after a reload of the pretend screen and a crash of the page')

  await pageOf('pretend').loadURL(url('touched'))
  await until('the ink is the touch page', () => isSame(window, pageOf('pretend')))
  const tap = (touches: object[]) => fetch(`http://127.0.0.1:${PORT}/screens/pretend/touch`, { method: 'POST', body: JSON.stringify(touches) })
  const one = { id: 0, x: 300, y: 200, size: 20 }
  assert.equal((await tap([{ fingers: [one], ms: 20 }, { fingers: [], ms: 20 }])).status, 200)
  await wait(100)
  assert.deepEqual(await pageOf('pretend').executeJavaScript('events.splice(0)'), ['pointerdown 300 200 1', 'pointerup 300 200 0', 'click 300 200 0'])
  assert.equal((await tap([{ fingers: [{ x: 1 }] }])).status, 503)
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/screens/pretend/touch`, { method: 'POST', body: '[]', headers: { origin: 'http://elsewhere' } })).status, 404)
  const page = await pictureOf('pretend', 'page')
  assert.ok(page.bits!.equals(await truth(pageOf('pretend'))))
  const box = await window.webContents.executeJavaScript(`(({ x, y, width }) => ({ x, y, scale: width / ${WIDTH} }))(document.querySelector('canvas').getBoundingClientRect())`)
  const mouse = (type: 'mouseDown' | 'mouseMove' | 'mouseUp', x: number, y: number, modifiers: 'shift'[] = []) =>
    window.webContents.sendInputEvent({ type, x: Math.round(box.x + x * box.scale), y: Math.round(box.y + y * box.scale), button: 'left', clickCount: 1, modifiers })
  mouse('mouseDown', 100, 100)
  for (let x = 100; x <= 800; x += 50) { mouse('mouseMove', x, 100); await wait(30) }
  mouse('mouseUp', 800, 100)
  for (const keyCode of ['Left', 'Right', 'Escape']) window.webContents.sendInputEvent({ type: 'keyDown', keyCode })
  await until('the green button cleans the screen', () => window.webContents.executeJavaScript(`document.querySelector('canvas').dataset.looks.endsWith('2')`))
  const events: string[] = await pageOf('pretend').executeJavaScript('events')
  const kinds = events.map((event) => event.split(' ')[0])
  assert.equal(kinds[0], 'pointerdown')
  // Chromium joins the moves of one picture, so on a busy computer there are fewer. What is left goes the same way and ends at the same place.
  const moves = events.filter((event) => event.startsWith('pointermove')).map((event) => Number(event.split(' ')[1]))
  assert.ok(moves.length > 2 && moves.every((x, i) => !i || x > moves[i - 1]), `moves arrive: ${events.join(', ')}`)
  assert.ok(events.every((event) => !event.startsWith('pointermove') || event.endsWith(' 1')), 'the button is held during moves')
  assert.ok(!kinds.includes('pointercancel'), 'a swipe over a picture is not a drag')
  assert.deepEqual(kinds.slice(-4), ['pointermove', 'pointerup', 'ArrowLeft', 'ArrowRight'])
  const [, x, y] = events.at(-4)!.split(' ').map(Number)
  assert.ok(Math.abs(x - 800) < 3 && Math.abs(y - 100) < 3, 'the finger ends where the mouse does')
  assert.equal(await pageOf('pretend').executeJavaScript(`document.querySelector(':hover')`), null)
  await until('the ink is the page after touch', () => isSame(window, pageOf('pretend')))
  pageOf('pretend').loadURL(url('shadow')).catch(() => {})
  await wait(500)
  await until('the ink is the page with a shadow', () => isSame(window, pageOf('pretend')))
  await wait(500)
  mouse('mouseDown', 100, 100)
  for (let x = 100; x <= 800; x += 50) { mouse('mouseMove', x, 100); await wait(30) }
  mouse('mouseUp', 800, 100)
  await until('the finger is up', () => inPage(`events.length`))
  await wait(300)
  assert.deepEqual(await inPage('events.splice(0)'), ['pointerup outside'])
  mouse('mouseDown', 800, 100, ['shift'])
  for (let x = 800; x >= 300; x -= 50) { mouse('mouseMove', x, 100, ['shift']); await wait(30) }
  mouse('mouseUp', 300, 100, ['shift'])
  await until('the page turns', () => inPage(`events.includes('fingers end')`))
  assert.deepEqual(await inPage('events'), ['fingers start', 'left null 2', 'fingers end'])
  await inPage('events.splice(0)')
  await wait(200)
  const contacts = [[700, 20], [860, 30], [1020, 20]].map(([x, y], i) => ({ x: Math.round(box.x + x * box.scale), y: Math.round(box.y + y * box.scale), id: i }))
  /** Made in the page: a touch event through the debugger crashes Electron 45 when the finger lifts. Such a pointer cannot be captured. */
  const touch = (type: string, spots: typeof contacts) => window.webContents.executeJavaScript(`{
    const canvas = document.querySelector('canvas')
    canvas.setPointerCapture = () => {}
    for (const { id, x, y } of ${JSON.stringify(spots)}) canvas.dispatchEvent(new PointerEvent('${type}', { pointerId: 100 + id, pointerType: 'touch', clientX: x, clientY: y, width: 16, height: 16 }))
    delete canvas.setPointerCapture
  }`)
  for (const one of contacts) await touch('pointerdown', [one])
  for (let i = 1; i <= 10; i++) { await touch('pointermove', contacts.map((one) => ({ ...one, y: one.y + i * 15 }))); await wait(20) }
  await touch('pointerup', contacts)
  await until('three fingers are up', () => inPage(`events.includes('fingers end')`))
  assert.deepEqual(await inPage('events.splice(0)'), ['fingers start', 'down top 3', 'fingers end'])
  await wait(200)
  mouse('mouseDown', 800, 100)
  await wait(80)
  mouse('mouseMove', 760, 100)
  await wait(40)
  mouse('mouseMove', 750, 100, ['shift'])
  await wait(50)
  mouse('mouseUp', 750, 100, ['shift'])
  await until('the late second finger is up', () => inPage(`events.includes('fingers end')`))
  assert.deepEqual((await inPage('events') as string[]).toSorted(), ['fingers end', 'fingers start', 'pointerup outside'])
  console.log('ok: a tap, a drag, gestures and the buttons reach the page')

  for (let i = 0; i < 5; i++) {
    const rude = connect(PORT, '127.0.0.1', () => {
      rude.write('GET /nope HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
      rude.resetAndDestroy()
    }).on('error', () => {})
    await wait(100)
  }
  const before = await canvasOf(window)
  assert.ok(before.some((byte) => byte !== 0xff))
  isDown = true
  await inPage(`location = '/down'; 0`)
  await wait(900)
  assert.ok((await canvasOf(window)).equals(before), 'the last picture stays when the page goes somewhere that is down')
  await until('the first page is back', () => screens.at(-1)!.page())
  await inPage('storm = false')
  console.log('ok: a page that breaks while it is open leaves the last picture')

  assert.deepEqual(await knock('touched', randomBytes(32)), { kinds: [1], isOpen: false, session: 0 })
  assert.deepEqual(await knock('nobody', touched.key), { kinds: [1], isOpen: false, session: 0 })
  assert.deepEqual(await knock('touched', touched.key, { origin: `http://127.0.0.1:${PORT}` }), { kinds: [1], isOpen: false, session: 0 })
  assert.deepEqual(await knock('touched', touched.key, { origin: 'http://elsewhere' }), { kinds: [], isOpen: false, session: 0 })
  const whole = [1, 3, ...Array(11).fill(4), 11]
  const first = await knock('touched', touched.key)
  assert.deepEqual([first.kinds, first.isOpen], [whole, true])
  const back = await knock('touched', touched.key, {}, 700, first.session)
  assert.deepEqual([back.kinds, back.session], [[1, 3], first.session])
  assert.deepEqual((await knock('touched', touched.key, {}, 700, (first.session ^ 1) >>> 0)).kinds, whole)
  const [older, newer] = await Promise.all([knock('touched', touched.key, {}, 900), wait(300).then(() => knock('touched', touched.key))])
  assert.deepEqual([older.isOpen, newer.isOpen], [false, true])
  console.log('ok: a wrong key, an unknown id and a browser are refused, the newest connection wins, a known one costs nothing')

  assert.deepEqual((await knock('small', small.key)).kinds, [1], 'a key that travels in the open does not open a live connection')
  assert.deepEqual(await pageOf('small').executeJavaScript('storm = false; [innerWidth, innerHeight]'), [480, 800])
  await wait(500)
  const shown = async (address: string, headers = {}) => nativeImage.createFromBuffer(Buffer.from(await (await fetch(address, { headers })).arrayBuffer()))
  const upright = await shown(`http://127.0.0.1:${PORT}/screens/small/page.png`)
  const { api_key: token } = await (await fetch(`http://127.0.0.1:${PORT}/api/setup`, { headers: { ID: small.mac } })).json()
  const wake = { ID: small.mac, 'Access-Token': token, 'Battery-Voltage': '3.9' }
  const { image_url: address } = await (await fetch(`http://127.0.0.1:${PORT}/api/display`, { headers: wake })).json()
  const turned = await shown(address, wake)
  assert.deepEqual([upright.getSize(), turned.getSize(), seen('small')?.volts], [{ width: 480, height: 800 }, { width: 800, height: 480 }, 3.9])
  const [before90, after90] = [upright.toBitmap(), turned.toBitmap()]
  for (let y = 0; y < 800; y++) for (let x = 0; x < 480; x++) assert.equal(after90[(x * 800 + 799 - y) * 4], before90[(y * 480 + x) * 4])
  console.log('ok: a TRMNL device that hangs upright gets its key and its page, turned')

  await several(command, pageOf, window, small.key.toString('hex'))
  await photos(command, pageOf, window)
  await fingers(command, pageOf, window)
  await battery(command, pageOf, right.key)
  await updates(command, file, left.key)
  if (half !== 'first') await second()

  await wait(Math.max(0, 33_000 - (performance.now() - started)))
  const late = await slowly()
  assert.equal(late.status, 200)
  assert.deepEqual(nativeImage.createFromBuffer(Buffer.from(await late.arrayBuffer())).getSize(), { width: 1072, height: 1448 })
  console.log('ok: a page that is still loading gives no picture, one that never finishes does after a while')

  assert.deepEqual((await knock('down', down.key)).kinds, [1, 3])
  isDown = false
  await until('the page that was down opens', () => screens.find(({ id }) => id === 'down')!.page(), 70_000)
  assert.deepEqual((await knock('down', down.key)).kinds.slice(0, whole.length), whole)
  assert.deepEqual((await knock('away', away.key)).kinds, [1, 3])
  console.log('ok: a page that is down opens later, one that sends us elsewhere never does')

  assert.deepEqual(await pageOf('escape').executeJavaScript('tried'), { opened: false, permission: 'denied', node: 'undefinedundefined' })
  assert.equal(pageOf('escape').getURL(), url('escape'))
  const isBack = async () => (await screens.at(-1)!.page()?.executeJavaScript('innerWidth + innerHeight')) === WIDTH + HEIGHT
  await pageOf('pretend').executeJavaScript(`resizeTo(800, 600); document.body.style.background = '#000'; 0`, true)
  await wait(500)
  await until('a page cannot change its size', async () => await isBack() && isSame(window, pageOf('pretend')))
  await pageOf('pretend').executeJavaScript('close(); 0', true).catch(() => {})
  await wait(300)
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Left' })
  await until('a page that closes itself comes back', isBack, 40_000)
  console.log('ok: a page cannot open windows, leave, change its size, stay closed, get permissions or use Node')

  // On a busy computer their pictures leave the second server no time for anything else.
  for (const id of ['pretend', 'down']) await pageOf(id).executeJavaScript('storm = false')
  pages.close()
  pages.closeAllConnections()
  await fromNothing(PAGES)
  await keeps(LATER, LATEST)
}

app.disableHardwareAcceleration()
app.dock?.hide()
process.on('uncaughtException', (error) => { console.error(error); app.exit(1) })
app.whenReady().then(run).then(() => app.exit(0), (error) => { console.error(error); app.exit(1) })
