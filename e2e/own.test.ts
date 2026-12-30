import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { files } from './pages.ts'

/** Its upper left quarter is black after a press in there, and white after the next. A press beside it does nothing. */
const PAGE = `<style>body{margin:0;background:#fff}button{position:fixed;left:0;top:0;width:50vw;height:50vh;border:0;background:#fff}.on{background:#000}i{position:fixed;right:0;bottom:0;width:9vw;height:9vh;background:#000}</style><i></i>
<button onclick="this.classList.toggle('on')"></button>`

test('someone says that their own screen has touch, and a press in its browser reaches the dashboard', async () => {
  await using aplat = await startAplat()
  await aplat.ask('dashboards/quarter', { version: null, files: files('Quarter', PAGE) })
  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.open('screens/add')
  await browser.press('Another screen')
  await browser.press('Touch')
  await browser.fill('Name', 'Reader')
  await browser.press('Add')
  await browser.sees('Open this address in its browser')
  await aplat.ask('screens/reader', { dashboard: 'quarter' })
  const [{ touch, panel }] = await aplat.ask('screens')
  assert.deepEqual([touch, panel.touch], [true, true])

  await using reader = await openBrowser(aplat, 'reader')
  const open = async () => reader.open((await aplat.ask('screens/reader/invite', {})).path.slice(1))
  /** Whether this part of the picture is black, from 0 to 1, once it is as it has to be. */
  const shows = (x: number, y: number, isBlack: boolean) => reader.run(`new Promise((done, fail) => {
    const end = performance.now() + 15000
    const look = () => {
      const glass = document.getElementById('glass')
      if (glass?.complete && glass.naturalWidth) {
        const canvas = document.createElement('canvas')
        canvas.width = glass.naturalWidth; canvas.height = glass.naturalHeight
        const pen = canvas.getContext('2d')
        pen.drawImage(glass, 0, 0)
        if (pen.getImageData(canvas.width * ${x}, canvas.height * ${y}, 1, 1).data[0] < 100 === ${isBlack}) return done()
      }
      if (performance.now() > end) return fail(new Error('Never ${isBlack ? "black" : "white"} at ${x}, ${y}: ' + location.pathname))
      setTimeout(look, 30)
    }
    look()
  })`)
  /** Chromium drops a press while a new page is not drawn yet, and Aplat ignores one right after a dashboard came. So it presses again until both heard one. */
  const pressAt = async (x: number, y: number): Promise<void> => {
    const from = aplat.lines()
    const { left, top, width, height } = await reader.run(`(() => { globalThis.isPressed = false; addEventListener('click', () => { isPressed = true }, { once: true, capture: true }); return document.getElementById('glass').getBoundingClientRect().toJSON() })()`)
    await reader.pressAt({ x: Math.round(left + width * x), y: Math.round(top + height * y) })
    if (!await reader.run(`new Promise((done) => setTimeout(() => done(isPressed), 300))`)) return pressAt(x, y)
    const [, became] = await aplat.says(/Touch: (tap|ignored)/, from)
    await reader.run(`new Promise((done) => { const look = () => (isBusy ? setTimeout(look, 20) : done()); look() })`)
    if (became === 'ignored') return pressAt(x, y)
  }
  await reader.resize(900, 1000)
  await open()
  await shows(0.25, 0.25, false)
  await pressAt(0.25, 0.25)
  await shows(0.25, 0.25, true)
  await shows(0.75, 0.25, false)
  await pressAt(0.75, 0.25)
  await pressAt(0.25, 0.25)
  await shows(0.25, 0.25, false)

  // Turned clockwise, the upper left of the page is at the upper right of the glass.
  await aplat.ask('screens/reader', { turn: 90 })
  await open()
  await shows(0.75, 0.25, false)
  await pressAt(0.75, 0.25)
  await shows(0.75, 0.25, true)
  await shows(0.25, 0.25, false)

  await browser.open('screens/reader')
  await browser.press('Device')
  await browser.press('Touch')
  await browser.sees('Saved')
  await open()
  await reader.run(`location.pathname.endsWith('/picture.png') || Promise.reject(new Error(location.pathname))`)
  const key = await reader.run(`new URLSearchParams(location.search).get('key')`)
  assert.equal((await aplat.get(`screens/reader/press?key=${key}&x=9&y=9`, { method: 'POST' })).status, 400)
  assert.deepEqual([...browser.errors(), ...reader.errors()], [])
})
