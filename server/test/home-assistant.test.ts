import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { setImmediate as moment, setTimeout as wait } from 'node:timers/promises'
import './temp.ts'
import { readEntities, readEvent } from '../src/connections/home-assistant/data.ts'
import type { HomeData } from '../src/connections/home-assistant/data.ts'
import { followHome } from '../src/connections/home-assistant/follow.ts'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import { MANY } from '@elsmr/aplat-kit'
import type { News } from '../src/things/connection.ts'
import { said, seen } from './fits.ts'
import type { Thing } from '@elsmr/aplat-kit'
import { openThings } from '../src/things/things.ts'
import { connect, manyIn, readAllowed } from '../src/things/allowed.ts'
import { hurry } from './clock.ts'
import { SPEAKER, TOKEN, VENTILATION, ZONE, pretendHome } from './pretend-home.ts'

hurry()

const until = async (isTrue: () => unknown, most = 8000) => {
  const end = performance.now() + most
  while (!isTrue()) {
    assert.ok(performance.now() < end, `waited too long for ${isTrue}`)
    await wait(20)
  }
}

test('a ventilation of Loxone has its speed in four steps, and none of the names that PyLoxone makes up', async (t) => {
  const house = await pretendHome()
  house.set('fan.air', 'on', { ...VENTILATION, platform: 'loxone', preset_mode: 'Low', percentage: 40, percentage_step: 1, supported_features: 57 })
  house.set('fan.ceiling', 'off', { friendly_name: 'Ceiling', percentage: 0, percentage_step: 100 / 3, supported_features: 49 })
  const access = `${await mkdtemp(`${tmpdir()}/home-`)}/home.json`
  await writeFile(access, JSON.stringify({ url: house.url, token: TOKEN }))
  const connections = new Map([['house', { source: homeAssistant, settings: null, access }]])
  const allowed = readAllowed({ air: { from: 'house', id: 'fan.air', can: ['mode', 'speed'] }, ceiling: { from: 'house', id: 'fan.ceiling', can: ['speed'] } }, connections)
  const things = openThings({ connections, allowed, mayChange: true }, () => {})
  t.after(() => { things.become({ connections: new Map(), allowed: new Map(), mayChange: false }); return house.stop() })
  const now = (name: string) => things.now().things[name] as unknown as Extract<Thing, { kind: 'fan' }>
  await until(() => now('air')?.isThere && now('ceiling')?.isThere)
  assert.deepEqual([now('air').mode, now('air').modes, now('air').speed, now('air').speeds], [null, [], 40, [25, 50, 75, 100]])
  assert.deepEqual([now('ceiling').speed, now('ceiling').speeds], [0, [33, 66, 100]], 'one with three speeds of its own')
  assert.equal(await things.act('air', 'speed', 75), null)
  await until(() => now('air').speed === 75)
  assert.deepEqual(house.heard.at(-1)?.service_data, { percentage: 75 })
  assert.match(String(await things.act('air', 'speed', 120)), /does not|makes no sense|may not/)
})

test('entities are added, changed and removed without touching the old ones', () => {
  const old = readEntities({}, { a: { 'light.a': { s: 'on', a: { brightness: 5, effect: 'x' } }, 'light.b': { s: 'off' } } })
  const now = readEntities(old, { c: { 'light.a': { '+': { a: { brightness: 9 } }, '-': { a: ['effect'] } }, 'light.unknown': { '+': { s: 'on' } } }, r: ['light.b'] })
  assert.deepEqual(now, { 'light.a': { state: 'on', attributes: { brightness: 9 } } })
  assert.deepEqual(old['light.a'].attributes, { brightness: 5, effect: 'x' })
})

test('entities that make no sense are refused as a whole', () => {
  for (const odd of [null, 'x', [], { a: null }, { a: { 'light.a': null } }, { a: { 'light.a': { s: 'on', a: 'x' } } }, { c: { 'light.b': { '+': null } } }, { r: 'x' }]) {
    assert.throws(() => readEntities({ 'light.b': { state: 'on', attributes: {} } }, odd), /strange/, JSON.stringify(odd))
  }
})

test('events keep only what a page shows', () => {
  assert.deepEqual(readEvent({ summary: 'Dinner', start: '2026-12-25', end: '2026-12-26', description: 'secret', location: null }),
    { title: 'Dinner', start: '2026-12-25', end: '2026-12-26', place: '' })
})

