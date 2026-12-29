/** Home as someone gets it from the examples, in homes that do not exist, with the real server between. In the root: `server/node_modules/.bin/electron dashboards/home/test/homes.ts [folder for pictures]`. */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { app } from 'electron'
import '../../../server/test/temp.ts'
import { serve } from '../../../server/src/server.ts'
import { readSettings } from '../../../server/src/settings.ts'
import { pretendCalendars } from '../../../server/test/pretend-calendars.ts'
import { SPEAKER, TOKEN, VENTILATION, ZONE, pretendHome } from '../../../server/test/pretend-home.ts'

type Room = { name: string, floor: string | null, lamps: string[], isWarm?: boolean }
type House = { rooms: Room[], loose: string[] }

const FLOORS = [{ floor_id: 'cellar', name: 'Cellar', level: -1 }, { floor_id: 'ground', name: 'Ground floor', level: 0 }, { floor_id: 'up', name: 'Upstairs', level: 1 }]
const room = (name: string, floor: string | null, count: number, isWarm = false): Room => ({ name, floor, isWarm, lamps: ['ceiling', 'wall', 'corner', 'window', 'shelf', 'floor lamp', 'spots'].slice(0, count).map((lamp) => `${name} ${lamp}`) })
const HOMES: Record<string, House> = {
  large: {
    rooms: [
      room('Kitchen', 'ground', 6, true), room('Living room', 'ground', 7, true), room('Dining room', 'ground', 4, true), room('Hall', 'ground', 3), room('Toilet', 'ground', 1), room('Office', 'ground', 5, true),
      room('Landing', 'up', 3), room('Main bedroom', 'up', 6, true), room('Bathroom', 'up', 4, true), room('Emma', 'up', 4, true), room('Louis', 'up', 4, true), room('Guest room', 'up', 3, true),
      room('Laundry', 'cellar', 5), room('Wine cellar', 'cellar', 5),
    ],
    loose: [],
  },
  flat: { rooms: [], loose: ['Desk lamp', 'Bed', 'Kitchen counter', 'Sofa', 'Bathroom mirror', 'Hall', 'Balcony'] },
  mixed: { rooms: [room('Kitchen', null, 3, true), room('Living room', null, 4, true), room('Bedroom', null, 2)], loose: ['Garland', 'Lamp of the neighbours'] },
  long: { rooms: [room('The large room with the piano and the fireplace', 'ground', 4, true), room('Donaudampfschifffahrtsgesellschaftskajüte', 'ground', 2, true), room('Grandmother’s old bedroom at the back', 'up', 3, true), room('WC', 'up', 1)], loose: [] },
}
const idOf = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '_')
const until = async (what: string, isTrue: () => unknown, most = 20_000) => {
  const end = performance.now() + most
  while (!await isTrue()) {
    assert.ok(performance.now() < end, `waited too long: ${what}`)
    await wait(50)
  }
}
const freePort = () => new Promise<number>((resolve) => {
  const server = createServer().listen(0, () => { const { port } = server.address() as AddressInfo; server.close(() => resolve(port)) })
})

const build = async ({ rooms, loose }: House) => {
  const lamps = [...rooms.flatMap(({ lamps, name }) => lamps.map((lamp) => [lamp, idOf(name)] as const)), ...loose.map((lamp) => [lamp, null] as const)]
  const warm = rooms.filter(({ isWarm }) => isWarm).map(({ name }) => [`climate.${idOf(name)}`, idOf(name)] as const)
  const house = await pretendHome(0, {
    isBare: true, floors: FLOORS, areas: rooms.map(({ name, floor }) => ({ area_id: idOf(name), name, floor_id: floor! })), minor: ['light.socket_led'],
    places: Object.fromEntries([...lamps.flatMap(([lamp, area]) => (area ? [[`light.${idOf(lamp)}`, area]] : [])), ...warm, ['light.socket_led', idOf(rooms[0]?.name ?? '')]]),
  })
  lamps.forEach(([lamp], i) => house.set(`light.${idOf(lamp)}`, i % 5 ? 'off' : 'on', { friendly_name: lamp, supported_color_modes: ['brightness'], brightness: i % 5 ? null : 128 }))
  for (const [id] of warm) house.set(id, 'auto', { ...ZONE, friendly_name: 'Thermostat' })
  if (!rooms.length) house.set('climate.flat', 'heat', { friendly_name: 'Heating', temperature: 20, current_temperature: 19.5 })
  house.set('light.socket_led', 'on', { friendly_name: 'Status light' })
  house.set('lock.front', 'locked', { friendly_name: 'Front door' })
  house.set('alarm_control_panel.home', 'disarmed', { friendly_name: 'Alarm' })
  house.set('cover.garage', 'closed', { friendly_name: 'Garage door', device_class: 'garage' })
  house.set('scene.all_open', 'unknown', { friendly_name: 'All doors open' })
  house.set('fan.air', 'on', VENTILATION)
  house.set('fan.ceiling', 'on', { friendly_name: 'Fan above the bed' })
  house.set('media_player.box', 'playing', { ...SPEAKER, supported_features: 16384 + 1 + 4 })
  house.set('media_player.tv', 'off', { friendly_name: 'TV', device_class: 'tv', supported_features: 128 + 256 })
  house.set('media_player.phone', 'unavailable', { friendly_name: 'An old phone' })
  house.set('weather.home', 'cloudy', { friendly_name: 'Home', temperature: 4, temperature_unit: '°C', precipitation_unit: 'mm', wind_speed_unit: 'km/h' })
  house.set('calendar.family', 'off', { friendly_name: 'Family' })
  return house
}

