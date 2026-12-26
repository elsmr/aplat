/**
 * Draws the examples as screens show them, into `pictures/`, and says what is wrong with them.
 * Start it in the root: `server/node_modules/.bin/electron kit/draw.ts`, or only some: `... kit/draw.ts cook week`.
 * `--state=late` (or `broken`, `empty`, `waiting`) draws them with other answers, `--at=2026-12-15T22:30` at another moment, `--out=<folder>` to somewhere else.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, app } from 'electron'
import { TYPES } from '../server/src/dashboards/store.ts'
import { panels } from '../server/src/panels/panel.ts'
import type { Panel } from '../server/src/panels/panel.ts'
import { png } from '../server/src/png.ts'
import { inShades } from '../server/src/screens/picture.ts'

const KIT = fileURLToPath(new URL('.', import.meta.url))
/** The smallest text of the rules, a little less for rounding. In millimetres. */
const SMALLEST = 4
const options = process.argv.slice(process.argv.findIndex((one) => one.endsWith('draw.ts')) + 1)
const option = (name: string) => options.find((one) => one.startsWith(`--${name}=`))?.split('=')[1]
const chosen = options.filter((one) => !one.startsWith('-'))
const out = resolve(option('out') ?? `${KIT}/pictures`)

/** Runs in the page. Gives a sentence for each thing that is wrong. */
const look = (smallest: number, dpi: number) => {
  const short = (text: string) => `"${text.trim().slice(0, 40)}"`
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const texts: { text: string, box: DOMRect, parent: HTMLElement }[] = []
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement!
    if (!walker.currentNode.textContent?.trim() || parent.closest('script, style')) continue
    const range = document.createRange()
    range.selectNodeContents(walker.currentNode)
    for (const box of range.getClientRects()) texts.push({ text: walker.currentNode.textContent, box, parent })
  }
  const small = texts.filter(({ parent }) => parseFloat(getComputedStyle(parent).fontSize) / dpi * 25.4 < smallest).map(({ text }) => `too small: ${short(text)}`)
  const outside = texts.filter(({ box }) => box.left < 0 || box.top < 0 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1).map(({ text }) => `outside the screen: ${short(text)}`)
  const cut = texts.filter(({ box, parent }) => {
    for (let one: HTMLElement | null = parent; one && one !== document.body; one = one.parentElement) {
      const around = one.getBoundingClientRect()
      const slack = box.height * 0.2
      if (getComputedStyle(one).overflow === 'hidden' && (box.bottom > around.bottom + slack || box.right > around.right + 2 || box.top < around.top - slack)) return true
    }
    return false
  }).map(({ text }) => `cut off: ${short(text)}`)
  const inner = ({ box }: { box: DOMRect }) => ({ left: box.left + 1, right: box.right - 1, top: box.top + box.height * 0.22, bottom: box.bottom - box.height * 0.22 })
  const over = texts.flatMap((a, i) => texts.slice(i + 1).filter((b) => {
    const [p, q] = [inner(a), inner(b)]
    return p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom
  }).map((b) => `over each other: ${short(a.text)} and ${short(b.text)}`))
  return [...new Set([...small, ...outside, ...cut, ...over])]
}

const server = createServer(async ({ url, headers }, response) => {
  const { pathname } = new URL(url!, 'http://kit')
  const [, id, path] = pathname.match(/^\/([\w-]+)\/([\w./-]*)$/) ?? []
  const file = id === 'kit' ? path : `examples/${id}/${path || 'index.html'}`
  const bytes = await readFile(resolve(KIT, file)).catch(() => null)
  response.writeHead(bytes ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'text/plain' }).end(bytes ?? `${headers.host} has no ${pathname}`)
})

const draw = async (id: string, name: string, panel: Panel, port: number) => {
  const window = new BrowserWindow({ show: false, frame: false, width: panel.width, height: panel.height, enableLargerThanScreen: true, backgroundColor: '#fff', webPreferences: { offscreen: { deviceScaleFactor: 1 }, partition: 'kit' } })
  window.setContentSize(panel.width, panel.height)
  const said: string[] = []
  window.webContents.on('console-message', ({ level, message }) => { if (level === 'error') said.push(message) })
  const query = new URLSearchParams({ dpi: String(panel.dpi), shades: String(panel.shades), touch: panel.touch === 'none' ? '0' : '1', state: option('state') ?? '', at: option('at') ?? '' })
  await window.loadURL(`http://127.0.0.1:${port}/${id}/?${query}`)
  await window.webContents.executeJavaScript('new Promise((done) => setTimeout(done, 1500)).then(() => document.fonts.ready).then(() => 0)')
  const wrong: string[] = await window.webContents.executeJavaScript(`(${look})(${SMALLEST}, ${panel.dpi})`)
  await window.webContents.capturePage()
  const image = await window.webContents.capturePage()
  const { size, bits, pixels } = inShades(panel, 0, image.toBitmap())
  writeFileSync(`${out}/${id}-${name}.png`, png(size, pixels, bits))
  window.destroy()
  if (pixels.every((byte) => byte === pixels[0])) wrong.push('there is nothing on it')
  for (const what of [...said, ...wrong]) console.log(`${id} on ${name}: ${what}`)
  return said.length + wrong.length
}

const start = async () => {
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) })
  mkdirSync(out, { recursive: true })
  const { port } = server.address() as AddressInfo
  const ids = readdirSync(`${KIT}/examples`, { withFileTypes: true }).filter((one) => one.isDirectory() && (!chosen.length || chosen.includes(one.name))).map((one) => one.name)
  let [pictures, wrong] = [0, 0]
  for (const id of ids) {
    const counts = await Promise.all(Object.entries(panels).map(([name, panel]) => draw(id, name, panel, port)))
    pictures += counts.length
    wrong += counts.reduce((sum, one) => sum + one, 0)
  }
  console.log(`${pictures} pictures, ${wrong ? `${wrong} things wrong` : 'nothing wrong'}`)
  app.exit(wrong ? 1 : 0)
}

app.dock?.hide()
app.on('window-all-closed', () => {})
// Not with `await` here: Electron is only ready after this file has run.
app.whenReady().then(start).catch((error) => {
  console.error(error)
  app.exit(1)
})
