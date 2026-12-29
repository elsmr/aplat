/** From one finger on the glass to a page that scrolls, on the pretend screen, and how fast. In `server/`: `electron test/scroll.ts <folder for pictures>`. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { BrowserWindow, app } from 'electron'
import './temp.ts'
import { serve } from '../src/server.ts'
import { readSettings } from '../src/settings.ts'

const PAGE = `<!doctype html><meta charset="utf-8"><title>Scroll</title>
<style>
  body { margin: 0; font: 500 48px system-ui; background: #fff; height: 1404px; overflow: hidden; position: relative }
  .list { position: absolute; left: 80px; top: 60px; width: 900px; height: 900px; overflow: auto; margin: 0; padding: 0; scroll-snap-type: none }
  .list button { display: flex; align-items: center; width: 100%; height: 140px; border: 0; border-bottom: 4px solid; background: none; font: inherit } .list button:active { background: #000; color: #fff }
  .strip { position: absolute; left: 80px; top: 1000px; width: 1700px; height: 340px; overflow-x: auto; overflow-y: hidden; scroll-snap-type: none } .strip svg { display: block }
  .slide { position: absolute; left: 1100px; top: 60px; width: 200px; height: 700px; border: 4px solid; touch-action: none }
  .plain { position: absolute; left: 1400px; top: 60px; width: 400px; height: 700px; border: 4px solid }
</style>
<body><script>
  const told = []
  const draw = () => {
    document.body.innerHTML = '<div class="list" data-scroll="list">' + Array.from({ length: 40 }, (_, i) => '<button data-hold="' + i + '">Row ' + i + (i === 4 ? '<input type="range">' : '') + '</button>').join('')
      + '</div><div class="strip" data-scroll="strip"><svg width="3400" height="340">' + Array.from({ length: 48 }, (_, i) => '<rect x="' + (i * 70 + 10) + '" y="' + (i * 53 % 200) + '" width="50" height="340"/>').join('') + '</svg></div><div class="slide"></div><div class="plain"></div>'
  }
  draw()
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'click', 'hold']) addEventListener(type, ({ clientX }) => told.push(type + (clientX < 0 ? ' outside' : '')))
</script>`
/** The same list, and one in the middle of the page, but they turn. */
const TURNS = PAGE.replaceAll('; scroll-snap-type: none', '').replace('</style>', `
  .list { left: 1000px; width: 750px } .among { position: absolute; left: 80px; top: 60px; width: 500px; height: 900px; overflow: auto; font-size: 60px } .among p { margin: 0; padding: 20px 0 } .beside { position: absolute; left: 600px; top: 60px; width: 380px; height: 900px; background: #000 } .strip { height: 300px } .slide, .plain { display: none }
</style>`).replace("</div><div class=\"strip\"", `</div><div class="among" data-scroll="among">' + Array.from({ length: 15 }, (_, i) => '<h2>Head ' + i + '</h2><p>Text ' + i + ' word'.repeat(5 + i * 7 % 30) + '</p>').join('') + '</div><div class="beside"></div><div class="strip"`)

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

type Spot = readonly [x: number, y: number]