const open = async (settings: { connections: object, mayChange?: boolean }, secrets: Record<string, object> = {}) => {
  const [folder, port] = [mkdtempSync(`${tmpdir()}/homes-`), await freePort()]
  for (const [name, secret] of Object.entries(secrets)) writeFileSync(`${folder}/${name}`, JSON.stringify(secret))
  const text = JSON.stringify({ port, screens: [{ id: 'wall', name: 'Wall', key: randomBytes(32).toString('hex'), dashboard: null }], ...settings })
  writeFileSync(`${folder}/screens.json`, text)
  const { screens: [wall] } = await serve(readSettings(text, folder), `${folder}/screens.json`)
  const call = async (path: string, body?: object) => { const answer = await fetch(`http://127.0.0.1:${port}/api/${path}`, body && { method: 'POST', body: JSON.stringify(body) }); assert.equal(answer.status, 200, path); return answer.json() }
  const { id } = await call('dashboards', { example: 'home' })
  await call('screens/wall', { dashboard: id })
  const inPage = (code: string): Promise<any> | undefined => wall.page()?.mainFrame.executeJavaScript(code).catch(() => null)
  await until('the page is there', () => inPage(`document.querySelector('.dock') !== null`))
  const texts = (what: string) => inPage(`[...document.querySelectorAll('${what}')].map(({ textContent }) => textContent)`)
  return {
    call, inPage, texts, saved: (file = 'screens.json') => JSON.parse(readFileSync(`${folder}/${file}`, 'utf8')),
    go: async (page: string) => { await inPage(page === 'Home' ? `document.querySelector('[data-back]')?.click()` : `document.dispatchEvent(new CustomEvent('hold', { detail: ${JSON.stringify(page)} }))`); await wait(150) },
    click: async (what: string) => { await inPage(`document.querySelector(${JSON.stringify(what)}).click()`); await wait(300) },
    drawing: async (what: string) => { const answer = await fetch(`http://127.0.0.1:${port}/drawings/${what}.png?width=1872&height=1404&dpi=227&shades=2&touch=1&live=1`); assert.equal(answer.status, 200); return Buffer.from(await answer.arrayBuffer()) },
    picture: async (file: string) => { await wait(900); writeFileSync(file, Buffer.from(await (await fetch(`http://127.0.0.1:${port}/screens/wall/page.png`)).arrayBuffer())) },
  }
}

