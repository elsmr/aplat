/** From fingers on the glass to letters in a page: the keyboard and holding on the pretend screen. In `server/`: `electron test/keys.ts <folder for pictures>`. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { BrowserWindow, app } from 'electron'
import { serve } from '../src/server.ts'
import { readSettings } from '../src/settings.ts'

const PAGE = `<!doctype html><meta charset="utf-8"><title>Keys</title>
<style>
  body { margin: 0; padding: 80px 112px; font: 500 48px system-ui; background: #fff; box-sizing: border-box; height: 100vh; overflow: hidden }
  label { display: block; margin-bottom: 36px } input { display: block; box-sizing: border-box; width: 1000px; height: 124px; font: inherit; border: 4px solid; border-radius: 62px; padding: 0 44px }
  button { font: inherit; padding: 40px; border: 4px solid; background: none } form { position: absolute; left: 112px; bottom: 60px; margin: 0 }
</style>
<label>Name <input id="text" enterkeyhint="next"></label>
<label>How many <input id="number" type="number"></label>
<label>Search <input id="search" type="search" list="food"></label>
<form><label>Password <input id="password" type="password" enterkeyhint="connect"></label></form>
<button id="tile" data-hold="lamp" style="position:absolute;right:112px;top:80px">Lamp</button>
<datalist id="food"><option value="Crème brûlée"><option value="Ice cream"><option value="Pasta"></datalist>
<script>
  told = []
  tile.addEventListener('click', () => told.push('click'))
  addEventListener('hold', ({ target, detail }) => told.push('hold ' + target.id + ' ' + detail))
  addEventListener('submit', (event) => { event.preventDefault(); told.push('submit') })
  for (const type of ['input', 'change']) addEventListener(type, ({ target }) => told.push(type + ' ' + target.id))
</script>`

/** Draws all of itself anew at every letter. */
const KIT = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/kit/kit.css"><main></main>
<script type="module">
  import { html, page } from '/kit/blocks.js'
  let wanted = ''
  const { again } = await page({ draw: () => html\`<div><input name="wanted" id="text" list="food"><datalist id="food"><option value="Salad"><option value="Sausage"><option value="Ice cream"></datalist><p>You want \${wanted}</p><button data-hold="all">All</button></div>\` })
  addEventListener('input', ({ target }) => { wanted = target.value; again() })
  addEventListener('hold', ({ detail }) => { wanted = detail; again() })
  addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); event.target.value = '' } })
</script>`

const freePort = () => new Promise<number>((resolve) => {
  const server = createServer().listen(0, () => { const { port } = server.address() as AddressInfo; server.close(() => resolve(port)) })
})
const until = async (what: string, isTrue: () => unknown, most = 8000) => {
  const end = performance.now() + most
  while (!await isTrue()) {
    assert.ok(performance.now() < end, `waited too long: ${what}`)
    await wait(20)
  }
}

type Spot = { x: number, y: number }

const run = async () => {
  const [folder, port, pictures] = [mkdtempSync(`${tmpdir()}/keys-`), await freePort(), process.argv.slice(2).find((one) => one.startsWith('/'))]
  const file = `${folder}/screens.json`
  const logged: string[] = []
  const log = console.log
  console.log = (...words) => { logged.push(words.join(' ')) }
  writeFileSync(file, JSON.stringify({ port, screens: [], pretend: { url: 'http://127.0.0.1:1/' }, mayChange: true }))
  const { screens: [screen] } = await serve(readSettings(readFileSync(file, 'utf8')), file)
  const command = async (path: string, body: object) => assert.equal((await fetch(`http://127.0.0.1:${port}/api/${path}`, { method: 'POST', body: JSON.stringify(body) })).status, 200)
  await command('dashboards/keys', { version: null, files: { 'dashboard.json': '{"name":"Keys"}', 'index.html': PAGE } })
  await command('dashboards/other', { version: null, files: { 'dashboard.json': '{"name":"Other"}', 'index.html': KIT } })
  await command('screens/pretend', { dashboards: ['keys', 'other'] })

  const window = new BrowserWindow({ show: false, width: 1400, height: 1120, webPreferences: { offscreen: true, backgroundThrottling: false } })
  await window.loadURL(`http://127.0.0.1:${port}/pretend`)
  await window.webContents.executeJavaScript(`changes = 0; WebSocket.prototype.send = ((send) => function (data) { if (new Uint8Array(data.buffer ?? data)[0] === 5) changes++; return send.call(this, data) })(WebSocket.prototype.send); 0`)
  const changes = (): Promise<number> => window.webContents.executeJavaScript('changes')

  const inPage = async (code: string): Promise<any> => screen.page()?.mainFrame.executeJavaScript(code).catch(() => null)
  const HOST = `document.querySelector('[popover]')`
  const KEYS = `${HOST}?.shadowRoot`
  const middle = async (find: string): Promise<Spot> => {
    await until(find, () => inPage(`Boolean(${find})`))
    return inPage(`(({ left, right, top, bottom }) => ({ x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) }))((${find}).getBoundingClientRect())`)
  }
  const finger = ({ x, y }: Spot, id = 0, size = 20) => ({ id, x, y, size })
  const tap = async (spot: Spot, ms = 40) => { screen.touch([finger(spot)]); await wait(ms); screen.touch([]) }
  const key = (sign: string) => middle(`[...(${KEYS})?.querySelectorAll('[data-key]') ?? []].find(({ dataset }) => dataset.key === ${JSON.stringify(sign)})`)
  const does = (what: string) => middle(`(${KEYS})?.querySelector('[data-does=${what}]')`)
  const field = async (id: string) => { await tap(await middle(`document.querySelector('#${id}')`)); await until(`the keyboard for ${id}`, () => inPage(`document.activeElement.id === '${id}' && ${HOST} !== null`)); await wait(100) }
  const valueOf = (id: string) => inPage(`document.querySelector('#${id}').value`)
  const has = async (id: string, value: string) => { await until(`${id} has ${value}, not ${await valueOf(id)}`, async () => await valueOf(id) === value, 2000) }
  const isAway = () => until('the keyboard is away', () => inPage(`${HOST} === null`))
  const told = async () => { await wait(50); return inPage('told.splice(0)') }
  const calm = async () => { for (let before = -1; before !== await changes();) { before = await changes(); await wait(1500) } }
  const draw = async (name: string) => {
    if (!pictures) return
    await calm()
    mkdirSync(pictures, { recursive: true })
    writeFileSync(`${pictures}/${name}.png`, Buffer.from(await (await fetch(`http://127.0.0.1:${port}/screens/pretend/sent.png`)).arrayBuffer()))
  }
  const type = async (word: string, ms: number) => { for (const sign of word) { await tap(await key(sign), 40); await wait(ms - 40) } }

  await until('the page is there', () => inPage(`typeof told === 'object'`))
  const tile = await middle(`document.querySelector('#tile')`)
  await tap(tile)
  assert.deepEqual(await told(), ['click'])
  await tap(tile, 450)
  assert.deepEqual(await told(), ['click'], 'too short')
  await tap(tile, 1500)
  assert.deepEqual(await told(), ['hold tile lamp'], 'once, and lifting is no click')
  screen.touch([finger(tile)])
  await wait(400)
  screen.touch([finger({ x: tile.x + 27, y: tile.y })])
  await wait(400)
  screen.touch([])
  screen.touch([finger(tile)])
  await wait(400)
  screen.touch([finger(tile), finger({ x: tile.x - 200, y: tile.y }, 1)])
  await wait(400)
  screen.touch([])
  await wait(200)
  screen.touch([finger(tile)])
  await wait(400)
  screen.touch([finger(tile, 0, 120)])
  await wait(400)
  screen.touch([])
  assert.deepEqual(await told(), [], 'one that moves, two fingers, a palm')
  await wait(200)
  await tap(tile)
  assert.deepEqual(await told(), ['click'])
  log('ok: holding counts once, not for a finger that moves, a second one or a palm, and lifting then does nothing')

  await field('text')
  await draw('text')
  await calm()
  const before = await changes()
  const word = 'aardappels'
  await type(word, 200)
  await has('text', word)
  await calm()
  log(`measured: a word of ten letters, five a second, sends ${await changes() - before} changes`)
  await draw('typed')
  await tap(await does('rub'))
  await has('text', 'aardappel')
  await tap(await does('shift'))
  await tap(await key('E'))
  await has('text', 'aardappelE')
  await tap(await key('e'), 900)
  await has('text', 'aardappelE')
  await draw('accents')
  await tap(await key('é'))
  await has('text', 'aardappelEé')
  await tap(await does('rub'), 900)
  await has('text', '')
  const fill = (text: string) => inPage(`{ const one = document.querySelector('#text'); one.value = ${JSON.stringify(text)}; one.setSelectionRange(${text.length}, ${text.length}) }; 0`)
  await fill('een twee drie vier vijf')
  await tap(await does('rub'), 2000)
  await has('text', 'een twee drie ')
  await wait(1200)
  await has('text', 'een twee drie ')
  await tap(await does('putBack'))
  await has('text', 'een twee drie vier vijf')
  const rub = await does('rub')
  screen.touch([finger(rub)])
  await wait(800)
  screen.touch([finger({ x: rub.x - 120, y: rub.y })])
  await wait(1500)
  screen.touch([])
  await has('text', 'een twee drie vier ')
  await tap(await key('a'))
  await has('text', 'een twee drie vier a')
  assert.equal(await inPage(`Boolean((${KEYS})?.querySelector('[data-does=putBack]'))`), false, 'only until someone types')
  await fill('een '.repeat(40))
  await tap(await does('rub'), 9000)
  await has('text', '')
  await tap(await does('putBack'))
  await has('text', 'een '.repeat(40))
  await inPage(`document.querySelector('#text').setSelectionRange(0, 8); 0`)
  await tap(await does('rub'), 2000)
  await has('text', 'een '.repeat(38))
  await fill('een twee drie')
  await inPage(`${`(${KEYS})?.querySelector('[data-does=rub]')`}.dispatchEvent(new CustomEvent('hold', { bubbles: true, detail: 'rub' })); 0`)
  await wait(1500)
  assert.equal(await valueOf('text'), 'een twee ', 'a tap with two fingers does not go on for ever')
  await fill('')
  log('ok: holding the last key takes word after word, faster and faster, stops when the finger lifts or slides off, and one tap brings them back')
  log('ok: letters, a capital, an accent by holding, and holding the last key')

  await calm()
  const spots = await Promise.all([...word].map(key))
  const early = await changes()
  for (const [i, spot] of spots.entries()) {
    screen.touch([...(i ? [finger(spots[i - 1], (i - 1) % 5)] : []), finger(spot, i % 5)])
    await wait(30)
    screen.touch([finger({ x: spot.x + 30, y: spot.y + 5 }, i % 5)])
    await wait(30)
  }
  screen.touch([])
  await has('text', word)
  await calm()
  log(`ok: ten letters in ${10 * 60} ms by fingers that overlap and slip are all there, in ${await changes() - early} changes`)

  assert.deepEqual([...new Set(await told())], ['input text'])
  await tap(await does('go'))
  await until('the next field', () => inPage(`document.activeElement.id === 'number' && ${KEYS}.querySelector('.pad') !== null`))
  for (const sign of '12.5') await tap(await key(sign))
  await has('number', '12.5')
  await draw('number')
  await tap(await does('go'))
  await isAway()
  assert.deepEqual([...new Set(await told())], ['change text', 'input number', 'change number'])
  log('ok: the key at the end goes to the next field when the page says so, and a number has a pad')

  await field('search')
  await type('cre', 100)
  assert.deepEqual(await inPage(`[...${KEYS}.querySelectorAll('[data-word]')].map(({ textContent }) => textContent)`), ['Crème brûlée', 'Ice cream'])
  await draw('search')
  await tap(await middle(`${KEYS}.querySelector('[data-word]')`))
  await has('search', 'Crème brûlée')
  await tap(tile)
  await isAway()
  assert.equal((await told()).at(-1), 'click', 'a tap elsewhere closes the keyboard and still counts')
  log('ok: words of the page to choose from, without accents')

  await command('screens/pretend', { keyboard: 'AZERTY' })
  await field('password')
  const [top, bottom] = await inPage(`[${HOST}.getBoundingClientRect().top, document.querySelector('#password').getBoundingClientRect().bottom]`)
  assert.ok(bottom < top, `the field ends at ${bottom}, the keyboard begins at ${top}`)
  assert.equal(await inPage(`${KEYS}.querySelector('[data-key]').dataset.key`), 'a')
  await type('zq', 100)
  await tap(await does('signs'))
  await tap(await key('1'))
  await tap(await does('others'))
  await draw('signs')
  for (const sign of '#%{}[]\\|~_<>^') await tap(await key(sign))
  await tap(await does('others'))
  await tap(await key('2'))
  await has('password', 'zq1#%{}[]\\|~_<>^2')
  await draw('password')
  await tap(await does('go'))
  await isAway()
  assert.equal((await told()).at(-1), 'submit')
  assert.equal(await inPage(`document.documentElement.style.translate`), '')
  log('ok: a field that would be under the keyboard moves up, and a password is typed on AZERTY, as the settings of the screen say')

  await command('screens/pretend', { dashboard: 'other' })
  await until('the other dashboard', () => inPage(`location.host.includes('other')`))
  await wait(1000)
  await field('text')
  assert.equal(await inPage(`${KEYS}.querySelector('[data-key]').dataset.key`), 'a')
  await type('soep', 100)
  await has('text', 'soep')
  await until('the page that is drawn anew', () => inPage(`document.querySelector('p').textContent === 'You want soep' && ${HOST} !== null`))
  screen.touch([finger(await middle(`document.querySelector('[data-hold]')`))])
  await until('the page hears of it before the finger lifts', () => inPage(`document.querySelector('p').textContent === 'You want all'`))
  screen.touch([])
  await isAway()
  await has('text', 'soep')
  log('ok: the letters are those of the screen, and what was typed stays in a page of the kit that draws itself anew')

  await field('text')
  await tap(await does('go'))
  await has('text', '')
  await type('ui', 100)
  await tap(await key(' '))
  await type('sa', 100)
  await tap(await middle(`${KEYS}.querySelector('[data-word=Salad]')`))
  await has('text', 'ui Salad')
  await type(' ice cr', 100)
  await tap(await middle(`${KEYS}.querySelector('[data-word="Ice cream"]')`))
  await has('text', 'ui Salad Ice cream')
  await inPage(`document.body.insertAdjacentHTML('beforeend', '<dialog style="top:900px"><input id="asked"></dialog>'); document.querySelector('dialog').showModal(); 0`)
  await field('asked')
  await type('wie', 100)
  await has('asked', 'wie')
  log('ok: the keyboard stays when the page prevents Enter, and works in a dialog')

  const kept = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => readFileSync(`${one.parentPath}/${one.name}`, 'latin1'))
  for (const one of [word, 'zq1#', 'soep']) assert.ok(![...kept, ...logged].some((text) => text.includes(one)), 'what was typed is nowhere')
  assert.ok(!logged.some((line) => /Touch: drag/.test(line) && !line.includes(` ${tile.y} to `)), 'the log does not say where a key was')
  log('ok: nothing that was typed is in the log or in a file')
}

process.on('uncaughtException', (error) => { console.error(error); app.exit(1) })
app.setPath('userData', mkdtempSync(`${tmpdir()}/keys-data-`))
app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})
app.whenReady().then(run).then(() => app.exit(0), (error) => { console.error(error); app.exit(1) })