const run = async () => {
  const [folder, port, pictures] = [mkdtempSync(`${tmpdir()}/scroll-`), await freePort(), process.argv.slice(2).find((one) => one.startsWith('/'))]
  const file = `${folder}/screens.json`
  const log = console.log
  console.log = () => {}
  writeFileSync(file, JSON.stringify({ port, screens: [], pretend: { url: 'http://127.0.0.1:1/' }, mayChange: true }))
  const { screens: [screen] } = await serve(readSettings(readFileSync(file, 'utf8')), file)
  const command = async (path: string, body: object) => assert.equal((await fetch(`http://127.0.0.1:${port}/api/${path}`, { method: 'POST', body: JSON.stringify(body) })).status, 200)
  await command('dashboards/scroll', { version: null, files: { 'dashboard.json': '{"name":"Scroll"}', 'index.html': PAGE } })
  await command('dashboards/turns', { version: null, files: { 'dashboard.json': '{"name":"Turns"}', 'index.html': TURNS } })
  await command('screens/pretend', { dashboards: ['scroll'] })

  const window = new BrowserWindow({ show: false, width: 1400, height: 1120, webPreferences: { offscreen: true, backgroundThrottling: false } })
  await window.loadURL(`http://127.0.0.1:${port}/pretend`)
  /** All that comes to the screen, as [kind, bytes, width, height, ms]. An area that shows at once is a picture too, like a `show`. */
  await window.webContents.executeJavaScript(`came = []
    WebSocket.prototype.send = ((send) => function (data) {
      if (!this.isWatched) { this.isWatched = true; this.addEventListener('message', ({ data }) => { const view = new DataView(data); if (data.byteLength > 12) came.push([view.getUint8(0) === 4 && view.getUint8(13) === 0 ? 11 : view.getUint8(0), data.byteLength, view.getUint16(9, true), view.getUint16(11, true), performance.now()]) }) }
      return send.call(this, data)
    })(WebSocket.prototype.send); 0`)

  const inPage = async (code: string): Promise<any> => screen.page()?.mainFrame.executeJavaScript(code).catch(() => null)
  const told = async () => { await wait(60); return inPage('told.splice(0)') }
  const at = (what: string): Promise<number> => inPage(`document.querySelector('.${what}').${what === 'strip' ? 'scrollLeft' : 'scrollTop'}`)
  const touch = (...spots: Spot[]) => screen.touch(spots.map(([x, y], id) => ({ id, x, y, size: 20 })))
  /** Like a hand: 60 places a second. */
  const go = async ([x, y]: Spot, [toX, toY]: Spot, ms: number) => {
    const steps = Math.round(ms / 16)
    for (let i = 1; i <= steps; i++) { touch([Math.round(x + (toX - x) * i / steps), Math.round(y + (toY - y) * i / steps)]); await wait(16) }
  }
  const drag = async (from: Spot, to: Spot, ms = 400) => { touch(from); await go(from, to, ms); touch(); await wait(200) }
  const back = async () => { await inPage(`for (const one of document.querySelectorAll('[data-scroll]')) one.scrollTo(0, 0); told.length = 0`); await wait(100) }
  const isRight = async () => {
    const [sent, page] = await Promise.all(['sent', 'page'].map(async (name) => Buffer.from(await (await fetch(`http://127.0.0.1:${port}/screens/pretend/${name}.png`)).arrayBuffer())))
    return sent.equals(page)
  }
  const draw = async (name: string) => {
    if (!pictures) return
    await until('the picture is right', isRight)
    mkdirSync(pictures, { recursive: true })
    writeFileSync(`${pictures}/${name}.png`, Buffer.from(await (await fetch(`http://127.0.0.1:${port}/screens/pretend/sent.png`)).arrayBuffer()))
  }

  await until('the page is there', () => inPage(`typeof told === 'object'`))
  await until('the screen has it', isRight)
  await draw('start')

  await drag([400, 800], [400, 300])
  assert.equal(await at('list'), 500, 'one to one')
  assert.deepEqual(await told(), [], 'nothing gets pressed, held or clicked')
  await draw('list')
  await drag([400, 300], [400, 900])
  assert.equal(await at('list'), 0, 'not further than the start')
  touch([400, 800])
  await wait(20)
  touch([400, 776])
  await wait(60)
  touch()
  assert.equal(await at('list'), 0)
  assert.deepEqual(await told(), ['pointerdown', 'pointerup', 'click'], 'less than 3 mm is a tap')
  log('ok: a list follows the finger one to one, and a small move is still a tap')

  await wait(200)
  touch([400, 800])
  await wait(400)
  await go([400, 800], [400, 500], 200)
  touch()
  assert.equal(await at('list'), 300)
  assert.deepEqual(await told(), ['pointerdown', 'pointerup outside'], 'what was pressed is let go, and nothing is held')
  await back()
  await drag([1500, 1200], [700, 1210])
  assert.deepEqual([await at('strip'), await at('list')], [800, 0])
  await draw('strip')
  await drag([1500, 1200], [1510, 1050])
  assert.equal(await at('strip'), 800, 'up and down is not sideways')
  await back()
  log('ok: a finger that rested first scrolls too, and a strip goes sideways')

  await drag([1200, 600], [1200, 200])
  const slid = await told()
  assert.deepEqual([slid[0], slid.at(-1), slid.filter((one: string) => one === 'pointermove').length > 5], ['pointerdown', 'pointerup outside', true])
  await drag([1600, 600], [1600, 200])
  assert.equal((await told())[0], 'pointerdown', 'where nothing scrolls, the page gets the finger')
  const [left, top] = await inPage(`(({ left, top, height }) => [Math.round(left + 20), Math.round(top + height / 2)])(document.querySelector('input').getBoundingClientRect())`)
  await drag([left, top], [left + 100, top])
  assert.equal((await told())[0], 'pointerdown', 'a range is a slider')
  await drag([left, top], [left, top - 300])
  assert.equal(await at('list'), 300, 'and scrolls the other way')
  await back()
  log('ok: a slider keeps its finger')

  touch([400, 800])
  await go([400, 800], [400, 700], 80)
  touch([400, 700], [600, 700])
  await wait(20)
  for (let i = 1; i < 10; i++) { touch([400 - i * 30, 700], [600 - i * 30, 700]); await wait(16) }
  touch()
  await wait(300)
  assert.equal(await at('list'), 0, 'a second finger that lands a little late takes it back')
  touch([400, 800], [600, 800])
  for (let i = 1; i < 10; i++) { touch([400, 800 - i * 30], [600, 800 - i * 30]); await wait(16) }
  touch()
  await wait(300)
  assert.equal(await at('list'), 0, 'two fingers do not scroll')
  log('ok: two fingers stay a gesture')

  await inPage(`again = setInterval(draw, 50); 0`)
  await drag([400, 800], [400, 300], 700)
  await wait(200)
  assert.equal(await at('list'), 500, 'a page that draws itself anew all the time, also under the finger')
  await inPage(`clearInterval(again); document.querySelector('.list').dataset.scroll = 'other'; draw(); 0`)
  await back()
  log('ok: where it stands stays when the page draws itself anew')

  /** What comes to the glass from before the finger lands until the picture is right. */
  const measured = async (what: string, act: () => Promise<void>) => {
    await until('rest', isRight)
    await wait(1500)
    await window.webContents.executeJavaScript('came.length = 0')
    const began: number = await window.webContents.executeJavaScript('performance.now()')
    await act()
    const lifted: number = await window.webContents.executeJavaScript('performance.now()')
    await until('the last picture is right', isRight)
    const right: number = await window.webContents.executeJavaScript('performance.now()')
    await wait(1500)
    assert.ok(await isRight())
    assert.equal(await window.webContents.executeJavaScript(`document.querySelector('canvas').dataset.mistakes ?? 0`), 0)
    const came: [number, number, number, number, number][] = await window.webContents.executeJavaScript('came')
    const shows = came.filter(([kind]) => kind === 11)
    const area = shows.reduce((sum, [, , width, height]) => sum + width * height, 0) / 1872 / 1404
    const bytes = came.reduce((sum, [, size]) => sum + size, 0)
    log(`measured: ${what}, the finger was there for ${Math.round(lifted - began)} ms. ${shows.length} pictures, together ${area.toFixed(1)} times the glass, ${Math.round(bytes / 1024)} KB, the last begins ${Math.round((shows.at(-1)?.[4] ?? 0) - lifted)} ms after the finger, right after ${Math.round(right - lifted)} ms`)
    return shows
  }
  for (const [what, from, to] of [['list', [400, 900], [400, 100]], ['strip', [1600, 1200], [200, 1200]]] as const) for (const ms of [300, 1000]) {
    await measured(`${what}, free`, async () => { touch(from); await go(from, to, ms); touch() })
    await back()
  }

  await command('screens/pretend', { dashboards: ['turns'] })
  await until('the lists that turn are there', () => inPage(`document.querySelector('.among') !== null`))
  await until('the screen has them', isRight)
  await wait(500)
  const seen = (what: string): Promise<string[]> => inPage(`(() => { const list = document.querySelector('.${what}'), { left, width, top, height } = list.getBoundingClientRect()
    const rows = [...list.querySelectorAll('button, p')].filter((row) => { const box = row.getBoundingClientRect(); return [box.top + 3, box.bottom - 3].some((y) => row.contains(document.elementFromPoint(left + 20, y))) })
    return rows.map((row) => { const box = row.getBoundingClientRect(); return row.textContent.slice(0, 7) + (row.contains(document.elementFromPoint(left + 20, box.top + 3)) && row.contains(document.elementFromPoint(left + 20, box.bottom - 3)) ? '' : ' cut') }) })()`)
  const rowsFrom = (first: number) => Array.from({ length: 6 }, (_, i) => `Row ${first + i}`)
  assert.deepEqual(await seen('list'), rowsFrom(0), 'whole rows from the start')
  assert.ok(!(await seen('among')).some((row) => row.endsWith('cut')))
  await draw('turns')
  await drag([1300, 800], [1300, 700], 200)
  assert.deepEqual(await seen('list'), rowsFrom(6), 'a short way is one turn')
  assert.deepEqual(await told(), [], 'nothing gets pressed, held or clicked')
  await drag([1300, 900], [1300, 100], 800)
  assert.deepEqual(await seen('list'), rowsFrom(12), 'and a long way too')
  touch([1300, 800])
  await go([1300, 800], [1300, 540], 200)
  await wait(100)
  assert.deepEqual(await seen('list'), rowsFrom(18), 'after a quarter it does not wait for the finger to lift')
  await go([1300, 540], [1300, 700], 200)
  touch()
  await wait(200)
  assert.deepEqual(await seen('list'), rowsFrom(18))
  touch([1300, 800])
  await go([1300, 800], [1300, 700], 100)
  await go([1300, 700], [1300, 795], 100)
  touch()
  await wait(200)
  assert.deepEqual(await seen('list'), rowsFrom(18), 'who goes back changed their mind')
  await inPage('draw(); 0')
  await wait(100)
  assert.deepEqual(await seen('list'), rowsFrom(18), 'a page that draws itself anew')
  await inPage('again = setInterval(draw, 50); 0')
  touch([1300, 800])
  await go([1300, 800], [1300, 700], 300)
  assert.deepEqual(await seen('list'), rowsFrom(18), 'also under the finger, and then a short way does not turn yet')
  touch()
  await wait(200)
  assert.deepEqual(await seen('list'), rowsFrom(24))
  await inPage('clearInterval(again); 0')
  for (let i = 0; i < 5; i++) await drag([1300, 800], [1300, 600], 100)
  assert.deepEqual(await seen('list'), rowsFrom(34), 'the last page is full and ends with the last row')
  await draw('turns-end')
  log('ok: a list turns by whole rows, once for a finger')

  const tap = async (x: number, y: number) => { touch([x, y]); await wait(40); touch(); await wait(200) }
  await tap(1811, 540)
  assert.deepEqual(await seen('list'), rowsFrom(30), 'the only way there is')
  await tap(1811, 440)
  assert.deepEqual(await seen('list'), rowsFrom(24))
  await tap(1811, 570)
  assert.deepEqual(await seen('list'), rowsFrom(30))
  assert.deepEqual(await told(), [], 'the page hears nothing of the dots')
  const start = await seen('among')
  await tap(330, 915)
  const next = await seen('among')
  assert.notDeepEqual(next, start, 'under a list that has something beside it')
  assert.ok(!next.some((row) => row.endsWith('cut')))
  log('ok: a tap on the dots turns too, up or down')

  touch([1300, 800])
  await go([1300, 800], [1300, 700], 80)
  touch([1300, 700], [1500, 700])
  await wait(20)
  for (let i = 1; i < 10; i++) { touch([1300 - i * 30, 700], [1500 - i * 30, 700]); await wait(16) }
  touch()
  await wait(300)
  assert.deepEqual(await seen('list'), rowsFrom(30), 'a second finger that lands a little late takes it back')
  await drag([1500, 1200], [1200, 1210])
  assert.ok(await at('strip') > 1000, 'sideways too')
  await draw('turns-strip')
  await back()
  await wait(300)
  assert.deepEqual(await seen('list'), rowsFrom(0), 'a page that moves it itself')
  await drag([1300, 850], [1300, 450])
  assert.deepEqual((await measured('list, turns', async () => { touch([1300, 850]); await go([1300, 850], [1300, 450], 300); touch() })).length, 1, 'one picture for a turn')
  await wait(600)
  assert.equal((await measured('list, turns with a tap', () => tap(1811, 570))).length, 1)
  assert.equal((await measured('list, turns with a flick', () => drag([1300, 850], [1300, 750], 80))).length, 1)
}

process.on('uncaughtException', (error) => { console.error(error); app.exit(1) })
app.setPath('userData', mkdtempSync(`${tmpdir()}/scroll-data-`))
app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})
app.whenReady().then(run).then(() => app.exit(0), (error) => { console.error(error); app.exit(1) })
