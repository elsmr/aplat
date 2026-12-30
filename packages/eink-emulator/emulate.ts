/**
 * Shows any page as an e-ink device would, in a window or as a picture. Start it in the root, with the Electron that is there:
 *
 *     server/node_modules/.bin/electron packages/eink-emulator/emulate.ts <page> [<page> ...] --device reterminal-e1003 [--out picture.png]
 *
 * A page is an address, an HTML file or a picture. With `--out` they are shown one after the other, the first with a flash and the others with `--kind`
 * (plain, refresh or flash), and the picture is of the last one: when it is done, or `--ms` after it started to change.
 * `--device` can also be a JSON file that describes one, see `device.ts`. `--monitor` is how many pixels an inch of your monitor has, for the true size. `--light` 1.5 is a brighter room.
 */
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { BrowserWindow, app, session } from 'electron'
import type { Kind } from '@elsmr/eink-devices'
import { known, readDevice } from './device.ts'
import type { Seen } from './device.ts'
import { inShades } from './glass.js'

/** For a page to draw what it only gets after it has loaded. */
const PATIENCE = 1500
const MARGIN = 40
const text = { type: 'string' } as const
const { values: options, positionals: pages } = parseArgs({
  args: process.argv.slice(process.argv.findIndex((one) => one.endsWith('emulate.ts')) + 1), allowPositionals: true,
  options: { device: { ...text, default: 'reterminal-e1003' }, out: text, kind: { ...text, default: 'plain' }, ms: { ...text, default: 'Infinity' }, monitor: text, light: { ...text, default: '1' } },
})
type Finger = { id: number, x: number, y: number, size: number }
type Said = { fingers: Finger[] } | { button: 'left' | 'right' | 'green' }

const GLASS = `<!doctype html><style>body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #ddd }</style><body><script type="module">
import { openDevice } from '/canvas.js'
import { change, look, newGlass, settle } from '/glass.js'
let [said, tell] = [[], () => {}]
const say = (one) => { said.push(one); tell() }
const read = ({ pixels, ...more }) => ({ ...more, pixels: Uint8Array.fromBase64(pixels) })
globalThis.open = (device, options) => { globalThis.screen = openDevice(document.body, device, { ...options, onFingers: (fingers) => say({ fingers }), onButton: (button) => say({ button }) }) }
globalThis.show = (next) => screen.change(read(next)).then(() => 0)
globalThis.hear = async () => {
  if (!said.length) await new Promise((resolve) => { tell = resolve })
  return said.splice(0)
}
globalThis.stopAt = (device, light, changes, ms) => {
  const glass = changes.map(read).reduce((before, next) => {
    const calm = settle(before, Infinity)
    return change(calm, next, Math.max(0, calm.rested))
  }, newGlass(device))
  const image = new ImageData(look(glass, glass.changes[0].start + ms, undefined, light), device.width, device.height)
  screen.canvas.getContext('2d').putImageData(image, 0, 0)
}
</script>`

const need = (isRight: boolean, message: string) => { if (!isRight) throw new Error(message) }
const addressOf = (page: string) => (/^(https?|file|data):/.test(page) ? page : pathToFileURL(resolve(page)).href)

const openWindow = (width: number, height: number, partition: string, isSeen = false) => {
  const window = new BrowserWindow({
    show: isSeen, useContentSize: true, width, height, enableLargerThanScreen: true, backgroundColor: '#fff',
    ...(!isSeen && { frame: false }), webPreferences: { partition, ...(!isSeen && { offscreen: { deviceScaleFactor: 1 } }) },
  })
  if (!isSeen) window.setContentSize(width, height)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  return window
}

/** The page is not ours, so it can do nothing but draw. */
const openPage = async ({ width, height }: Seen, page: string) => {
  const window = openWindow(width, height, 'page')
  await window.loadURL(addressOf(page))
  await wait(PATIENCE)
  return window
}

const openGlass = async (width: number, height: number, isSeen: boolean) => {
  const server = createServer(async ({ url }, response) => {
    const isOurs = url === '/glass.js' || url === '/canvas.js'
    response.writeHead(isOurs || url === '/' ? 200 : 404, { 'content-type': isOurs ? 'text/javascript' : 'text/html' })
    response.end(isOurs ? await readFile(new URL(`.${url}`, import.meta.url)) : url === '/' ? GLASS : '')
  })
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) })
  const window = openWindow(width, height, 'glass', isSeen)
  await window.loadURL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
  return { window, ask: (name: string, ...given: unknown[]) => window.webContents.executeJavaScript(`${name}(...${JSON.stringify(given)})`) }
}

const asChange = (kind: Kind, area: object, pixels: Uint8Array) => ({ kind, area, pixels: Buffer.from(pixels).toString('base64') })
const wholeOf = ({ width, height }: Seen) => ({ x: 0, y: 0, width, height })

