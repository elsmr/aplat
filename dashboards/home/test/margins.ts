/**
 * What one sees on every page is as far from the top and the bottom of the glass as from its sides, measured in the ink of its picture. In the root: `server/node_modules/.bin/electron dashboards/home/test/margins.ts [folder for pictures]`.
 * Prints how far the ink is from each side, and how far everything begins under the head.
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, app } from 'electron'

const [WIDTH, HEIGHT] = [1872, 1404]
const EDGE = 96
/** Under the head, and what a rounded letter or a line of 4 pixels may differ. */
const [APART, ROUND] = [48, 6]
/** The page, the hour, and what else the pretend home has. */
const PAGES = [
  ['Home', '07:30'], ['Home', '13:10'], ['Home', '17:45'], ['Home', '22:10'], ['Home', '23:30'], ['Home', '17:45', '=message,low,weak'], ['Home', '17:45', '=long,away'],
  ...['Apps', 'Weather', 'Energy', 'Food', 'Recipes', 'Recipe:risotto', 'Plan:risotto', 'Cook:risotto', 'Groceries', 'Controls', 'Rooms', 'Light:living', 'Scenes', 'Climate', 'Heat:living.heating', 'Air', 'Music', 'Clock', 'Digits', 'Calendar', 'Quick', 'Battery', 'Connection', 'Quiet'].map((page) => [page, '17:45']),
  ['Messages', '17:45', '=messages'], ['Food', '17:45', '=message,low,weak'], ['Climate', '17:45', '=message,low,weak'], ['Groceries', '17:45', '&items=30'], ['Rooms', '17:45', '=long'], ['Light:living', '17:45', '=long&lamps=24'],
]
const TYPES: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.woff2': 'font/woff2' }
const root = fileURLToPath(new URL('../../..', import.meta.url))
const clockAt = (at: string) => { const [hours, minutes] = at.split(':'); return `<script>{ const Real = Date, to = new Real(), by = to.setHours(${Number(hours)}, ${Number(minutes)}, 5) - Real.now(); Date = class extends Real { constructor(...all) { if (all.length) super(...all); else super(Real.now() + by) } static now() { return Real.now() + by } } }</script>` }

const run = async () => {
  const folder = process.argv.slice(2).find((one) => one.startsWith('/'))
  if (folder) mkdirSync(folder, { recursive: true })
  let clock = ''
  const server = createServer(({ url }, response) => {
    const { pathname } = new URL(url!, 'http://x')
    const file = `${root}/${pathname.startsWith('/kit/') ? pathname : `dashboards/home${pathname === '/' ? '/index.html' : pathname}`}`
    if (!existsSync(file)) return response.writeHead(404).end()
    const body = readFileSync(file)
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'text/plain' }).end(pathname === '/' ? body.toString().replace('<html lang="en">', `<html lang="en">${clock}`) : body)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const window = new BrowserWindow({ show: false, frame: false, width: WIDTH, height: HEIGHT, enableLargerThanScreen: true, webPreferences: { offscreen: { deviceScaleFactor: 1 }, backgroundThrottling: false } })
  const page = window.webContents
  const wrong: string[] = []
  console.log(`${'page'.padEnd(34)}  left right   top bottom  under the head`)
  for (const [name, at, more = ''] of PAGES) {
    clock = clockAt(at)
    await page.loadURL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/?demo${more}${name === 'Home' ? '' : `&page=${name}`}`)
    await wait(1600)
    /** The hours of Weather go on to both edges on purpose. What is longer than its place shows whole rows on the glass. */
    const { head, isOwn } = await page.executeJavaScript(`(() => {
      const strip = document.querySelector('.hours'); if (strip) strip.style.clipPath = 'inset(0 ${EDGE}px)'
      const head = document.querySelector('.bar')?.getBoundingClientRect()
      return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done({ head: head ? head.bottom : 0, isOwn: Boolean(document.querySelector('.on-${name.split(':')[0].toLowerCase()}')) }))))
    })()`) as { head: number, isOwn: boolean }
    await page.capturePage()
    const picture = await page.capturePage()
    const colours = picture.toBitmap()
    const isInk = (x: number, y: number) => colours[(y * WIDTH + x) * 4 + 1] < 128
    const rows = Array.from({ length: HEIGHT }, (_, y) => Array.from({ length: WIDTH }, (_, x) => x).some((x) => isInk(x, y)))
    const columns = Array.from({ length: WIDTH }, (_, x) => Array.from({ length: HEIGHT }, (_, y) => y).some((y) => isInk(x, y)))
    const [left, right, top, bottom] = [columns.indexOf(true), WIDTH - 1 - columns.lastIndexOf(true), rows.indexOf(true), HEIGHT - 1 - rows.lastIndexOf(true)]
    /** The tails of the letters of the title hang under the head. */
    const under = head ? rows.indexOf(true, Math.round(head) + 22) - Math.round(head) : null
    const label = `${name} ${at}${more}`
    const isRight = isOwn && [left, right, top, bottom].every((one) => one >= EDGE - ROUND) && Math.abs(top - EDGE) <= ROUND && Math.abs(left - EDGE) <= ROUND && (under === null || Math.abs(under - APART) <= ROUND)
    console.log(`${label.padEnd(34)} ${[left, right, top, bottom].map((one) => String(one).padStart(5)).join(' ')} ${under === null ? '' : String(under).padStart(8)}${isRight ? '' : '   <- not right'}`)
    if (!isRight) wrong.push(label)
    if (folder) writeFileSync(`${folder}/${label.replace(/[^\w]+/g, '-').toLowerCase()}.png`, picture.toPNG())
  }
  assert.deepEqual(wrong, [])
}

app.setPath('userData', mkdtempSync(`${tmpdir()}/margins-`))
app.disableHardwareAcceleration()
app.dock?.hide()
app.whenReady().then(run).then(() => app.exit(0), (error) => { console.error(error); app.exit(1) })
