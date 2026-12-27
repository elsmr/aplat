/**
 * Draws the examples as screens show them, into `pictures/`, and says what is wrong with them.
 * Start it in the root: `server/node_modules/.bin/electron kit/draw.ts`, or only some: `... kit/draw.ts cook week`.
 * `--state=late` (or `broken`, `empty`, `waiting`, `many`, `long`, `missing`) draws them with other answers, `--at=2026-12-15T22:30` at another moment, `--choices={"clock":"12 hours"}` as someone chose, `--out=<folder>` to somewhere else, `--turned` for screens that hang the other way round.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, app } from 'electron'
import { choicesFor, readDashboard } from '../server/src/dashboards/dashboard.ts'
import { TYPES } from '../server/src/dashboards/store.ts'
import { smallestText, wordsFor } from '../server/src/mcp/look.ts'
import { measure } from '../server/src/mcp/measure.js'
import { panels as usual } from '../server/src/panels/panel.ts'
import type { Panel } from '../server/src/panels/panel.ts'
import { png } from '../server/src/png.ts'
import { inShades } from '../server/src/screens/picture.ts'

const KIT = fileURLToPath(new URL('.', import.meta.url))
const options = process.argv.slice(process.argv.findIndex((one) => one.endsWith('draw.ts')) + 1)
const option = (name: string) => options.find((one) => one.startsWith(`--${name}=`))?.split('=')[1]
const chosen = options.filter((one) => !one.startsWith('-'))
const out = resolve(option('out') ?? `${KIT}/pictures`)

const choicesIn = (dashboard: Buffer | null) => dashboard && Buffer.from(JSON.stringify(choicesFor(readDashboard(dashboard.toString()).choices, option('choices') ?? null)))
/** The made-up answers that the server also gives when someone tries a dashboard. */
const varied = async (bytes: Buffer, state: string) => {
  const { vary } = await import('../server/src/rehearse/make.ts')
  const { at, ...apps } = JSON.parse(bytes.toString())
  const each = (all: object, change: (one: any) => unknown) => Object.fromEntries(Object.entries(all).map(([name, one]) => [name, change(one)]))
  return JSON.stringify({ at, ...each(apps, (app) => each(app, (answer) => vary(answer, { input: {}, seed: '1', state: state as 'many' }, null))) })
}

/** With `--turned` each hangs the other way round. */
const panels: Readonly<Record<string, Panel>> = options.includes('--turned') ? Object.fromEntries(Object.entries(usual).map(([name, one]) => [`${name}-turned`, { ...one, width: Math.ceil(one.height / 8) * 8, height: one.width }])) : usual

const server = createServer(async ({ url, headers }, response) => {
  const { pathname } = new URL(url!, 'http://kit')
  const [, id, path] = pathname.match(/^\/([\w-]+)\/([\w./-]*)$/) ?? []
  const file = id === 'kit' ? path : `examples/${id}/${path || 'index.html'}`
  const read = (path: string) => readFile(resolve(KIT, path)).catch(() => null)
  const bytes = file.endsWith('/choices.json') ? choicesIn(await read(file.replace('choices', 'dashboard'))) : await read(file)
  const state = option('state') ?? ''
  const body = bytes && file.endsWith('/sample.json') && ['many', 'long', 'missing'].includes(state) ? await varied(bytes, state) : bytes
  response.writeHead(body ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'text/plain' }).end(body ?? `${headers.host} has no ${pathname}`)
})

const draw = async (id: string, name: string, panel: Panel, port: number) => {
  const window = new BrowserWindow({ show: false, frame: false, width: panel.width, height: panel.height, enableLargerThanScreen: true, backgroundColor: '#fff', webPreferences: { offscreen: { deviceScaleFactor: 1 }, partition: 'kit' } })
  window.setContentSize(panel.width, panel.height)
  const said: string[] = []
  window.webContents.on('console-message', ({ level, message }) => { if (level === 'error') said.push(message) })
  const query = new URLSearchParams({ dpi: String(panel.dpi), shades: String(panel.shades), touch: panel.touch === 'none' ? '0' : '1', state: option('state') ?? '', at: option('at') ?? '' })
  await window.loadURL(`http://127.0.0.1:${port}/${id}/?${query}`)
  await window.webContents.executeJavaScript('new Promise((done) => setTimeout(done, 1500)).then(() => document.fonts.ready).then(() => 0)')
  const wrong = wordsFor(panel, await window.webContents.executeJavaScript(`(${measure})(${smallestText(panel) - 0.5})`))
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