const picture = async (device: Seen, out: string, light: number) => {
  const changes = []
  for (const page of pages) {
    const window = await openPage(device, page)
    await window.webContents.capturePage()
    const { pixels } = inShades(device, 0, (await window.webContents.capturePage()).toBitmap())
    changes.push(asChange(changes.length ? options.kind as Kind : 'flash', wholeOf(device), pixels))
    window.destroy()
  }
  const monitorDpi = Number(options.monitor ?? device.dpi)
  const [width, height] = [device.frame.width, device.frame.height].map((mm) => Math.ceil(mm * monitorDpi / 25.4) + 2 * MARGIN)
  const { window, ask } = await openGlass(width, height, false)
  await ask('open', device, { monitorDpi, light })
  await ask('stopAt', device, light, changes, Math.min(Number(options.ms), 1e9))
  await window.webContents.capturePage()
  writeFileSync(out, (await window.webContents.capturePage()).toPNG())
  console.log(`${resolve(out)}, ${width} x ${height}`)
  app.exit()
}

/** The rows in which two pictures differ. Null when they are the same. */
const rowsBetween = ({ width, height, shades }: Seen, before: Uint8Array, after: Uint8Array) => {
  const row = width * Math.log2(shades) / 8
  const rows = Array.from({ length: height }, (_, y) => y).filter((y) => Buffer.compare(before.subarray(y * row, (y + 1) * row), after.subarray(y * row, (y + 1) * row)))
  const [first, last] = [rows[0], rows.at(-1)!]
  return rows.length ? { area: { x: 0, y: first, width, height: last - first + 1 }, pixels: after.subarray(first * row, (last + 1) * row) } : null
}

const live = async (device: Seen, light: number) => {
  const { window: glass, ask } = await openGlass(1200, 1000, true)
  await ask('open', device, { monitorDpi: options.monitor && Number(options.monitor), light })
  const { webContents: page } = await openPage(device, pages[0])
  glass.on('closed', () => app.exit())

  let newest: Uint8Array | null = null
  let isDirty = true
  page.on('paint', (_, __, image) => { newest = image.toBitmap() })
  page.invalidate()
  let last: Finger | null = null
  const hear = async () => {
    for (const one of await ask('hear') as Said[]) {
      if ('button' in one) {
        if (one.button === 'green') isDirty = true
        else for (const type of ['keyDown', 'keyUp'] as const) page.sendInputEvent({ type, keyCode: one.button === 'left' ? 'Left' : 'Right' })
        page.invalidate()
        continue
      }
      const finger = one.fingers[0] ?? null
      const { x, y } = (finger ?? last)!
      page.sendInputEvent({ type: !last ? 'mouseDown' : finger ? 'mouseMove' : 'mouseUp', x, y, button: 'left', clickCount: 1, ...(last && finger && { modifiers: ['leftbuttondown'] }) })
      last = finger
    }
    void hear()
  }
  let shown: Uint8Array = new Uint8Array(device.width * device.height * Math.log2(device.shades) / 8)
  void hear()
  while (true) {
    const colours: Uint8Array | null = newest
    newest = null
    const { pixels } = colours ? inShades(device, 0, colours) : { pixels: shown }
    const change = isDirty ? { area: wholeOf(device), pixels } : rowsBetween(device, shown, pixels)
    if (!change) {
      await wait(10)
      continue
    }
    const kind = isDirty ? 'flash' : change.area.height > device.height / 2 ? 'refresh' : 'plain'
    ;[shown, isDirty] = [pixels, false]
    await ask('show', asChange(kind, change.area, change.pixels))
  }
}

/** One that we know, or a file that describes one. */
const deviceFor = async (given: string): Promise<Seen> => {
  const [, one] = Object.entries<Seen>(known).find(([name]) => name === given) ?? []
  if (one) return one
  need(given.endsWith('.json'), `"--device" must be a file like device.json, or one of: ${Object.keys(known).join(', ')}.`)
  return readDevice((await import(addressOf(given), { with: { type: 'json' } })).default)
}

const start = async () => {
  need(pages.length > 0, 'Say which page: an address or a file.')
  need(['plain', 'refresh', 'flash'].includes(options.kind), '"--kind" must be plain, refresh or flash.')
  need([options.ms, options.light, options.monitor ?? 1].every((one) => Number(one) > 0), '"--ms", "--light" and "--monitor" must be numbers above 0.')
  session.fromPartition('page').setPermissionRequestHandler((_, __, answer) => answer(false))
  const device = await deviceFor(options.device)
  await (options.out ? picture(device, options.out, Number(options.light)) : live(device, Number(options.light)))
}

app.on('window-all-closed', () => {})
// Not with `await` here: Electron is only ready after this file has run.
app.whenReady().then(start).catch(({ message }) => {
  console.error(message)
  app.exit(1)
})
