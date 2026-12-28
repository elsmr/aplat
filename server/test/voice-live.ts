/** From a tap and a voice to a text in a field, on the pretend screen. In `server/`: `electron test/voice-live.ts <folder with the model> <sound.wav> <what is said in it> <folder for pictures>`. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { BrowserWindow, app } from 'electron'
import { serve } from '../src/server.ts'
import { readSettings } from '../src/settings.ts'

const [model, sound, said, pictures] = process.argv.slice(-4)
const PAGE = `<!doctype html><meta charset="utf-8"><title>Voice</title>
<style>body { margin: 0; padding: 80px 112px; font: 500 48px system-ui; background: #fff } input { display: block; width: 1000px; height: 124px; font: inherit; margin-bottom: 40px }</style>
<input id="text" list="food"><input id="password" type="password"><datalist id="food"><option value="Gehakt"><option value="Crème fraîche"></datalist>
<script>
  told = []
  for (const type of ['compositionstart', 'compositionupdate', 'compositionend']) addEventListener(type, ({ type }) => told.push(type))
  addEventListener('focusin', () => setTimeout(() => document.querySelector('[popover]')?.shadowRoot.querySelector('[data-does=listen]')?.click(), 300))</script>`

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
  const [folder, port] = [mkdtempSync(`${tmpdir()}/voice-`), await freePort()]
  const file = `${folder}/screens.json`
  const logged: string[] = []
  const log = console.log
  console.log = (...words) => { logged.push(words.join(' ')) }
  writeFileSync(file, JSON.stringify({ port, screens: [], pretend: { url: 'http://127.0.0.1:1/' }, mayChange: true }))
  const { screens: [screen] } = await serve(readSettings(readFileSync(file, 'utf8')), file)
  const command = async (path: string, body: object) => assert.equal((await fetch(`http://127.0.0.1:${port}/api/${path}`, { method: 'POST', body: JSON.stringify(body) })).status, 200)
  await command('dashboards/voice', { version: null, files: { 'dashboard.json': '{"name":"Voice"}', 'index.html': PAGE } })
  await command('screens/pretend', { dashboards: ['voice'] })
  const window = new BrowserWindow({ show: false, width: 1400, height: 1120, webPreferences: { offscreen: true, backgroundThrottling: false } })
  await window.loadURL(`http://127.0.0.1:${port}/pretend`)
  const inGlass = (code: string) => window.webContents.executeJavaScript(code)
  await inGlass(`heard = []; WebSocket.prototype.send = ((send) => function (data) { const bytes = new Uint8Array(data.buffer ?? data); if (bytes[0] === 23) heard.push(bytes.slice()); return send.call(this, data) })(WebSocket.prototype.send); 0`)

  const inPage = (code: string) => screen.page()?.mainFrame.executeJavaScript(code).catch(() => null)
  const KEYS = `document.querySelector('[popover]')?.shadowRoot`
  const has = (find: string) => inPage(`Boolean(${find})`)
  const does = (what: string) => `(${KEYS})?.querySelector('[data-does=${what}]')`
  const tap = async (find: string) => {
    await until(find, () => has(find))
    const spot: Spot = await inPage(`(({ left, right, top, bottom }) => ({ x: (left + right) / 2, y: (top + bottom) / 2 }))((${find}).getBoundingClientRect())`)
    const { left, top, by } = await inGlass(`(({ left, top, width }) => ({ left, top, by: width / ${screen.panel.width} }))(document.querySelector('body > div canvas').getBoundingClientRect())`)
    const at = { x: Math.round(left + spot.x * by), y: Math.round(top + spot.y * by) }
    window.webContents.sendInputEvent({ type: 'mouseDown', ...at, button: 'left', clickCount: 1 })
    await wait(60)
    window.webContents.sendInputEvent({ type: 'mouseUp', ...at, button: 'left', clickCount: 1 })
  }
  const field = (id: string) => `document.querySelector('#${id}')`
  const value = () => inPage(`${field('text')}.value`)
  const draw = async (name: string) => {
    mkdirSync(pictures, { recursive: true })
    writeFileSync(`${pictures}/${name}.png`, Buffer.from(await (await fetch(`http://127.0.0.1:${port}/screens/pretend/sent.png`)).arrayBuffer()))
  }
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

  await until('the page is there', () => has(field('text')))
  await tap(field('text'))
  await until('the keyboard', () => has(does('go')))
  assert.equal(await has(does('listen')), false)
  log('ok: without the model there is no key for it')
  await inPage(`${field('text')}.blur()`)
  await until('the keyboard is away', () => inPage(`!${KEYS}`))

  symlinkSync(model, `${file}.speech`)
  await tap(field('text'))
  await until('the key', () => has(does('listen')))
  await wait(1500)
  assert.equal(await has(does('enough')), false)
  await draw('keys')
  await fetch(`http://127.0.0.1:${port}/screens/pretend/touch`, { method: 'POST', body: JSON.stringify([{ ms: 0, fingers: [{ id: 0, size: 20, ...await inPage(`(({ left, right, top, bottom }) => ({ x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) }))(${does('listen')}.getBoundingClientRect())`) }] }, { ms: 60, fingers: [] }]) })
  await until('no', () => inPage(`(${KEYS})?.querySelector('.note')?.textContent === 'Only after a tap'`))
  assert.equal(await inGlass('heard.length'), 0)
  log('ok: a page that clicks the key, and a tap that is not from the glass, turn nothing on')
  await tap(does('quiet'))
  await until('the note is away', () => inPage(`!(${KEYS})?.querySelector('.note')`))

  const began = performance.now()
  await tap(does('listen'))
  await until('Listening', () => has(does('enough')))
  log(`measured: "Listening" in the page after ${Math.round(performance.now() - began)} ms`)
  await until('the first words', value, 6000)
  log(`measured: the first words ${Math.round(performance.now() - began)} ms after the tap, "${await value()}"`)
  assert.ok(await has(does('enough')), 'while it listens')
  assert.deepEqual((await inPage('told')).slice(0, 2), ['compositionstart', 'compositionupdate'], 'the page knows that it may change')
  await wait(700)
  await draw('listening')
  await until('the microphone is off', () => inPage(`!(${KEYS})?.querySelector('.voice')`), 16_000)
  const off = performance.now()
  await until('the text', () => has(does('back')), 10_000)
  log(`measured: all of it ${Math.round(performance.now() - off)} ms after the microphone went off, "${await value()}"`)
  assert.equal(plain(await value()), plain(said))
  await wait(700)
  await draw('text')
  const pieces: number = await inGlass('heard.length')
  await wait(1000)
  assert.equal(await inGlass('heard.length'), pieces, 'it is really off')
  assert.equal(await inGlass('document.title'), 'Pretend screen')
  assert.equal((await inPage('told')).at(-1), 'compositionend')
  assert.ok(!logged.some((line) => plain(line).includes(plain(said))), 'the log does not say what was said')
  assert.ok(readdirSync(folder, { recursive: true }).every((name) => !/\.(wav|pcm|raw)$/.test(String(name))))
  log(`ok: ${pieces} sealed pieces became the text, and then it was off`)
  await tap(does('back'))
  await until('taken back', async () => await value() === '')
  await until('the key rubs again', () => has(does('rub')))
  log('ok: one tap takes it back')

  await tap(does('listen'))
  await until('Listening', () => has(does('enough')))
  await wait(400)
  await tap(does('enough'))
  await until('it is off after a tap', () => inPage(`!(${KEYS})?.querySelector('[data-does=enough]')`), 1000)
  log('ok: a tap ends it')
  await until('the key is free again', () => inPage(`!(${KEYS})?.querySelector('.voice, [data-does=listen][aria-pressed]')`), 10_000)
  await tap(does('listen'))
  await until('Listening', () => has(does('enough')))
  await inPage(`${field('text')}.blur()`)
  await until('it is off with the keyboard', async () => await inGlass('document.title') === 'Pretend screen', 2000)
  log('ok: no keyboard, no microphone')
  await tap(field('password'))
  await until('the keyboard', () => has(does('go')))
  await wait(300)
  assert.equal(await has(does('listen')), false)
  log('ok: not for a password')
}

app.setPath('userData', mkdtempSync(`${tmpdir()}/voice-data-`))
app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})
for (const [name, value] of [['disable-features', 'AudioServiceSandbox'], ['use-fake-device-for-media-stream'], ['use-fake-ui-for-media-stream'], ['use-file-for-fake-audio-capture', `${sound}%noloop`]]) app.commandLine.appendSwitch(name, value)
app.whenReady().then(run).then(() => app.exit(0), (error) => {
  process.stderr.write(`${error.stack}\n`)
  app.exit(1)
})