test('follows a home, only what was asked for, through a restart', { timeout: 30_000 }, async (t) => {
  const first = await pretendHome()
  first.broken.add('calendar/event/subscribe')
  const wanted = ['light.lamp', 'weather.town', 'calendar.family']
  let data!: HomeData
  const said: string[] = []
  t.after(followHome({ url: `${first.url}/`, token: TOKEN }, wanted, (now) => { data = now }, (text) => said.push(text)).close)
  await until(() => data?.hourly['weather.town'])
  assert.deepEqual(Object.keys(data.entities).toSorted(), wanted.toSorted())
  assert.equal(data.entities['light.lamp'].attributes.brightness, 128)
  assert.deepEqual([data.daily['weather.town'].list[0].temperature, data.hourly['weather.town'].list[0].temperature], [1, 2])
  assert.equal(data.events['calendar.family'], undefined)
  first.broken.clear()
  await until(() => data.events['calendar.family']?.list[0].title === 'Dinner')

  first.set('light.lamp', 'off')
  await until(() => data.entities['light.lamp'].state === 'off')
  await first.stop()
  await until(() => data.isAway)
  assert.ok(data.at && data.entities['light.lamp'].state === 'off' && data.events['calendar.family'], 'the last data stays')

  const second = await pretendHome(first.port, { broken: ['weather/subscribe_forecast'] })
  await until(() => !data.isAway && data.events['calendar.family'].isOld === false)
  assert.ok(data.daily['weather.town'].isOld && data.daily['weather.town'].list.length, 'a forecast from before is there, but says so')
  second.broken.clear()
  await until(() => !data.daily['weather.town'].isOld && !data.hourly['weather.town'].isOld)
  assert.equal(data.entities['light.lamp'].state, 'on')
  await until(() => second.heard.filter(({ type }) => type.includes('subscribe')).length >= 4)
  second.set('light.lamp', 'on', { brightness: 77 })
  await until(() => data.entities['light.lamp'].attributes.brightness === 77)
  assert.ok(!said.join().includes(TOKEN))
  assert.ok(![...first.heard, ...second.heard].some(({ type }) => type === 'call_service'))
  t.after(() => second.stop())
})

test('a calendar is followed until the next question about it has worked', async (t) => {
  const home = await pretendHome()
  let data!: HomeData
  const said: string[] = []
  const soon = async (isTrue: () => unknown) => {
    const end = performance.now() + 3000
    while (!isTrue()) {
      assert.ok(performance.now() < end, `waited too long for ${isTrue}`)
      await moment()
    }
    for (let i = 0; i < 100; i++) await moment()
  }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  syncBuiltinESMExports()
  t.after(() => { t.mock.timers.reset(); syncBuiltinESMExports(); return home.stop() })
  const title = () => data?.events['calendar.family']?.list[0].title
  const { close } = followHome({ url: home.url, token: TOKEN }, ['calendar.family'], (now) => { data = now }, (text) => said.push(text))
  t.after(close)
  await soon(() => title() === 'Dinner')
  home.broken.add('calendar/event/subscribe')
  t.mock.timers.tick(3_600_000)
  await soon(() => said.some((text) => text.includes('events of calendar.family')))
  home.push('calendar/event/subscribe', { events: [{ summary: 'Lunch' }] })
  await soon(() => title() === 'Lunch')
  home.broken.clear()
  t.mock.timers.tick(10_000)
  await soon(() => title() === 'Dinner' && home.heard.some(({ type }) => type === 'unsubscribe_events'))
})

test('data that makes no sense never stops the server', { timeout: 40_000 }, async (t) => {
  const home = await pretendHome()
  let data!: HomeData
  t.after(followHome({ url: home.url, token: TOKEN }, ['light.lamp', 'weather.town', 'calendar.family'], (now) => { data = now }, () => {}).close)
  const isGood = () => data && !data.isAway && data.events['calendar.family']?.isOld === false && data.daily['weather.town']?.isOld === false
  await until(isGood)
  home.push('calendar/event/subscribe', { events: null })
  home.push('weather/subscribe_forecast', { type: 'daily', forecast: null })
  await until(() => data.events['calendar.family'].isOld && data.daily['weather.town'].isOld)
  assert.equal(data.events['calendar.family'].list.length, 1)
  home.push('calendar/event/subscribe', { events: [null, { summary: 'Good' }] })
  await until(() => data.events['calendar.family'].list[0].title === 'Good')
  for (const events of ['x', undefined, 5]) {
    home.push('calendar/event/subscribe', { events })
    await until(() => data.events['calendar.family'].isOld)
    home.push('calendar/event/subscribe', { events: [] })
    await until(() => !data.events['calendar.family'].isOld)
  }
  home.push('weather/subscribe_forecast', null)
  await until(() => data.daily['weather.town'].isOld)
  for (const odd of [null, { a: { 'light.lamp': { s: 'on', a: 5 } } }]) {
    home.push('subscribe_entities', odd)
    await until(() => data.isAway)
    await until(isGood)
  }
  await home.stop()
})

