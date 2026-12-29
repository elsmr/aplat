/** Runs the server in Electron and lets a pretend agent make, look at and show a dashboard. */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { app, nativeImage } from 'electron'
import { serve } from '../src/server.ts'
import { readSettings } from '../src/settings.ts'
import { pretendGit } from './pretend-git.ts'
import { TOKEN, pretendHome } from './pretend-home.ts'
import { MCP_KEY, pretendMcp } from './pretend-mcp.ts'

const GOOD = '<body style="margin:0;background:#fff;font:600 200px system-ui"><p style="margin:40px">12:30</p>'
const BAD = `<body style="margin:0;background:#fff;font:600 100px system-ui">
  <p style="font-size:12px">tiny words</p><p style="width:200px;overflow:hidden;white-space:nowrap">a very long sentence</p>
  <div style="height:100px;overflow:auto"><p>one</p><p>two</p></div><div style="position:absolute;top:5000px">below</div><img src="nope.png">
  <p style="position:absolute;left:1200px;top:700px">one over</p><p style="position:absolute;left:1200px;top:710px">the other</p>
  <svg viewBox="0 0 100 100" width="1000" height="1000"><text y="50" font-size="10">large enough</text></svg>
  <script>fetch('http://127.0.0.1/').catch(() => {}); undefined.x</script>`
const RESTLESS = `<body style="margin:0;font-size:100px"><script>setInterval(() => { document.body.textContent = Date.now() }, 500)</script>`

const freePort = async () => {
  const one = createServer().listen(0)
  await once(one, 'listening')
  const { port } = one.address() as AddressInfo
  one.close()
  return port
}

