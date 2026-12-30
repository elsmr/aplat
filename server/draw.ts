/**
 * Draws the examples as screens show them, into `dashboards/pictures`, and says what is wrong with them.
 * Start it in the root: `server/node_modules/.bin/electron server/draw.ts`, or only some: `... server/draw.ts cook week`.
 * `--state=away` (or `empty`, `many`, `long`) draws them with other answers, `--at=2026-12-15T22:30` at another moment, `--choices={"clock":"12 hours"}` as someone chose, `--out=<folder>` to somewhere else, `--turned` for screens that hang the other way round.
 */
import { globSync, mkdirSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, app } from 'electron'
import { choicesFor, readPackage } from '@elsmr/aplat-dashboard'
import { typed } from '@elsmr/aplat-dashboard/types'
import { smallestText, wordsFor } from '@elsmr/aplat-dashboard/check'
import { measure } from '@elsmr/aplat-dashboard/measure.js'
import { known as usual } from '@elsmr/aplat-dashboard/panel'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import { factsOf } from './src/page.ts'
import { png } from './src/png.ts'
import { inShades } from './src/screens/picture.ts'
import { demoChoices } from '@elsmr/aplat-kit/demo'
import { withDemo } from '@elsmr/aplat-kit/demo/script'

const OURS = fileURLToPath(new URL('../dashboards', import.meta.url))
const KIT = dirname(fileURLToPath(import.meta.resolve('@elsmr/aplat-kit/kit.css')))
const options = process.argv.slice(process.argv.findIndex((one) => one.endsWith('draw.ts')) + 1)
const option = (name: string) => options.find((one) => one.startsWith(`--${name}=`))?.split('=')[1]
const chosen = options.filter((one) => !one.startsWith('-'))
const out = resolve(option('out') ?? `${OURS}/pictures`)

/** Each has a moment at which it has something to say. */
const MOMENTS: Readonly<Record<string, string>> = { cook: '2026-12-25T17:41', desk: '2026-12-15T10:35', energy: '2026-12-15T13:20', film: '2026-12-25T19:40', glance: '2026-12-25T11:25', morning: '2026-12-15T07:42', week: '2026-12-25T10:20' }
const USUAL_MOMENT = '2026-12-27T15:12'

/** With `--turned` each hangs the other way round. */
const panels: Readonly<Record<string, Panel>> = options.includes('--turned') ? Object.fromEntries(Object.entries(usual).map(([name, one]) => [`${name}-turned`, { ...one, width: Math.ceil(one.height / 8) * 8, height: one.width }])) : usual

const server = createServer(async ({ url, headers }, response) => {
  const { pathname } = new URL(url!, 'http://kit')
  const [, id, on, path] = pathname.match(/^\/([\w-]+)\/(?:on-([\w-]+)\/)?([\w./-]*)$/) ?? []
  const read = (path: string) => readFile(path).catch(() => null)
  const file = id === 'kit' ? join(KIT, path) : join(OURS, id, path || 'index.html')
  const about = async () => readPackage(String(await read(join(OURS, id, 'package.json'))))
  const choices = async () => { const { choices } = await about(); return JSON.stringify(demoChoices(choices, choicesFor(choices, option('choices') ?? null))) }
  const page = async () => withDemo(String(await read(file)), { dashboard: await about(), screen: factsOf('Example', panels[on]), state: option('state') ?? 'usual', now: option('at') ?? MOMENTS[id] ?? USUAL_MOMENT })
  const body = file.endsWith('/choices.json') ? await choices() : on && !path ? await page() : await read(file)
  const found = typed(file, body && Buffer.from(body))
  response.writeHead(found ? 200 : 404, { 'content-type': found?.type ?? 'text/plain' }).end(found?.bytes ?? `${headers.host} has no ${pathname}`)
})

const draw = async (id: string, name: string, panel: Panel, port: number) => {
  const window = new BrowserWindow({ show: false, frame: false, width: panel.width, height: panel.height, enableLargerThanScreen: true, backgroundColor: '#fff', webPreferences: { offscreen: { deviceScaleFactor: 1 }, partition: 'kit' } })
  window.setContentSize(panel.width, panel.height)
  const said: string[] = []
  window.webContents.on('console-message', ({ level, message }) => { if (level === 'error') said.push(message) })
  await window.loadURL(`http://127.0.0.1:${port}/${id}/on-${name}/`)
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
  const ids = globSync('*/package.json', { cwd: OURS }).map(dirname).toSorted().filter((id) => (chosen.length ? chosen.includes(id) : id !== 'home'))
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
