/** Whether all stems of a text are equally wide once it is black and white, for the sizes of Home, of the kit and of the keyboard. White letters on black come out half a pixel wider and are not even. In `server/`: `electron test/stems.ts`. */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { BrowserWindow, app } from 'electron'
import './temp.ts'
import { devices } from '@elsmr/eink-devices'

/** This part of the stems has to have the usual width. */
const EVEN = 0.9
const [WIDTH, HEIGHT] = [2000, 1400]
const pathOf = (name: string) => fileURLToPath(new URL(`../../${name}`, import.meta.url))
const textOf = (name: string) => readFileSync(pathOf(name), 'utf8')
const linkTo = (name: string) => `<link rel="stylesheet" href="${pathToFileURL(pathOf(name))}">`
const LINE = 'lin'.repeat(30)

const HOME = 'dashboards/home/style.css'
/** `--text: 430 48px/1.3 Inter`, all sizes of Home. */
const sizes = [...textOf(HOME).matchAll(/--([a-z-]+): (\d+ \d+px\/[\d.]+ Inter)/g)].map(([, name, font]) => [name, font])
assert.ok(sizes.length > 5)

const MM = devices['reterminal-e1003'].dpi / 25.4
const PAGES = {
  Home: `${linkTo(HOME)}<main id="screen" style="width:${WIDTH}px">${sizes.map(([name, font]) => `<p data-name="${name}" style="font:${font}">${LINE}</p>`).join('')}</main>`,
  'The kit': `${linkTo('packages/aplat-kit/kit.css')}<style>:root { --mm: ${MM}px } main { display: block; height: auto; padding: 0 } h1, h2 { display: block; border: 0; padding: 0 }</style><main><p data-name="text">${LINE}</p><p><b data-name="bold">${LINE}</b></p><p><small data-name="small">${LINE}</small></p><p><small><b data-name="small and bold">${LINE}</b></small></p><h1 data-name="title">${LINE}</h1></main>`,
  'The keyboard': `${linkTo(HOME)}<div id="keys"></div><script>
    keys.attachShadow({ mode: 'open' }).innerHTML = ${JSON.stringify(`<style>${textOf('packages/aplat-kit/keyboard.css')} * { max-width: none !important; justify-content: start; place-items: center start; padding: 0 !important; margin: 0 !important }</style><div class="keys"><button data-name="key">${LINE}</button></div><div class="keys"><button class="small" data-name="small key">${LINE}</button></div><div class="words" style="display:block"><button data-name="word">${LINE}</button></div><div class="pad" style="display:block"><button data-name="digit">${LINE}</button></div>`)}
    keys.style.setProperty('--mm', '${MM}px')</script>`,
}

const run = async () => {
  const window = new BrowserWindow({ show: false, frame: false, width: WIDTH, height: HEIGHT, enableLargerThanScreen: true, webPreferences: { offscreen: { deviceScaleFactor: 1 }, backgroundThrottling: false } })
  const page = window.webContents
  const file = `${mkdtempSync(`${tmpdir()}/stems-`)}/page.html`
  const uneven: string[] = []
  for (const [where, html] of Object.entries(PAGES)) {
    writeFileSync(file, `<!doctype html><meta charset="utf-8">${html}<style>p, h1, button, b, small { white-space: nowrap !important; -webkit-line-clamp: none !important }</style>`)
    await window.loadFile(file)
    const count = await page.executeJavaScript(`document.fonts.load('500 20px Inter').then(() => { all = [...document.querySelectorAll('[data-name]'), ...document.querySelector('#keys')?.shadowRoot.querySelectorAll('[data-name]') ?? []]; return all.length })`)
    for (let i = 0; i < count; i++) {
      const { name, size, weight, x, y } = await page.executeJavaScript(`(() => {
        const one = all[${i}]
        for (const other of all) other.style.visibility = other === one ? 'visible' : 'hidden'
        scrollTo(0, 0); document.body.style.overflow = 'visible'; one.scrollIntoView({ block: 'center' })
        const range = document.createRange(); range.selectNodeContents(one)
        const { left, top, height } = range.getBoundingClientRect(), { fontSize, fontWeight } = getComputedStyle(one)
        return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done({ name: one.dataset.name, size: parseFloat(fontSize), weight: fontWeight, x: Math.ceil(left), y: Math.round(top + height / 2 + parseFloat(fontSize) * 0.1) }))))
      })()`)
      await page.capturePage()
      const row = (await page.capturePage({ x: 0, y, width: WIDTH, height: 1 })).toBitmap()
      const pixels = Array.from({ length: WIDTH - x }, (_, at) => (row[(x + at) * 4 + 1] >= 128 ? '1' : '0')).join('')
      const stems = pixels.split('1').filter(Boolean).slice(1, -1).map((run) => run.length)
      const usual = Number(Object.entries(Object.groupBy(stems, (width) => width)).toSorted(([, a], [, b]) => b!.length - a!.length)[0]?.[0])
      const share = stems.filter((width) => width === usual).length / stems.length
      console.log(`${where}, ${name}: ${size}px at ${weight}, ${Math.round(share * 100)} % of ${stems.length} stems are ${usual} wide`)
      if (!(share >= EVEN && stems.length > 10)) uneven.push(`${where}, ${name}`)
    }
  }
  assert.deepEqual(uneven, [])
}

app.setPath('userData', mkdtempSync(`${tmpdir()}/stems-data-`))
app.disableHardwareAcceleration()
app.dock?.hide()
app.whenReady().then(run).then(() => app.exit(0), (error) => { console.error(error); app.exit(1) })