test('a home that takes connections and says nothing does not collect them', { timeout: 40_000 }, async (t) => {
  const home = await pretendHome(0, { isMute: true })
  t.after(followHome({ url: home.url, token: TOKEN }, ['light.lamp'], () => {}, () => {}).close)
  await wait(13_000)
  assert.ok(home.sockets() <= 1, `${home.sockets()} connections`)
  await home.stop()
})

test('stops asking when the token is wrong', async (t) => {
  const home = await pretendHome()
  const said: string[] = []
  t.after(followHome({ url: home.url, token: 'wrong-token' }, ['light.lamp'], () => {}, (text) => said.push(text)).close)
  await until(() => said.length)
  await wait(2500)
  assert.deepEqual(said, ['Home Assistant refuses the token'])
  assert.equal(home.heard.length, 1)
  await home.stop()
})

test('does what it is asked, says when that fails, and stays closed', async () => {
  const home = await pretendHome()
  const secret = { url: home.url, token: TOKEN }
  assert.deepEqual(await homeAssistant.list(null, secret), [
    { id: 'light.lamp', kind: 'light', label: 'Lamp' }, { id: 'light.other', kind: 'light', label: 'Other lamp', isHidden: true },
    { id: 'weather.town', kind: 'weather', label: 'weather.town' }, { id: 'calendar.family', kind: 'calendar', label: 'Family' },
  ])
  let news!: News
  const connection = homeAssistant.open(null, secret, ['light.lamp'], (newest) => { news = said(newest) }, () => {})
  await assert.rejects(connection.act('light.lamp', 'dim', 5), /is offline/)
  await until(() => news && !news.isAway)
  await connection.act('light.lamp', 'dim', 5)
  assert.deepEqual(home.heard.at(-1)!.service_data, { brightness_pct: 5 })
  home.broken.add('call_service')
  await assert.rejects(connection.act('light.lamp', 'dim', 6), /did not do it: not ready/)
  connection.close()
  await until(() => home.sockets() === 0)
  await wait(2500)
  assert.equal(home.sockets(), 0)
  await home.stop()
})

test('a page sets the heating, the ventilation and the music, and knows the rain', async (t) => {
  const house = await pretendHome()
  house.set('climate.living', 'auto', ZONE)
  house.set('fan.air', 'on', VENTILATION)
  house.set('media_player.box', 'paused', SPEAKER)
  const access = `${await mkdtemp(`${tmpdir()}/home-`)}/home.json`
  await writeFile(access, JSON.stringify({ url: house.url, token: TOKEN }))
  const connections = new Map([['house', { source: homeAssistant, settings: null, access }]])
  const allowed = readAllowed({
    heat: { from: 'house', id: 'climate.living', can: ['set', 'mode'] }, air: { from: 'house', id: 'fan.air', can: ['mode'] },
    music: { from: 'house', id: 'media_player.box', can: ['play', 'pause', 'next', 'volume'] }, silent: { from: 'house', id: 'media_player.box' }, sky: { from: 'house', id: 'weather.town' },
  }, connections)
  const things = openThings({ connections, allowed, mayChange: true }, () => {})
  t.after(() => { things.become({ connections: new Map(), allowed: new Map(), mayChange: false }); return house.stop() })
  const now = <K extends Thing['kind']>(name: string) => seen(things.now().things)[name] as unknown as Extract<Thing, { kind: K }>
  await until(() => now<'weather'>('sky')?.hourly.length)
  assert.deepEqual([now<'climate'>('heat').mode, now<'fan'>('air').mode, now<'media'>('music').state], ['auto', 'auto', 'paused'])

  for (const wish of [['heat', 'mode', 'comfort'], ['heat', 'set', 20.52], ['air', 'mode', 'high'], ['music', 'play', true], ['music', 'next', true], ['music', 'volume', 45]]) assert.equal(await things.act(wish[0], wish[1], wish[2]), null)
  await until(() => now<'media'>('music').volume === 45)
  const [{ target, mode }, air, { state, title }] = [now<'climate'>('heat'), now<'fan'>('air'), now<'media'>('music')]
  assert.deepEqual([target, mode, air.mode, state, title], [20.5, 'comfort', 'high', 'playing', 'Next song'])
  await things.act('heat', 'mode', 'auto')
  await until(() => now<'climate'>('heat').mode === 'auto')

  const count = house.heard.length
  for (const wish of [['heat', 'mode', 'Building protection'], ['heat', 'set', NaN], ['heat', 'set', '20'], ['air', 'mode', 'turbo'], ['music', 'volume', 101], ['music', 'play', false]]) assert.match(String(await things.act(wish[0], wish[1], wish[2])), /does not know this value/)
  assert.equal(await things.act('silent', 'play', true), 'This page may not do that.')
  assert.equal(house.heard.length, count)

  await until(() => now<'weather'>('sky').daily.length)
  const { hourly, daily } = now<'weather'>('sky')
  assert.deepEqual([hourly.length, daily.length, hourly.slice(0, 4).map(({ precipitation }) => precipitation), daily[1].precipitation, daily[1].templow], [48, 6, [0, 0.5, 1, 1.5], 0.5, -3])
  assert.equal(house.heard.filter(({ type }) => type === 'weather/subscribe_forecast').length, 2, 'the home tells what is new, nobody asks again')
})

