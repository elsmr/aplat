/** From a finger on the page to the lamps of a home that does not exist, with the real server between them. In the root: `server/node_modules/.bin/electron dashboards/home/test/live.ts`. */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { app } from 'electron'
import { connectTo } from '../../../server/src/connections/home-assistant/follow.ts'
import { serve } from '../../../server/src/server.ts'
import { readSettings } from '../../../server/src/settings.ts'
import { TOKEN, pretendHome } from '../../../server/test/pretend-home.ts'

const MANY = Array.from({ length: 15 }, (_, i) => `living.lamp${i + 1}`)
const LAMPS = [...MANY, 'living.tree', 'kitchen.counter', 'kitchen.table', 'kitchen.ceiling', 'bedroom.bedside', 'bedroom.ceiling']
const GROUPS: Record<string, string[]> = { 'living.corner': ['living.lamp1', 'living.lamp2'], 'bedroom.all': ['bedroom.bedside', 'bedroom.ceiling'] }
const ALL = [...LAMPS, ...Object.keys(GROUPS)]
const idOf = (name: string) => `light.${name.replace('.', '_')}`
const freePort = () => new Promise<number>((resolve) => {
  const server = createServer().listen(0, () => { const { port } = server.address() as AddressInfo; server.close(() => resolve(port)) })
})
const until = async (what: string, isTrue: () => unknown, most = 8000) => {
  const end = performance.now() + most
  while (!await isTrue()) {
    assert.ok(performance.now() < end, `waited too long: ${what}`)
    await wait(30)
  }
}

const start = async () => {
  const home = await pretendHome(0, {
    areas: [{ area_id: 'living', name: 'Living', floor_id: 'ground' }, { area_id: 'bedroom', name: 'Bedroom', floor_id: 'up' }],
    places: Object.fromEntries(LAMPS.map((name) => [idOf(name), name.split('.')[0]])),
  })
  const now: Record<string, number> = {}
  const tell = (name: string, level: number) => home.set(idOf(name), level ? 'on' : 'off', { brightness: name === 'living.tree' || !level ? null : Math.round(level * 2.55) })
  const show = (name: string, level: number) => {
    for (const lamp of GROUPS[name] ?? [name]) { now[lamp] = level; tell(lamp, level) }
    for (const [group, members] of Object.entries(GROUPS)) {
      const on = members.map((one) => now[one] ?? 0).filter((one) => one > 0)
      tell(group, on.length ? on.reduce((sum, one) => sum + one, 0) / on.length : 0)
    }
  }
  for (const name of LAMPS) home.set(idOf(name), 'off', { friendly_name: name, supported_color_modes: [name === 'living.tree' ? 'onoff' : 'brightness'] })
  for (const [name, members] of Object.entries(GROUPS)) home.set(idOf(name), 'off', { friendly_name: name, supported_color_modes: ['brightness'], entity_id: members.map(idOf) })
  const [folder, port] = [mkdtempSync(`${tmpdir()}/home-live-`), await freePort()]
  cpSync(fileURLToPath(new URL('..', import.meta.url)), `${folder}/dashboards/home`, { recursive: true })
  const board = JSON.parse(readFileSync(`${folder}/dashboards/home/dashboard.json`, 'utf8'))
  const each = (of: (name: string) => object) => Object.fromEntries(ALL.map((name) => [name, of(name)]))
  writeFileSync(`${folder}/dashboards/home/dashboard.json`, JSON.stringify({ ...board, needs: each(() => ({ kind: 'light', can: ['dim'], optional: true })) }))
  writeFileSync(`${folder}/ha.json`, JSON.stringify({ url: home.url, token: TOKEN }))
  const settings = JSON.stringify({
    port, screens: [{ id: 'wall', name: 'Wall', key: randomBytes(32).toString('hex'), dashboard: 'home' }], mayChange: true,
    connections: { ha: { kind: 'home-assistant', access: `${folder}/ha.json` } },
    things: each((name) => ({ from: 'ha', id: idOf(name), can: ['dim'] })), dashboards: { home: each((name) => ({ thing: name, can: ['dim'] })) },
  })
  writeFileSync(`${folder}/screens.json`, settings)
  const { screens: [wall] } = await serve(readSettings(settings, folder), `${folder}/screens.json`)

  const orders = () => home.heard.filter(({ type }) => type === 'call_service')
  let done = 0
  setInterval(() => {
    for (const { service, service_data: data, target } of orders().slice(done)) {
      done++
      const name = ALL.find((one) => idOf(one) === (target as { entity_id: string }).entity_id)!
      show(name, service === 'turn_off' ? 0 : (data as { brightness_pct: number }).brightness_pct)
    }
  }, 5)

  const inPage = (code: string) => wall.page()?.mainFrame.executeJavaScript(code).catch(() => null)
  const at = (x: number, y: number) => [{ id: 0, x: Math.round(x), y: Math.round(y), size: 20 }]
  const middle = async (what: string) => {
    await until(what, () => inPage(`document.querySelector('${what}') !== null`))
    const { left, right, top, bottom } = await inPage(`(({ left, right, top, bottom }) => ({ left, right, top, bottom }))(document.querySelector('${what}').getBoundingClientRect())`)
    return { left, right, x: (left + right) / 2, y: (top + bottom) / 2 }
  }
  const tapAt = async (x: number, y: number) => { wall.touch(at(x, y)); await wait(40); wall.touch([]); await wait(200) }
  return {
    home, inPage, middle, orders, tapAt, touch: wall.touch, at,
    tap: async (what: string) => { const { x, y } = await middle(what); await tapAt(x, y) },
    drag: async (what: string, from: number, past: number, ms: number) => {
      const { left, right, y } = await middle(`[data-slide="${what}"] .track`)
      const steps = Math.round(ms / 16)
      wall.touch(at(left + from, y))
      for (let i = 1; i <= steps; i++) { await wait(16); wall.touch(at(left + from + (right + past - left - from) * i / steps, y)) }
      wall.touch([])
    },
    level: async (name: string) => (await inPage(`document.querySelector('[data-slide="${name}"]').getAttribute('aria-valuenow')`)),
    /** What the lamps have, once they did all that was asked. */
    set: async (levels: Record<string, number>) => { await wait(400); for (const [name, level] of Object.entries(levels)) show(name, level); await wait(200) },
    lampsAt: () => levelsIn(home.url),
  }
}

