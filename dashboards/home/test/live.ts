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
import '../../../server/test/temp.ts'
import { connectTo } from '../../../server/src/connections/home-assistant/follow.ts'
import { serve } from '../../../server/src/server.ts'
import { readSettings } from '../../../server/src/settings.ts'
import { TOKEN, ZONE, pretendHome } from '../../../server/test/pretend-home.ts'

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
  const about = JSON.parse(readFileSync(`${folder}/dashboards/home/package.json`, 'utf8'))
  const each = (of: (name: string) => object) => Object.fromEntries(ALL.map((name) => [name, of(name)]))
  writeFileSync(`${folder}/dashboards/home/package.json`, JSON.stringify({ ...about, aplat: { ...about.aplat, things: { ...each(() => ({ kind: 'light', can: ['dim'] })), air: { kind: 'fan', can: ['mode'] }, 'bedroom.heating': { kind: 'climate', can: ['set'] }, 'mood.tv': { kind: 'scene', can: ['start'] } } } }))
  writeFileSync(`${folder}/ha.json`, JSON.stringify({ url: home.url, token: TOKEN }))
  home.set('fan.air', 'on', { friendly_name: 'Air', preset_mode: 'High', preset_modes: ['Auto', 'Low', 'High'], supported_features: 8 })
  home.set('climate.bedroom', 'auto', { ...ZONE, friendly_name: 'Bedroom heating' })
  home.set('scene.tv', '2026-12-28T20:00:00+00:00', { friendly_name: 'TV' })
  /** Someone chose High for half an hour, and then the server was off for longer than that. */
  writeFileSync(`${folder}/screens.json.pockets`, JSON.stringify({ wall: { home: { air: { end: Date.now() - 60_000, before: 'low', minutes: 30 } } } }))
  const settings = JSON.stringify({
    port, screens: [{ id: 'wall', name: 'Wall', key: randomBytes(32).toString('hex'), dashboard: 'home' }], mayChange: true,
    connections: { ha: { kind: 'home-assistant', access: `${folder}/ha.json` } },
    things: { ...each((name) => ({ from: 'ha', id: idOf(name), can: ['dim'] })), air: { from: 'ha', id: 'fan.air', can: ['mode'] }, tv: { from: 'ha', id: 'scene.tv', can: ['start'] }, heat: { from: 'ha', id: 'climate.bedroom', can: ['set'] } }, dashboards: { home: { ...each((name) => ({ thing: name, can: ['dim'] })), air: { thing: 'air', can: ['mode'] }, 'mood.tv': { thing: 'tv', can: ['start'] }, 'bedroom.heating': { thing: 'heat', can: ['set'] } } },
  })
  writeFileSync(`${folder}/screens.json`, settings)
  const { screens: [wall] } = await serve(readSettings(settings, folder), `${folder}/screens.json`)

  const isFor = (kind: string) => (said: object) => String(Object('target' in said ? said.target : null).entity_id).startsWith(`${kind}.`)
  const calls = () => home.heard.filter(({ type }) => type === 'call_service')
  const orders = () => calls().filter(isFor('light'))
  let done = 0
  setInterval(() => {
    for (const { service, service_data: data, target } of orders().slice(done)) {
      done++
      const name = ALL.find((one) => idOf(one) === (target as { entity_id: string }).entity_id)!
      if (!home.deaf.has(idOf(name))) show(name, service === 'turn_off' ? 0 : (data as { brightness_pct: number }).brightness_pct)
    }
  }, 5)

  const inPage = (code: string): Promise<any> | undefined => wall.page()?.mainFrame.executeJavaScript(code).catch(() => null)
  const at = (x: number, y: number) => [{ id: 0, x: Math.round(x), y: Math.round(y), size: 20 }]
  const middle = async (what: string) => {
    await until(what, () => inPage(`document.querySelector('${what}') !== null`))
    const { left, right, top, bottom } = await inPage(`(({ left, right, top, bottom }) => ({ left, right, top, bottom }))(document.querySelector('${what}').getBoundingClientRect())`)
    return { left, right, top, bottom, x: (left + right) / 2, y: (top + bottom) / 2 }
  }
  const tapAt = async (x: number, y: number) => { wall.touch(at(x, y)); await wait(40); wall.touch([]); await wait(200) }
  return {
    home, inPage, middle, orders, tapAt, airOrders: () => calls().filter(isFor('fan')), pockets: () => JSON.parse(readFileSync(`${folder}/screens.json.pockets`, 'utf8')).wall.home, touch: wall.touch, at,
    tap: async (what: string) => { const { x, y } = await middle(what); await tapAt(x, y) },
    /** Upwards, from so far above the lower end to so far past the upper one. */
    drag: async (what: string, from: number, past: number, ms: number) => {
      const { x, top, bottom } = await middle(`[data-slide="light:${what}"]`)
      const steps = Math.round(ms / 16)
      wall.touch(at(x, bottom - from))
      for (let i = 1; i <= steps; i++) { await wait(16); wall.touch(at(x, bottom - from + (top - past - bottom + from) * i / steps)) }
      wall.touch([])
    },
    level: async (name: string) => (await inPage(`document.querySelector('[data-slide="light:${name}"]').getAttribute('aria-valuenow')`)),
    hold: async (what: string) => { const { x, y } = await middle(what); wall.touch(at(x, y)); await wait(900); wall.touch([]); await wait(200) },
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
  const { home, inPage, middle, orders, airOrders, pockets, tapAt, touch, at, tap, hold, drag, level, set, lampsAt } = await start()
  const levels = async (...names: string[]) => { await wait(900); const all = await lampsAt(); return names.map((name) => all[name]) }
  const KITCHEN = ['kitchen.counter', 'kitchen.table', 'kitchen.ceiling']
  const title = () => inPage(`document.querySelector('.bar h2')?.textContent ?? 'Home'`)
  const CONTROLS = '.dock [data-arg=Controls]'
  /** Back in Controls, and then with a held finger to the room. */
  const goTo = async (room: string) => {
    while (await title() !== 'Home') await tap('[data-back]')
    await tap(CONTROLS)
    await hold(`[data-hold="Light:${room}"]`)
  }

  await until('the page is there', () => inPage(`document.querySelector('.dock') !== null`))
  await until('the ventilation goes back to what it was', () => airOrders().length > 0)
  assert.deepEqual(airOrders()[0].service_data, { preset_mode: 'Low' })
  await until('and that is done with', () => pockets().air === undefined)
  assert.equal(airOrders().length, 1)
  console.log('ok: High for a while that was over before the server started again is set back at once')

  const problem = () => inPage(`document.querySelector('.problem')?.textContent ?? null`)
  /** Longer than a thing has to do what it said yes to. */
  const SETTLED = 6500
  await wait(SETTLED)
  assert.equal(await problem(), null, 'nobody asked for that with a finger')
  await hold('.dock [data-arg=Apps]')
  await hold('[data-hold="Air"]')
  assert.equal(await title(), 'Ventilation')
  const strength = () => inPage(`document.querySelector('.about h1').textContent`)
  const [HIGH, LOW] = ['.strengths button:nth-child(1)', '.strengths button:nth-child(2)']
  home.deaf.add('fan.air')
  await tap(HIGH)
  assert.deepEqual([await strength(), await problem()], ['High', null], 'at once as asked')
  await until('the wall says that nothing came of it', async () => await problem() !== null, SETTLED)
  assert.match(await problem(), /The ventilation did not change.*Home Assistant said yes, but it is still as before/)
  assert.equal(await strength(), 'Low')
  const [tip, high] = [await middle('.tip'), await middle(HIGH)]
  assert.ok(Math.abs(tip.x - high.x) < 5, 'at the finger')
  const air = (mode: string) => home.set('fan.air', 'on', { friendly_name: 'Air', preset_mode: mode, preset_modes: ['Auto', 'Low', 'High'], supported_features: 8 })
  air('High')
  await until('it goes when the ventilation did it after all', async () => await problem() === null, 2000)
  await tap(LOW)
  air('Auto')
  await wait(SETTLED)
  assert.deepEqual([await strength(), await problem()], ['Auto', null], 'somebody else chose that')
  await tap(LOW)
  await tap('[data-back]')
  await until('it says so on another page too', async () => /ventilation did not change/.test(await problem() ?? ''), SETTLED)
  assert.equal(await inPage(`document.querySelector('.tip')`), null, 'without a finger to point at')
  await tap('.problem')

  await hold('[data-hold^="Heat:"]')
  home.deaf.add('climate.bedroom')
  const aim = () => inPage(`document.querySelector('.aim').textContent`)
  const cold = await aim()
  await tap('.steps button:nth-child(2)')
  const warm = await aim()
  assert.notEqual(warm, cold)
  await wait(SETTLED)
  assert.deepEqual([await aim(), await problem()], [warm, null], 'heating may take longer')
  await goTo('kitchen')
  await set(Object.fromEntries(KITCHEN.map((name) => [name, 40])))
  home.deaf.add(idOf('kitchen.table'))
  const all = await middle('[data-slide="light:kitchen"]')
  await tapAt(all.x, all.top + 10)
  await until('one lamp did not hear it', async () => /Table did not change.*said yes/.test(await problem() ?? ''), SETTLED)
  home.deaf.clear()
  while (await title() !== 'Home') await tap('[data-back]')
  await tap('.dock [data-arg=Scenes]')
  await tap('[data-do=setMood][data-arg=TV]')
  await until('the scene did not start', async () => /TV did not start.*said yes/.test(await problem() ?? ''), SETTLED)
  await tap('.problem')
  await until('heating is told too, after longer', async () => /The heating did not change.*said yes/.test(await problem() ?? ''), 30_000)
  await tap('.problem')
  await set(Object.fromEntries(KITCHEN.map((name) => [name, 0])))
  console.log('ok: what said yes and did nothing is told at the finger, and not what is slow or what somebody else changed')

  const untouched = orders().length
  await goTo('kitchen')
  assert.equal(await title(), 'Kitchen')
  assert.equal(orders().length, untouched)
  console.log('ok: a held finger opens the room and changes no lamp')

  await set(Object.fromEntries(KITCHEN.map((name) => [name, 40])))
  await drag('kitchen', 370, -35, 400)
  assert.deepEqual(await levels(...KITCHEN), [100, 100, 100])
  await set({ 'kitchen.counter': 40, 'kitchen.table': 40 })
  const kitchen = await middle('[data-slide="light:kitchen"]')
  await tapAt(kitchen.x, kitchen.top + 10)
  assert.deepEqual(await levels(...KITCHEN), [100, 100, 100])
  console.log('ok: a finger that ends 4 mm before the end of a slider gives 100 % for every lamp of the room, also when one had it already')

  await set(Object.fromEntries(KITCHEN.map((name) => [name, 40])))
  home.broken.add('call_service')
  setTimeout(() => home.broken.delete('call_service'), 700)
  await drag('kitchen', 370, 0, 1200)
  assert.deepEqual(await levels(...KITCHEN), [100, 100, 100])
  assert.equal(await inPage(`document.querySelector('[data-problem]') === null`), true)
  console.log('ok: an order that is refused on the way does not end the drag')

  await goTo('living')
  const before = orders().length
  await drag('living', 5, 20, 450)
  assert.deepEqual(await levels(...MANY, 'living.tree'), [...MANY, 'tree'].map(() => 100))
  assert.ok(orders().length - before <= 3 * 16, `${orders().length - before} orders`)
  console.log('ok: a quick sweep in a room with 16 lamps reaches all of them')

  await set({ ...Object.fromEntries(MANY.map((name) => [name, 0])), 'living.lamp1': 40, 'living.tree': 100 })
  assert.equal(await level('living'), '40')
  const living = await middle('[data-slide="light:living"]')
  await tapAt(living.x, living.y)
  assert.deepEqual(await levels('living.lamp1', 'living.lamp2', 'living.tree'), [50, 0, 100])
  await set({ 'living.tree': 0 })
  await tapAt(living.x, living.y - (living.bottom - living.top) * 0.09)
  assert.deepEqual(await levels('living.lamp1', 'living.tree'), [60, 0])
  console.log('ok: a lamp that cannot be dimmed does not hide the others, and stays as it is between 0 and 100')

  touch(at(living.x, living.bottom - 200))
  for (const y of [living.bottom + 20, (living.top + living.bottom) / 2]) { await wait(400); touch(at(living.x, y)) }
  await wait(400)
  touch([])
  assert.deepEqual(await levels(...MANY, 'living.tree'), [...MANY, 'tree'].map((_, i) => (i ? 0 : 50)))
  console.log('ok: a slider that went by 0 lights only the lamps that were on before the finger')

  const tree = () => inPage(`[...document.querySelectorAll('.rows li')].find(({ textContent }) => /tree/i.test(textContent)).textContent`)
  await set({ 'living.tree': 100 })
  touch(at(living.x, living.bottom - 200))
  for (const y of [living.bottom + 20, (living.top + living.bottom) / 2]) { await wait(SETTLED / 10); touch(at(living.x, y)) }
  await wait(400)
  touch([])
  await wait(900)
  await set({ 'living.tree': 100 })
  await wait(SETTLED)
  assert.match(await tree(), /On/)
  console.log('ok: a lamp that a slider only touched on its way shows what it has again')

  const lamp = await lampsAt()
  touch(at(living.x, living.bottom - 200))
  await wait(80)
  touch(at(living.x, living.bottom - 300))
  await wait(60)
  touch([...at(living.x, living.bottom - 320), { id: 1, x: Math.round(living.x + 200), y: Math.round(living.bottom - 320), size: 20 }])
  await wait(100)
  touch([])
  assert.deepEqual(await levels(...LAMPS), LAMPS.map((name) => lamp[name]))
  console.log('ok: a slider under the first finger of a gesture changes nothing')

  const names = () => inPage(`[...document.querySelectorAll('.rows b')].map(({ textContent }) => textContent).join()`)
  const heard = orders().length
  const first = await names()
  const row = await middle('.rows li:nth-child(3) .name')
  const scrolled = () => inPage(`document.querySelector('.rows').scrollTop`)
  const swipe = async (by: number) => {
    touch(at(row.x, row.y))
    for (let i = 1; i <= 8; i++) { await wait(16); touch(at(row.x + i, row.y + by * i / 8)) }
    touch([])
    await wait(400)
  }
  await swipe(-200)
  assert.ok(await scrolled() > 100, `${await scrolled()}`)
  await swipe(300)
  assert.equal(await scrolled(), 0)
  assert.equal(await names(), first)
  assert.equal(orders().length, heard)
  console.log('ok: one finger up or down moves a long list, and no lamp changes by that')

  await set({ 'living.lamp1': 40, 'living.lamp2': 40 })
  await tap('[data-open="Light:living.corner"]')
  const sofa = await middle('[data-slide="light:living.corner"]')
  const together = orders().length
  await tapAt(sofa.x, sofa.top + 5)
  assert.deepEqual(await levels('living.lamp1', 'living.lamp2'), [100, 100])
  assert.deepEqual(orders().slice(together).map(({ target }) => target), [{ entity_id: 'light.living_corner' }])
  assert.match(await names(), /lamp1,.*lamp2$/i)
  await set({ 'living.lamp2': 0 })
  await tapAt(sofa.x, sofa.y)
  assert.deepEqual(await levels('living.lamp1', 'living.lamp2'), [50, 0], 'and none of a lamp that is off')
  await tap('[data-back]')
  await tap('[data-back]')
  assert.equal(await title(), 'Controls')
  await set({ 'bedroom.bedside': 30, 'bedroom.ceiling': 0 })
  const alone = orders().length
  await tap('[data-do=turnOver][data-arg=bedroom]')
  assert.deepEqual(await levels('bedroom.bedside', 'bedroom.ceiling'), [0, 0])
  assert.deepEqual(orders().slice(alone).map(({ target }) => target), [{ entity_id: 'light.bedroom_all' }])
  console.log('ok: a group stands for its lamps and takes one order, also when it is a whole room, and its name opens it')

  await set({ 'kitchen.table': 60, 'bedroom.bedside': 30, 'living.lamp1': 50 })
  await tap('.dock [data-arg=Scenes]')
  await tap('[data-do=setMood][data-arg=Off]')
  assert.deepEqual(await levels('kitchen.table', 'living.lamp1', 'bedroom.bedside'), [0, 0, 30])
  const countsDown = async () => {
    await tap('[data-do=leave][data-arg=start]')
    assert.equal(await title(), 'Home')
    await wait(1500)
    assert.match(await inPage(`document.querySelector('.moment').textContent`), /Leaving in 0:5\d.*Leave now.*Stay/)
  }
  await hold('.dock [data-arg=Apps]')
  await countsDown()
  await tap('[data-do=leave][data-arg=stop]')
  await tap('.dock [data-arg=Scenes]')
  await countsDown()
  await tap('.dock [data-arg=Controls]')
  await tap('[data-back]')
  assert.match(await inPage(`document.querySelector('.moment').textContent`), /Leaving in 0:/)
  await tap('[data-do=leave][data-arg=now]')
  assert.deepEqual(await levels(...LAMPS), LAMPS.map(() => 0))
  console.log('ok: Off is for the ground floor, Leaving for the whole home')

  await tap('[data-do=leave][data-arg=stop]')
  await hold('.dock [data-arg=Apps]')
  assert.equal(await title(), 'Quick settings')
  const tiles = () => inPage(`[...document.querySelectorAll('.tile b')].map(({ textContent }) => textContent).join()`)
  await tap('[data-do=addTimer]')
  await until('the server has the timer', () => pockets().timers?.length === 1)
  const usual = await tiles()
  await tap('[data-do=edit]')
  await tap('.tile')
  await tap('[data-do=remove]')
  await tap('[data-do=edit]')
  const fewer = await tiles()
  assert.equal(fewer, usual.split(',').slice(1).join())
  await inPage('location.reload()')
  await wait(1500)
  await until('the page is there again', () => inPage(`document.querySelector('.dock') !== null`))
  await hold('.dock [data-arg=Apps]')
  assert.equal(await tiles(), fewer)
  assert.ok(pockets().tiles.length > 0, 'the server has them too')
  assert.equal(await inPage(`document.querySelector('[data-do=stopTimer]') !== null`), true, 'and the timer still runs')
  await tap('[data-do=stopTimer]')
  await tap('[data-do=stopTimer]')
  await until('a timer that was stopped is forgotten', () => pockets().timers === undefined)
  await tap('[data-back]')
  console.log('ok: this screen keeps the timers and the tiles that someone chose when its page starts again')

  const several = (count: number, x: number, y: number) => Array.from({ length: count }, (_, id) => ({ id, x: Math.round(x + id * 150), y: Math.round(y), size: 20 }))
  const apps = await middle('.dock [data-arg=Apps]')
  touch(several(2, apps.x - 150, apps.y).toReversed())
  await wait(50)
  touch([])
  await wait(400)
  assert.equal(await title(), 'Quick settings', 'a tap of two on Apps, where the first of them landed')
  await tap('[data-do=addTimer]')
  for (let i = 0; i < 6; i++) { touch(several(3, 700, 1000 - i * 50)); await wait(20) }
  touch([])
  await until('three fingers up are Home', async () => await title() === 'Home')
  assert.equal(pockets().timers?.length, 1, 'the timer goes on')
  await wait(400)
  await hold('.dock [data-arg=Apps]')
  await tap('[data-do=stopTimer]')
  await tap('[data-do=stopTimer]')
  await tap('[data-back]')
  console.log('ok: a tap of two fingers opens quick settings, three fingers up leave them, and a timer goes on')

  const fontOf = () => inPage(`document.querySelector('.time').style.fontFamily`)
  const usualFont = await fontOf()
  await hold('.time')
  assert.equal(await inPage(`document.querySelectorAll('.on-digits .time').length`), 6)
  await tap('[data-do=digits][data-arg=slab]')
  assert.equal(await title(), 'Home')
  assert.deepEqual([usualFont, await fontOf()], ['clock-plain', 'clock-slab'])
  await until('the server has the letter of the clock', () => pockets().digits === 'slab')
  await inPage('location.reload()')
  await wait(1500)
  await until('the clock has that letter again', async () => await fontOf() === 'clock-slab')
  console.log('ok: a held clock shows itself in six letters, and this screen keeps the one that is tapped')

  await tap('.dock [data-arg=Scenes]')
  await wait(1000)
  await home.stop()
  await until('the corner says that something is away', () => inPage(`document.querySelector('.corner') !== null`))
  await tap('[data-do=setMood][data-arg=Off]')
  await until('the page says what did not work', () => inPage(`document.querySelector('.problem') !== null`))
  assert.match(await inPage(`document.querySelector('.problem').textContent`), /did not change.*No answer from Home Assistant/)
  const [bubble, button] = [await middle('.tip'), await middle('[data-do=setMood][data-arg=Off]')]
  assert.ok(Math.abs(bubble.x - button.x) < 5)
  await tap('.corner [data-open=Connection]')
  assert.match(await inPage(`document.querySelector('.apps').textContent`), /Home Assistant.*Since/)
  console.log('ok: without Home Assistant a button says at the finger what did not work and why, and the corner opens the details')
}

app.setPath('userData', mkdtempSync(`${tmpdir()}/home-live-data-`))
app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})
app.whenReady().then(run).then(() => app.exit(0), (error) => { console.error(error); app.exit(1) })