test('lists what can go on a page, and nothing about people or locks', async () => {
  const home = await pretendHome()
  const file = `${await mkdtemp(`${tmpdir()}/home-`)}/home.json`
  const list = async (access: unknown) => {
    await writeFile(file, typeof access === 'string' ? access : JSON.stringify(access))
    return new Promise<{ code: unknown, out: string, problem: string }>((resolve) => {
      execFile(process.execPath, [new URL('../src/connections/home-assistant/list.ts', import.meta.url).pathname, file], (error, out, problem) => resolve({ code: error?.code ?? 0, out, problem }))
    })
  }
  const good = await list({ url: home.url, token: TOKEN })
  assert.equal(good.out.trim(), `areas
  Kitchen

light
  (no area) | Other lamp | light.other (hidden)
  Kitchen | Lamp | light.lamp

weather
  (no area) | (no name) | weather.town

calendar
  (no area) | Family | calendar.family`)
  assert.ok(home.heard.every(({ type }) => ['auth', 'supported_features', 'get_states'].includes(type) || type.endsWith('_registry/list')))
  assert.match((await list({ url: home.url, token: 'wrong-token' })).problem, /refuses the token/)
  const broken = await list(`{ "token": "${TOKEN}"`)
  assert.ok(broken.code === 1 && broken.problem.includes('must be a file like') && !broken.problem.includes(TOKEN))
  await home.stop()
  assert.match((await list({ url: home.url, token: TOKEN })).problem, /does not answer/)
})

test('all of a home that nobody described: with rooms, and without what is hidden, a lock, a garage door or the light of a socket', async (t) => {
  const house = await pretendHome(0, { places: { 'climate.living': 'kitchen', 'light.led': 'kitchen' }, minor: ['light.led'] })
  t.after(house.stop)
  house.set('climate.living', 'auto', ZONE)
  house.set('light.led', 'on')
  house.set('light.gone', 'unavailable', { restored: true })
  house.set('cover.garage', 'closed', { device_class: 'garage' })
  house.set('media_player.tv', 'off', { device_class: 'tv' })
  const access = `${await mkdtemp(`${tmpdir()}/home-`)}/home.json`
  await writeFile(access, JSON.stringify({ url: house.url, token: TOKEN }))
  const things = openThings({ connections: new Map([['house', { source: homeAssistant, settings: null, access }]]), allowed: new Map(), mayChange: true }, () => {})
  const needs = Object.fromEntries(MANY.map((kind) => [kind, { kind, can: [], optional: true, many: true } as const]))
  const page = things.only(() => connect(needs, new Map(), new Map(), things.found()).allowed, manyIn(needs))
  const seen = () => page.now().things
  t.after(page.visit().listen(() => {}))
  await until(() => seen()['climate/house/climate.living']?.area)
  assert.deepEqual(Object.keys(seen()).toSorted(), ['calendar/house/calendar.family', 'climate/house/climate.living', 'light/house/light.lamp', 'media/house/media_player.tv', 'weather/house/weather.town'])
  assert.deepEqual([seen()['climate/house/climate.living'].floor, Object(seen()['media/house/media_player.tv']).isTv], [{ name: 'Ground floor', level: 0 }, true])
  things.become({ connections: new Map(), allowed: new Map(), mayChange: false })
})