const run = async () => {
  const folder = process.argv.slice(2).find((one) => one.startsWith('/'))
  if (folder) mkdirSync(folder, { recursive: true })
  const look = async (home: Awaited<ReturnType<typeof open>>, name: string, pages: string[]) => {
    for (const page of folder ? ['Home', ...pages] : []) { await home.go(page); await home.picture(`${folder}/${name}-${page.replace(/\W+/g, '-').toLowerCase()}.png`) }
  }
  for (const [name, house] of Object.entries(HOMES)) {
    const ha = await build(house)
    const home = await open({ connections: { house: { kind: 'home-assistant', access: 'ha.json' } } }, { 'ha.json': { url: ha.url, token: TOKEN } })
    const count = [...house.rooms, ...house.loose.length ? [0] : []].length
    /** The rooms come a moment after the page, and until then there is no such page to open. */
    await until(`${name} shows its rooms`, async () => { await home.go('Rooms'); return (await home.texts('.on-rooms .name b'))?.length >= count })
    await until(`${name} has its places`, async () => count === 1 || (await home.texts('.on-rooms .name b')).includes(house.rooms[0].name))
    assert.equal(home.saved().mayChange, true)
    assert.deepEqual([home.saved().things, home.saved().dashboards], [undefined, undefined], 'nothing is written for a lamp')
    const all = JSON.stringify(await home.inPage(`new Promise((resolve) => window.home.listen(({ things }) => resolve(Object.values(things).map(({ label }) => label))))`))
    for (const never of ['Front door', 'Alarm', 'Garage door', 'All doors open', 'Status light']) assert.ok(!all.includes(never), never)
    const followed = ha.heard.filter(({ type }) => type === 'subscribe_entities').flatMap(({ entity_ids: ids }) => ids ?? [])
    assert.ok(followed.length > 0 && !followed.some((id) => /^(lock|alarm_control_panel|scene)|garage|led/.test(id)), 'nobody follows them either')
    await look(home, name, ['Controls', 'Rooms', 'Arrange', `Light:${house.rooms[0]?.name ?? 'Home'}`, 'Climate', 'Music', 'Quick', 'Apps', 'Scenes', 'Calendar'])
    console.log(`ok: ${name}, ${house.rooms.length} rooms and ${all.split(',').length} things, without what is locked or hidden`)
    if (name !== 'large') continue

    const rooms = () => home.texts('.on-rooms .name b')
    await home.go('Rooms')
    assert.deepEqual((await rooms()).slice(0, 4), ['Ground floor', 'Dining room', 'Hall', 'Kitchen'])
    assert.deepEqual((await rooms()).slice(-2), ['Laundry', 'Wine cellar'])
    await home.go('Arrange')
    await home.click('[data-do=moveRoom][data-arg="-1 Kitchen"]')
    await home.click('[data-do=moveRoom][data-arg="-1 Kitchen"]')
    await home.click('[data-do=leaveOut][data-arg="Hall"]')
    await home.go('Rooms')
    assert.deepEqual((await rooms()).slice(0, 4), ['Ground floor', 'Kitchen', 'Dining room', 'Living room'])
    await until('the server keeps it', () => home.saved('screens.json.pockets').wall?.home?.rooms?.out.join() === 'Hall')
    const before = ha.heard.length
    await home.go('Scenes')
    await home.click('[data-do=setMood][data-arg=Off]')
    await wait(1500)
    const asked = ha.heard.slice(before).filter(({ type }) => type === 'call_service').map(({ target }) => (target as { entity_id: string }).entity_id)
    assert.ok(asked.length > 0 && !asked.some((id) => id.startsWith('light.hall')), asked.join())
    console.log('ok: rooms in another order, and one that is left out is not switched off either')

    await ha.stop()
    await until('the corner says that something is away', () => home.inPage(`document.querySelector('.corner') !== null`))
    await home.go('Rooms')
    assert.equal((await rooms()).length, 14, 'the rooms stay while Home Assistant is offline')
    console.log('ok: without an answer of Home Assistant the rooms stay')
  }

  const flat = await build(HOMES.flat)
  const house = await open({ connections: { house: { kind: 'home-assistant', access: 'ha.json' } } }, { 'ha.json': { url: flat.url, token: TOKEN } })
  const card = await house.drawing('_example.home')
  if (folder) writeFileSync(`${folder}/example.png`, card)
  assert.notDeepEqual(card, await house.drawing('home'), 'the example shows a home that is made up, never this one')
  console.log('ok: the picture next to the examples is of a home that is made up')

  const nothing = await open({ connections: {}, mayChange: false })
  assert.equal(nothing.saved().mayChange, false)
  await look(nothing, 'nothing', ['Apps', 'Quick', 'Clock'])
  assert.deepEqual(await nothing.inPage(`[...document.querySelectorAll('.problem')].length`), 0)
  const { url, stop } = await pretendCalendars()
  const agenda = await open({ connections: { ours: { kind: 'calendar', access: 'calendars.json' } } }, { 'calendars.json': { calendars: { Noor: `${url}/hidden-noor?export` } } })
  await until('a calendar by its address is there', async () => { await agenda.go('Apps'); return (await agenda.texts('.grid span')).includes('Calendar') })
  await look(agenda, 'calendar', ['Calendar'])
  stop()
  console.log('ok: without Home Assistant there are no rooms, and a calendar by its address is there')
}

app.setPath('userData', mkdtempSync(`${tmpdir()}/homes-data-`))
app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})
app.whenReady().then(run).then(() => app.exit(0), (error) => { console.error(error); app.exit(1) })
