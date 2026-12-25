import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { setImmediate as moment, setTimeout as wait } from 'node:timers/promises'
import { readEntities, readEvent } from '../src/connections/home-assistant/data.ts'
import type { HomeData } from '../src/connections/home-assistant/data.ts'
import { followHome } from '../src/connections/home-assistant/follow.ts'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import type { News } from '../src/things/kinds.ts'
import { TOKEN, pretendHome } from './pretend-home.ts'

const until = async (isTrue: () => unknown, most = 8000) => {
  const end = performance.now() + most
  while (!isTrue()) {
    assert.ok(performance.now() < end, `waited too long for ${isTrue}`)
    await wait(20)
  }
}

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
  followHome({ url: `${first.url}/`, token: TOKEN }, wanted, (now) => { data = now }, (text) => said.push(text))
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

test('data that makes no sense never stops the server', { timeout: 40_000 }, async () => {
  const home = await pretendHome()
  let data!: HomeData
  followHome({ url: home.url, token: TOKEN }, ['light.lamp', 'weather.town', 'calendar.family'], (now) => { data = now }, () => {})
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

test('a home that takes connections and says nothing does not collect them', { timeout: 40_000 }, async () => {
  const home = await pretendHome(0, { isMute: true })
  followHome({ url: home.url, token: TOKEN }, ['light.lamp'], () => {}, () => {})
  await wait(13_000)
  assert.ok(home.sockets() <= 1, `${home.sockets()} connections`)
  await home.stop()
})

test('stops asking when the token is wrong', async () => {
  const home = await pretendHome()
  const said: string[] = []
  followHome({ url: home.url, token: 'wrong-token' }, ['light.lamp'], () => {}, (text) => said.push(text))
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
    { id: 'light.lamp', kind: 'light', label: 'Lamp' }, { id: 'light.other', kind: 'light', label: 'Other lamp' },
    { id: 'weather.town', kind: 'weather', label: 'weather.town' }, { id: 'calendar.family', kind: 'calendar', label: 'Family' },
  ])
  let news!: News
  const connection = homeAssistant.open(null, secret, ['light.lamp'], (newest) => { news = newest }, () => {})
  await assert.rejects(connection.act('light.lamp', 'dim', 5), /is away/)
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