const levelsIn = async (url: string) => {
  const connection = await connectTo({ url, token: TOKEN })
  const states = await connection.sendMessagePromise<{ entity_id: string, state: string, attributes: { brightness: number | null } }[]>({ type: 'get_states' })
  connection.close()
  const levels = states.filter(({ entity_id: id }) => LAMPS.some((name) => idOf(name) === id)).map(({ entity_id: id, state, attributes: { brightness } }) =>
    [LAMPS.find((name) => idOf(name) === id)!, state !== 'on' ? 0 : brightness === null ? 100 : Math.round(brightness / 2.55)] as const)
  return Object.fromEntries(levels) as Record<string, number>
}

const run = async () => {
  const { home, inPage, middle, orders, tapAt, touch, at, tap, drag, level, set, lampsAt } = await start()
  const levels = async (...names: string[]) => { await wait(900); const all = await lampsAt(); return names.map((name) => all[name]) }
  const KITCHEN = ['kitchen.counter', 'kitchen.table', 'kitchen.ceiling']
  await tap('[data-quick=open]')

  await set(Object.fromEntries(KITCHEN.map((name) => [name, 40])))
  await drag('kitchen', 370, -35, 400)
  assert.deepEqual(await levels(...KITCHEN), [100, 100, 100])
  await set({ 'kitchen.counter': 40, 'kitchen.table': 40 })
  const kitchen = await middle('[data-slide=kitchen] .track')
  await tapAt(kitchen.right + 25, kitchen.y)
  assert.deepEqual(await levels(...KITCHEN), [100, 100, 100])
  console.log('ok: a finger that ends 4 mm before the end of a slider, or just past it, gives 100 % for every lamp of the room, also when one had it already')

  await set(Object.fromEntries(KITCHEN.map((name) => [name, 40])))
  home.broken.add('call_service')
  setTimeout(() => home.broken.delete('call_service'), 700)
  await drag('kitchen', 370, 0, 1200)
  assert.deepEqual(await levels(...KITCHEN), [100, 100, 100])
  assert.equal(await inPage(`document.querySelector('[data-problem]') === null`), true)
  console.log('ok: an order that is refused on the way does not end the drag')

  const before = orders().length
  await drag('living', 0, 20, 450)
  assert.deepEqual(await levels(...MANY, 'living.tree'), [...MANY, 'tree'].map(() => 100))
  assert.ok(orders().length - before <= 3 * 16, `${orders().length - before} orders`)
  console.log('ok: a quick sweep in a room with 16 lamps reaches all of them')

  await set({ ...Object.fromEntries(MANY.map((name) => [name, 0])), 'living.lamp1': 40, 'living.tree': 100 })
  assert.equal(await level('living'), '40')
  const living = await middle('[data-slide=living] .track')
  await tapAt(living.x, living.y)
  assert.deepEqual(await levels('living.lamp1', 'living.lamp2', 'living.tree'), [50, 50, 100])
  await set({ 'living.tree': 0 })
  await tapAt(living.x + (living.right - living.left) * 0.09, living.y)
  assert.deepEqual(await levels('living.lamp1', 'living.tree'), [60, 0])
  console.log('ok: a lamp that cannot be dimmed does not hide the others, and stays as it is between 0 and 100')

  const lamp = await lampsAt()
  touch(at(living.left + 200, living.y))
  await wait(80)
  touch(at(living.left + 300, living.y))
  await wait(60)
  touch([...at(living.left + 320, living.y), { id: 1, x: Math.round(living.left + 520), y: living.y, size: 20 }])
  await wait(100)
  touch([])
  assert.deepEqual(await levels(...LAMPS), LAMPS.map((name) => lamp[name]))
  console.log('ok: a slider under the first finger of a gesture changes nothing')

  await set({ 'bedroom.bedside': 30, 'bedroom.ceiling': 0 })
  const alone = orders().length
  await tap('[data-lamp=bedroom]')
  assert.deepEqual(await levels('bedroom.bedside', 'bedroom.ceiling'), [0, 0])
  assert.deepEqual(orders().slice(alone).map(({ target }) => target), [{ entity_id: 'light.bedroom_all' }])
  await tap('[data-open="Room:living"]')
  const sofa = await middle('[data-slide="living.corner"] .track')
  const together = orders().length
  await tapAt(sofa.right, sofa.y)
  assert.deepEqual(await levels('living.lamp1', 'living.lamp2'), [100, 100])
  assert.deepEqual(orders().slice(together).map(({ target }) => target), [{ entity_id: 'light.living_corner' }])
  assert.equal(await inPage(`document.querySelector('[data-lamp="living.lamp1"]')`), null)
  await tap('[data-open="Group:living.corner"]')
  assert.equal(await inPage(`[...document.querySelectorAll('[data-lamp]')].map(({ dataset }) => dataset.lamp).join()`), 'living.lamp1,living.lamp2')
  await tap('[data-back]')
  await tap('[data-back]')
  console.log('ok: a group stands for its lamps and takes one order, also when it is a whole room, and its name opens it')

  const heard = orders().length
  const many = await middle('[data-hold="Room:living"]')
  touch(at(many.x, many.y))
  await wait(900)
  touch([])
  await until('the room opens', () => inPage(`document.querySelector('h2').textContent === 'Living'`))
  const names = () => inPage(`[...document.querySelectorAll('.devices b')].map(({ textContent }) => textContent).join()`)
  const first = await names()
  const slider = await middle('.devices li:nth-child(5) .slide')
  const swipe = async (by: number) => {
    touch(at(slider.x, slider.y))
    for (let i = 1; i <= 8; i++) { await wait(16); touch(at(slider.x + i, slider.y + by * i / 8)) }
    touch([])
    await wait(400)
  }
  await swipe(-200)
  const second = await names()
  assert.notEqual(second, first)
  assert.equal(await inPage(`document.querySelector('.turner .next').textContent.trim()`), '1more')
  await swipe(200)
  assert.equal(await names(), first)
  await tap('.turner .next')
  assert.equal(await names(), second)
  await tap('[data-back]')
  assert.equal(await inPage(`document.querySelector('h2').textContent`), 'Quick settings')
  assert.equal(orders().length, heard)
  console.log('ok: a held finger opens the room, one finger up or down turns its list, also when it begins on a slider, and no lamp changes by that')

  await tap('[data-back]')
  await set({ 'kitchen.table': 60, 'bedroom.bedside': 30, 'living.lamp1': 50 })
  await tap('[data-mood=Off]')
  assert.deepEqual(await levels('kitchen.table', 'living.lamp1', 'bedroom.bedside'), [0, 0, 30])
  await tap('[data-leave=start]')
  await tap('[data-leave=now]')
  assert.deepEqual(await levels(...LAMPS), LAMPS.map(() => 0))
  console.log('ok: Off is for the ground floor, Leaving for the whole home')

  await tap('[data-leave=stop]')
  await wait(1000)
  await home.stop()
  await until('the corner says that something is away', () => inPage(`document.querySelector('.corner') !== null`))
  await tap('[data-mood=Off]')
  await until('the page says what did not work', () => inPage(`document.querySelector('.problem') !== null`))
  assert.match(await inPage(`document.querySelector('.problem').textContent`), /did not change.*No answer from Home Assistant/)
  const [bubble, button] = [await middle('.tip'), await middle('[data-mood=Off]')]
  assert.ok(Math.abs(bubble.x - button.x) < 5)
  await tap('.corner')
  assert.match(await inPage(`document.querySelector('.devices').textContent`), /Home Assistant.*Does not answer since/)
  console.log('ok: without Home Assistant a button says at the finger what did not work and why, and the corner opens the details')
}

app.setPath('userData', mkdtempSync(`${tmpdir()}/home-live-data-`))
app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})
app.whenReady().then(run).then(() => app.exit(0), (error) => { console.error(error); app.exit(1) })