const run = async () => {
  const [port, host] = [await freePort(), await pretendGit()]
  process.env.GIT_SSL_CAINFO = host.ca
  const file = `${mkdtempSync(`${tmpdir()}/mcp-live-`)}/screens.json`
  writeFileSync(file, JSON.stringify({ port, screens: ['hall', 'bed'].map((id) => ({ id, name: id, key: randomBytes(32).toString('hex'), url: `http://127.0.0.1:${port}/nope` })), messages: { from: ['house'] } }))
  const { screens } = await serve(readSettings(readFileSync(file, 'utf8')), file)
  const post = (body: object, headers = {}) => fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }), headers })
  const use = async (name: string, input = {}) => {
    const { result } = await (await post({ method: 'tools/call', params: { name, arguments: input } })).json()
    const text: string = result.content.map(({ text = '' }) => text).join('\n')
    return { text, isError: result.isError, picture: result.content.find(({ type }: { type: string }) => type === 'image')?.data as string | undefined }
  }
  const write = async (dashboard: string, html: string, version?: string) =>
    (await use('write_dashboard', { dashboard, ...(version && { version }), files: { 'dashboard.json': '{ "name": "Test" }', 'index.html': html } })).text.match(/[0-9a-f]{40}/)![0]
  const isShown = async (what: string, screen = screens[0]) => {
    for (let i = 0; i < 100; i++, await wait(50)) if (await screen.page()?.mainFrame.executeJavaScript('document.body.textContent').then((text) => String(text).includes(what), () => false)) return
    assert.fail(`"${what}" is not on ${screen.id}`)
  }

  assert.deepEqual([(await fetch(`http://127.0.0.1:${port}/mcp`)).status, (await post({ method: 'ping' }, { origin: 'http://elsewhere' })).status, (await post({ method: 'ping' }, { 'sec-fetch-site': 'cross-site' })).status], [405, 404, 404])
  console.log('ok: a web page elsewhere cannot talk to it')

  const first = await write('good', GOOD)
  const kit = (await use('kit')).text
  for (const part of ['# Pages for e-ink', 'export const timeline = ({ items', 'export const page = async', '--mm:', 'washing-machine', '"example":"glance"']) assert.ok(kit.includes(part), part)
  const example = await use('kit', { example: 'glance' })
  assert.ok(example.picture && example.text.includes('=== index.html') && example.text.includes('=== sample.json'))
  assert.ok((await use('kit', { example: '../rules.md' })).isError)
  await use('write_dashboard', { dashboard: 'copy', files: Object.fromEntries(example.text.split(/^=== /m).slice(1).map((one) => [one.slice(0, one.indexOf('\n')), one.slice(one.indexOf('\n') + 1)])) })
  assert.match((await use('look', { dashboard: 'copy', width: 800, height: 480 })).text, /No mistakes found/)
  console.log('ok: an agent gets the kit, and a copy of an example is a good page')

  await write('bad', BAD)
  const bad = (await use('look', { dashboard: 'bad' })).text
  for (const problem of ['"tiny words" is too small to read: 12 px', '"a very long sentence" is cut off', 'px higher than the screen', '"one over" and "the other" are on top', 'nope.png', "reading 'x'"]) assert.ok(bad.includes(problem), `${problem}: ${bad}`)
  assert.ok(!bad.includes('The box with'), 'a finger scrolls it')
  assert.ok(!bad.includes('large enough'), bad)
  await write('restless', RESTLESS)
  assert.match((await use('look', { dashboard: 'restless' })).text, /never comes to rest/)
  await write('stuck', '<body><script>for (;;);</script>')
  assert.match((await use('look', { dashboard: 'stuck' })).text, /did not open/)
  console.log('ok: what is wrong with a page is said in words')

  const machine = await pretendMcp()
  assert.match((await use('connections')).text, /"id":"ha".*"isConnected":false/)
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/connections`, { method: 'POST', body: JSON.stringify({ address: machine.url, key: MCP_KEY }) })).status, 200)
  const { id } = JSON.parse((await use('connections')).text.split('\n')[0])
  assert.match((await use('try_action', { connection: id, action: 'get_washing' })).text, /"left":40/)
  assert.match((await use('try_action', { connection: id, action: 'start_washing' })).text, /Only pretended/)
  await use('write_dashboard', { dashboard: 'washing', files: {
    'dashboard.json': JSON.stringify({ name: 'Washing', uses: { [id]: ['get_washing', 'start_washing', 'fail'] } }),
    'sample.json': JSON.stringify({ [id]: { get_washing: { left: 0 } } }),
    'index.html': `<!doctype html><body style="margin:0;font:600 100px system-ui"><script>
      aplat.follow('${id}', 'get_washing', {}, ({ answer }) => { document.body.innerHTML = answer.left ? '<div style="height:100vh;background:#000">' : 'done' })
      aplat.follow('${id}', 'fail', {}, () => {})
      aplat.follow('${id}', 'leak', {}, () => {})
      aplat.call('${id}', 'start_washing', {})
    </script>`,
  } })
  const isBlack = ({ picture }: { picture?: string }) => nativeImage.createFromBuffer(Buffer.from(picture!, 'base64')).toBitmap()[0] === 0
  const washing = await use('look', { dashboard: 'washing' })
  assert.ok(isBlack(washing) && washing.text.includes('No water') && washing.text.includes('may not use "leak"') && washing.text.includes('no example answer for "fail"'), washing.text)
  assert.ok(!isBlack(await use('look', { dashboard: 'washing', answers: { [id]: { get_washing: { left: 0 } } } })))
  assert.equal(machine.machine.starts, 0)
  assert.ok(washing.text.includes('"action":"start_washing"'), washing.text)
  const asked = machine.heard.filter(({ method }) => method === 'tools/call').length
  const madeUp = await use('look', { dashboard: 'washing', way: 'made-up' })
  assert.ok(!isBlack(madeUp) && madeUp.text.includes(`made up: ${id} get_washing`), madeUp.text)
  assert.match((await use('look', { dashboard: 'washing', state: 'away' })).text, /does not answer/)
  assert.deepEqual([machine.heard.filter(({ method }) => method === 'tools/call').length, machine.machine.starts], [asked, 0])
  console.log('ok: a look has real answers or those that the agent gives, and changes nothing')

  await use('show', { dashboard: 'washing', screen: 'hall' })
  for (let i = 0; i < 100 && !machine.machine.starts; i++) await wait(50)
  assert.equal(machine.machine.starts, 1)

  const api = (path: string, body?: object) => fetch(`http://127.0.0.1:${port}/api/${path}`, body && { method: 'POST', body: JSON.stringify(body) })
  await use('show', { dashboard: 'good', screen: 'hall' })
  /** Else the hall draws it now and then to keep it for when it is alone, and that looks for real. */
  assert.equal((await api('screens/hall', { dashboards: ['good'] })).status, 200)
  const already = machine.machine.starts
  const starts = async () => { await wait(1500); return machine.machine.starts - already }
  const sent = (await use('share', { dashboard: 'washing' })).text
  assert.match(sent, /no example answer for: "fail"/)
  const washes = (await use('dashboards', { dashboard: 'washing' })).text.match(/[0-9a-f]{40}/)![0]
  await use('write_dashboard', { dashboard: 'washing', version: washes, files: { 'dashboard.json': JSON.stringify({ name: 'Washing', uses: { [id]: ['get_washing', 'start_washing'] } }) } })
  const shared = await use('share', { dashboard: 'washing' })
  const asks = () => machine.heard.filter(({ method }) => method === 'tools/call').length
  const before = asks()
  const [, out] = shared.text.match(/ is in (\S+\/shared\/washing)/)!
  host.commit('ada/washing', Object.fromEntries(readdirSync(out).map((name) => [name, readFileSync(`${out}/${name}`)])))
  const taken = await use('take_over', { address: `${host.url}/ada/washing` })
  assert.ok(!isBlack(taken) && taken.text.includes('Can change in'), taken.text)
  assert.deepEqual([asks(), (await api('shared/washing')).status], [before, 400])
  const waits = taken.text.match(/shared-[0-9a-f]+/)![0]
  const { mark, isNew } = await (await api(`shared/${waits}`)).json()
  assert.equal(isNew, true)
  assert.deepEqual([(await api(`shared/${waits}`, { name: 'theirs' })).status, (await api(`shared/${waits}`, { name: 'theirs', mark })).status], [400, 200])
  assert.equal(await starts(), 0)
  await use('show', { dashboard: 'theirs', screen: 'hall' })
  assert.equal(await starts(), 1)
  const [{ version: yes }] = await (await api('dashboards/theirs/versions')).json()
  await api('dashboards/theirs', { version: yes, files: { 'dashboard.json': JSON.stringify({ name: 'Theirs', uses: { [id]: ['get_washing', 'start_washing', 'get_note'] } }), 'index.html': `<body><script>aplat.call('${id}', 'get_note', {}).catch(({ message }) => { document.body.textContent = message })</script>` } })
  await isShown('may not use "get_note"')
  assert.equal(machine.machine.note, null)
  const asksForMore = async () => (await (await api('dashboards')).json()).filter(({ wantsMore }: { wantsMore: boolean }) => wantsMore).map(({ id }: { id: string }) => id)
  assert.deepEqual(await asksForMore(), ['theirs'])
  const again = await (await api('shared/theirs')).json()
  assert.equal(again.isNew, false)
  assert.equal((await api('shared/theirs', { mark: again.mark })).status, 200)
  assert.deepEqual(await asksForMore(), [])
  for (let i = 0; i < 100 && !machine.machine.note; i++) await wait(50)
  assert.equal(machine.machine.note, 'read', 'the screen has the page with its new rights at once')
  await machine.stop()

  const house = await pretendHome()
  assert.equal((await api('connections/house', { kind: 'home-assistant', fields: { url: house.url, token: TOKEN } })).status, 200)
  const done = () => house.heard.filter(({ type }) => type === 'call_service').map(({ domain, service, target }) => `${domain}.${service} ${Object(target).entity_id}`)
  const wishes = [['lock', 'unlock', 'lock.front'], ['scene', 'turn_on', 'scene.other'], ['scene', 'turn_on', 'scene.film'], ['light', 'turn_on', 'light.lamp']]
  const film = { id: 'scene.film', name: 'Film' }
  const files = {
    'dashboard.json': JSON.stringify({ name: 'Film', uses: { ha: ['call_service'] }, choices: { mood: { ask: 'For the film', from: ['ha', 'states', { kind: 'scene' }], example: { id: 'scene.other', name: 'Other' } } } }),
    'index.html': `<body style="font-size:80px"><script type="module">
      const said = await Promise.all(${JSON.stringify(wishes)}.map(([domain, service, entity_id]) => aplat.call('ha', 'call_service', { domain, service, target: { entity_id } }).then(() => 'yes', () => 'no')))
      document.body.textContent = 'said ' + said.join(' ')
    </script>`,
  }
  host.commit('ada/film', files)
  const { id: stranger } = await (await api('shared', { address: `${host.url}/ada/film` })).json()
  const { words } = await (await api(`shared/${stranger}`)).json()
  assert.ok(words.join().includes('Never locks or alarms') && !words.join().includes('scene.other'), words.join())
  assert.match((await use('take_over', { id: stranger, choices: { mood: film } })).text, /Can start scene\.film/)
  await api(`shared/${stranger}`, { name: 'film', mark: (await (await api(`shared/${stranger}`)).json()).mark })
  await use('look', { dashboard: 'film' })
  assert.deepEqual(done(), [], 'neither the look before the yes nor the one after it')
  await use('show', { dashboard: 'film', screen: 'hall' })
  await isShown('said no no yes yes')
  assert.deepEqual(done().toSorted(), ['light.turn_on light.lamp', 'scene.turn_on scene.film'])
  await use('write_dashboard', { dashboard: 'copied', files })
  await use('show', { dashboard: 'copied', screen: 'bed' })
  await isShown('said no no no no', screens[1])
  assert.equal(done().length, 2)
  const phones = () => house.notify('screen-attic', { message: 'Hello' })
  assert.equal(phones(), false)
  assert.equal((await api('screens', { name: 'Attic', model: 'trmnl' })).status, 200)
  for (let i = 0; i < 100 && !phones(); i++) await wait(50)
  assert.ok(phones(), 'a new screen has its device at once')
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/screens/attic`, { method: 'DELETE' })).status, 200)
  await wait(500)
  assert.equal(phones(), false)
  console.log('ok: Home Assistant knows a new screen without a restart')
  await house.stop()
  console.log('ok: a dashboard from someone else asks nothing before a yes, and after it only what the yes was for, and never a lock')
  console.log('ok: a real screen is live')

  for (const screen of ['hall', 'bed']) await use('show', { dashboard: 'good', screen })
  await isShown('12:30')
  await write('good', GOOD.replace('12:30', '12:31'), first)
  await wait(500)
  for (const screen of screens) screen.reload('good')
  await wait(1500)
  await isShown('12:30')
  await use('show', { dashboard: 'good', screen: 'hall' })
  await isShown('12:31')
  screens[1].reload('good')
  await wait(1500)
  await isShown('12:30', screens[1])
  console.log('ok: each screen keeps its version, also when it loads again, until the newest is shown on it')

  const added = await (await api('screens', { name: 'Shelf', model: 'other', size: { width: 825, height: 600, inches: 7, shades: 16 }, turn: 90 })).json()
  assert.deepEqual([added.id, added.panel.width, added.panel.height, added.dashboard, screens.length], ['shelf', 600, 824, null, 3])
  const started = await (await api('dashboards', { example: 'month' })).json()
  assert.equal((await api('screens/shelf', { dashboard: started.id })).status, 200)
  await isShown('We', screens[2])
  const { path } = await (await api('screens/shelf/invite', {})).json()
  const onShelf = await fetch(`http://127.0.0.1:${port}${path}`)
  assert.deepEqual([onShelf.status, nativeImage.createFromBuffer(Buffer.from(await onShelf.arrayBuffer())).getSize()], [200, { width: 824, height: 600 }])
  const size = { width: 800, height: 480, dpi: 124, shades: 2, touch: 1, live: 0 }
  const drawn = await fetch(`http://127.0.0.1:${port}/drawings/${started.version}.${started.id}.png?${new URLSearchParams(Object.entries(size).map(([name, value]) => [name, String(value)]))}`)
  assert.deepEqual([drawn.status, drawn.headers.get('content-type')], [200, 'image/png'])
  const preview = await (await api('previews', { example: 'cook', ...size, width: 1872, height: 1404, dpi: 227, live: 1 })).json()
  const see = async (after: number) => {
    const next = await fetch(`http://127.0.0.1:${port}/previews/${preview.id}.png?after=${after}`)
    return { number: Number(next.headers.get('x-number')), bytes: Buffer.from(await next.arrayBuffer()) }
  }
  let last = await see(0)
  for (let next = last; next.number; next = await Promise.race([see(last.number), wait(1500).then(() => ({ number: 0, bytes: last.bytes }))])) last = next
  for (const phase of ['down', 'up']) assert.equal((await api(`previews/${preview.id}`, { phase, x: 1550, y: 380 })).status, 200)
  const pressed = await see(last.number)
  assert.ok(pressed.number > last.number && !pressed.bytes.equals(last.bytes))
  await fetch(`http://127.0.0.1:${port}/api/previews/${preview.id}`, { method: 'DELETE' })
  assert.equal((await fetch(`http://127.0.0.1:${port}/previews/${preview.id}.png?after=0`)).status, 503)
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/screens/shelf`, { method: 'DELETE' })).status, 200)
  assert.deepEqual([screens.length, (await fetch(`http://127.0.0.1:${port}${path}`)).status], [2, 404])
  console.log('ok: a screen comes and goes while the server runs, and a preview works like one')
}

app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})
process.on('uncaughtException', (error) => { console.error(error); app.exit(1) })
app.whenReady().then(run).then(() => app.exit(0), (error) => { console.error(error); app.exit(1) })
