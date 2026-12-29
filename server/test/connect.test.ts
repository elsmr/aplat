import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { openActions } from '../src/actions/actions.ts'
import { withIds } from '../src/actions/catalog.ts'
import { norish } from '../src/connections/norish/source.ts'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import { openStore } from '../src/dashboards/store.ts'
import { FORM } from '../src/form.ts'
import { openManager } from '../src/manager.ts'
import { readSettings } from '../src/settings.ts'
import type { Owned } from '../src/settings.ts'
import { connect } from '../src/things/allowed.ts'
import type { News } from '../src/things/kinds.ts'
import { openThings } from '../src/things/things.ts'
import { hurry } from './clock.ts'
import { pretendCalendars } from './pretend-calendars.ts'
import { TOKEN, pretendHome } from './pretend-home.ts'
import { MCP_KEY, pretendApi, pretendMcp } from './pretend-mcp.ts'
import { KEY, pretendNorish } from './pretend-norish.ts'

hurry()

const until = async (isTrue: () => unknown, most = 8000) => {
  const end = performance.now() + most
  while (!isTrue()) {
    assert.ok(performance.now() < end, `waited too long for ${isTrue}`)
    await wait(20)
  }
}

/** The manager with real things, without screens. `heard` is all that it ever answered or logged. */
const start = (settings = {}) => {
  const folder = mkdtempSync(`${tmpdir()}/connect-`)
  const file = `${folder}/screens.json`
  writeFileSync(file, JSON.stringify({ port: 1, screens: [], mine: 'stays', ...settings }), { mode: 0o600 })
  const heard: string[] = []
  let owned: Owned = readSettings(readFileSync(file, 'utf8'), folder)
  const home = openThings(owned.things, (...text) => heard.push(text.join(' ')))
  const actions = openActions({ connected: () => withIds(home.offers()).map((one) => ({ ...one, name: one.title })) })
  const manage = openManager({
    actions, file, store: openStore(`${folder}/dashboards`), screens: [], home, owned: () => owned,
    connected: (dashboard, needs) => connect(needs, owned.rights.get(dashboard) ?? new Map(), owned.things.allowed, home.found()),
    rehearsals: { wayOf: () => 'look', choose: () => 'look', open: () => { throw new Error('Not in this test.') } }, saveCopy: async (_from, _to, save) => save(), whence: async () => ({ from: null, madeBy: 'you', author: null, source: null, release: null, update: null, wantsMore: false }), lookForUpdates: async () => {}, own: (next, changed) => { owned = next; home.become(next.things, changed); actions.refresh() },
  } as Partial<Parameters<typeof openManager>[0]> as Parameters<typeof openManager>[0])
  const call = async (method: string, path: string, body?: object) => {
    const answer = await manage(method, `/api/${path}`, body ? JSON.stringify(body) : '')
    heard.push(JSON.stringify(answer))
    return { code: answer.code, body: JSON.parse(JSON.stringify(answer.body)) }
  }
  return { folder, file, heard, home, actions, call, saved: () => JSON.parse(readFileSync(file, 'utf8')) }
}

test('a connection is tried, saved with its secret apart, changed and removed', async (t) => {
  const house = await pretendHome()
  t.after(house.stop)
  const { folder, file, heard, call, saved } = start()
  const before = readFileSync(file, 'utf8')
  const { kinds, connections } = (await call('GET', 'connections')).body
  assert.deepEqual([connections, kinds.map(({ kind }: { kind: string }) => kind)], [[], ['home-assistant', 'norish', 'open-meteo', 'calendar']])
  assert.ok(kinds.every(({ label, fields }: { label: string, fields: { label: string, help: string }[] }) => label && fields.length && fields.every((one) => one.label && one.help)))

  const add = (fields: object, name = 'house', kind = 'home-assistant') => call('POST', `connections/${name}`, { kind, fields })
  const problems = [
    [await add({ url: house.url, token: 'wrong-token' }), /refuses the token/],
    [await add({ url: 'http://127.0.0.1:1', token: TOKEN }), /does not answer at this address/],
    [await add({ url: 'homeassistant.local:8123', token: TOKEN }), /"Address" must start with http/],
    [await add({ url: 'http://me:hidden@127.0.0.1', token: TOKEN }), /without a password/],
    [await add({ url: house.url }), /Fill this in too: Token/],
    [await add({ url: house.url, token: TOKEN, access: '/etc/passwd' }), /no field "access"/],
    [await add({}, 'house', 'x'), /"kind" must be one of/],
    [await add({ url: house.url, token: TOKEN }, 'my.house'), /small letters/],
    [await add({ latitude: 91, longitude: 0 }, 'sky', 'open-meteo'), /from -90 to 90/],
    [await call('POST', 'connections/house', { fields: { token: TOKEN } }), /no connection "house"/],
  ] as const
  for (const [{ code, body }, problem] of problems) {
    assert.equal(code, 400)
    assert.match(body.problem, problem)
  }
  assert.deepEqual([readFileSync(file, 'utf8'), readdirSync(folder).toSorted()], [before, ['dashboards', 'screens.json']])

  assert.deepEqual((await add({ url: house.url, token: ` ${TOKEN}\n` })).body,
    { name: 'house', id: 'ha', title: 'Home Assistant', kind: 'home-assistant', state: 'unused', awaySince: null, problem: null, fields: { url: `${house.url}/` }, things: [], usedBy: [] })
  const secret = `${folder}/screens.json.house.secret`
  assert.deepEqual([saved(), statSync(secret).mode & 0o777, JSON.parse(readFileSync(secret, 'utf8'))],
    [{ form: FORM, port: 1, screens: [], mine: 'stays', connections: { house: { kind: 'home-assistant', access: 'screens.json.house.secret' } } }, 0o600, { url: house.url, token: TOKEN }])
  assert.match((await add({ url: house.url, token: TOKEN })).body.problem, /already is a connection/)

  assert.equal((await call('POST', 'connections/house', { fields: { url: `${house.url}/`, token: '' } })).code, 200)
  assert.deepEqual(JSON.parse(readFileSync(secret, 'utf8')), { url: `${house.url}/`, token: TOKEN })
  assert.match((await call('POST', 'connections/house', { fields: { url: 'http://127.0.0.1:1' } })).body.problem, /fill this in again: Token/, 'the token never goes to another address by itself')
  assert.equal((await call('POST', 'connections/house', { fields: { token: 'wrong-token' } })).code, 400)
  assert.equal(JSON.parse(readFileSync(secret, 'utf8')).token, TOKEN)

  const pictures = `${folder}/screens.json.house.kept`
  mkdirSync(pictures)
  writeFileSync(`${pictures}/one.png`, '')
  assert.deepEqual((await call('DELETE', 'connections/house')).body, { things: [], usedBy: [] })
  assert.deepEqual([saved().connections, existsSync(secret) || existsSync(pictures), (await call('DELETE', 'connections/house')).code], [{}, false, 400])
  assert.ok(!heard.join().includes(TOKEN) && !heard.join().includes('wrong-token') && !heard.join().includes('hidden'))
})

test('things are chosen from what is offered, connected to a dashboard, and leave it when they are removed', async (t) => {
  const house = await pretendHome()
  t.after(house.stop)
  house.set('cover.garage', 'closed', { device_class: 'garage', friendly_name: 'Garage' })
  const { folder, home, heard, call, saved } = start()
  await call('POST', 'connections/house', { kind: 'home-assistant', fields: { url: house.url, token: TOKEN } })
  const offered = (await call('GET', 'connections/house/things')).body
  assert.deepEqual(offered.map(({ id }: { id: string }) => id), ['light.lamp', 'light.other', 'weather.town', 'calendar.family'])
  assert.deepEqual(offered[0], { id: 'light.lamp', kind: 'light', label: 'Lamp', possible: ['switch', 'dim'], names: [] })
  for (const id of ['lock.front', 'person.someone', 'cover.garage', 'light.nowhere']) assert.match((await call('POST', 'things/x', { from: 'house', id })).body.problem, /does not offer/)
  assert.match((await call('POST', 'things/x', { from: 'house', id: 'light.lamp', can: ['unlock'] })).body.problem, /can only have/)

  const lamp = { name: 'counter', from: 'house', id: 'light.lamp', kind: 'light', possible: ['switch', 'dim'], usedBy: [] }
  assert.deepEqual((await call('POST', 'things/counter', { from: 'house', id: 'light.lamp' })).body, { ...lamp, can: [], label: 'counter' })
  assert.match((await call('POST', 'things/counter', { from: 'house', id: 'light.other' })).body.problem, /already is a thing/)
  await until(() => home.now().things.counter)
  assert.deepEqual((await call('POST', 'things/counter', { can: ['dim'] })).body, { ...lamp, can: ['dim'], label: 'Lamp' })
  assert.deepEqual((await call('GET', 'connections/house/things')).body[0].names, ['counter'])
  assert.deepEqual((await call('POST', 'things', { mayChange: true })).body, { mayChange: true })
  assert.equal((await call('POST', 'things', { mayChange: 'yes' })).code, 400)

  const { version } = (await call('POST', 'dashboards/clock', { version: null, files: { 'index.html': 'x', 'dashboard.json': JSON.stringify({ name: 'Clock', needs: { lamp: { kind: 'light', can: ['dim'] }, sky: { kind: 'weather' } } }) } })).body
  assert.ok(version)
  const [need] = (await call('GET', 'dashboards')).body[0].needs
  assert.deepEqual([need.suggestion, need.thing, saved().dashboards], ['counter', null, undefined])
  for (const [wish, problem] of [[{ door: null }, /no need "door"/], [{ sky: { thing: 'counter' } }, /must be a weather/], [{ lamp: { thing: 'x' } }, /chose before/], [{ lamp: { thing: 'counter', can: ['switch'] } }, /only asks for: dim/], [{}, /Name a need/]] as const) {
    assert.match((await call('POST', 'dashboards/clock/needs', wish)).body.problem, problem)
  }
  const [connected] = (await call('POST', 'dashboards/clock/needs', { lamp: { thing: 'counter', can: ['dim'] } })).body
  assert.deepEqual([connected.thing, connected.problem, connected.suggestion, saved().dashboards], ['counter', null, null, { clock: { lamp: { thing: 'counter', can: ['dim'] } } }])
  const [{ state, things, usedBy }] = (await call('GET', 'connections')).body.connections
  assert.deepEqual([state, things, usedBy], ['works', ['counter'], ['clock']])
  await call('POST', 'dashboards/clock/needs', { lamp: null })
  assert.deepEqual(saved().dashboards, { clock: {} })
  await call('POST', 'dashboards/clock/needs', { lamp: { thing: 'counter', can: ['dim'] } })
  assert.deepEqual((await call('DELETE', 'things/counter')).body, { usedBy: ['clock'] })
  assert.deepEqual([saved().things, saved().dashboards, home.now().things], [{}, { clock: {} }, {}])

  await call('POST', 'things/counter', { from: 'house', id: 'light.lamp' })
  await until(() => home.stateOf('house').state === 'works')
  await house.stop()
  await until(() => home.stateOf('house').state === 'away')
  const [away] = (await call('GET', 'connections')).body.connections
  assert.ok(away.awaySince && /offline/.test(away.problem))
  await call('DELETE', 'connections/house')
  assert.deepEqual([saved().connections, saved().things, existsSync(`${folder}/screens.json.house.secret`)], [{}, {}, false])
  assert.ok(!heard.join().includes(TOKEN))
})

test('a copy has a name of its own, and the choices and connections of the first, that stays as it is', async () => {
  const lamp = { from: 'house', id: 'light.lamp', can: ['dim'] }
  const { folder, call, saved } = start({ connections: { house: { kind: 'home-assistant', access: 'screens.json.house.secret' } }, things: { lamp }, messages: { from: ['house'], dashboards: { clock: ['read'] } }, dashboards: { clock: { lamp: { thing: 'lamp', can: ['dim'] } } } })
  const about = { name: 'Clock', messages: ['read'], choices: { hours: { ask: 'Time', of: ['24', '12'] } }, needs: { lamp: { kind: 'light', can: ['dim'] } } }
  const { version } = (await call('POST', 'dashboards/clock', { version: null, files: { 'index.html': 'x', 'dashboard.json': JSON.stringify(about), 'choices.json': '{ "hours": "12" }' } })).body
  assert.equal((await call('POST', 'dashboards', { copy: 'clock' })).body.id, 'clock-2')
  assert.equal((await call('POST', 'dashboards', { copy: 'clock', name: 'Küche' })).body.id, 'kuche')
  const all: any[] = (await call('GET', 'dashboards')).body
  assert.deepEqual(all.map(({ id, name }) => [id, name]).toSorted(), [['clock', 'Clock'], ['clock-2', 'Clock 2'], ['kuche', 'Küche']])
  assert.equal(all.find(({ id }) => id === 'clock').version, version)
  for (const id of ['clock-2', 'kuche']) assert.deepEqual([saved().dashboards[id], saved().messages.dashboards[id], JSON.parse(readFileSync(`${folder}/dashboards/${id}/choices.json`, 'utf8')).hours], [{ lamp: { thing: 'lamp', can: ['dim'] } }, ['read'], '12'])
  assert.match((await call('POST', 'dashboards', { copy: 'nope' })).body.problem, /There is no dashboard "nope"/)
  assert.match((await call('POST', 'dashboards', {})).body.problem, /Give an "example", or "copy"/)
})

test('a dashboard takes one of two homes or none, and one that is removed never becomes the other', async (t) => {
  const [house, cabin] = [await pretendHome(), await pretendHome()]
  t.after(house.stop)
  t.after(cabin.stop)
  const { call, saved } = start()
  await call('POST', 'connections/house', { kind: 'home-assistant', fields: { url: house.url, token: TOKEN } })
  const second = (await call('POST', 'connections', { app: 'ha', another: true, title: 'Cabin', address: cabin.url, key: TOKEN })).body
  assert.deepEqual([second.name, second.title], ['ha-2', 'Cabin'])
  assert.equal((await call('POST', 'connections', { app: second.id, address: cabin.url, key: TOKEN })).body.name, second.name, 'again is the same one')
  const page = { 'index.html': 'x', 'dashboard.json': JSON.stringify({ name: 'Lamps', uses: { ha: ['states'] }, needs: { lamp: { kind: 'light', can: [], optional: true } } }) }
  for (const id of ['old', 'chose', 'none']) await call('POST', `dashboards/${id}`, { version: null, files: page })
  await call('POST', 'dashboards/plain', { version: null, files: { 'index.html': 'x', 'dashboard.json': '{ "name": "Plain" }' } })
  const taken = async (id: string) => (await call('GET', `dashboards/${id}/connections`)).body.map((one: any) => [one.app, one.connection, one.isChosen, one.options.map(({ connection }: any) => connection)])
  assert.deepEqual([await taken('old'), await taken('plain')], [[['ha', 'house', false, ['house', second.name]]], []])
  await call('POST', 'dashboards/chose/connections', { ha: second.name })
  await call('POST', 'dashboards/none/connections', { ha: null })
  assert.deepEqual([await taken('chose'), await taken('none')], [[['ha', second.name, true, ['house', second.name]]], [['ha', null, true, ['house', second.name]]]])
  for (const [wrong, problem] of [[{ ha: 'barn' }, /"barn" is no connection of Home Assistant/], [{ norish: null }, /does not use "norish"/], [{ ha: 1 }, /./]] as const) {
    const { code, body } = await call('POST', 'dashboards/old/connections', wrong)
    assert.equal(code, 400)
    assert.match(body.problem, problem)
  }
  assert.deepEqual((await call('GET', 'dashboards/chose/offers')).body.lamp.map(({ from }: any) => from).filter((from: string) => from !== second.name), [])
  assert.deepEqual((await call('GET', 'dashboards/none/offers')).body.lamp, [])
  assert.match((await call('POST', 'dashboards/none/need', { need: 'lamp', from: 'house', thing: 'light.lamp' })).body.problem, /does not use the connection "house"/)
  const usedBy = async () => Object.fromEntries((await call('GET', 'connections')).body.connections.map((one: any) => [one.name, one.usedBy.toSorted()]))
  assert.deepEqual(await usedBy(), { house: ['old'], [second.name]: ['chose'] })

  assert.deepEqual((await call('DELETE', 'connections/house')).body.usedBy, ['old'])
  assert.deepEqual(await taken('old'), [['ha', null, true, [second.name]]])
  await call('DELETE', `connections/${second.name}`)
  assert.deepEqual(saved().links, { old: { ha: null }, none: { ha: null }, chose: {} })
})

test('a connection whose file is gone says so without a path, and can be filled in again', async (t) => {
  const house = await pretendHome()
  t.after(house.stop)
  const { folder, heard, call } = start({ connections: { house: { kind: 'home-assistant', access: 'screens.json.house.secret' } } })
  const [{ problem }] = (await call('GET', 'connections')).body.connections
  assert.equal(problem, 'Its address or key cannot be read. Fill it in again.')
  assert.ok(heard.some((text) => text.includes(`${folder}/screens.json.house.secret is not there`)), 'the log has all of it')
  assert.equal((await call('POST', 'connections/house', { fields: { url: house.url, token: TOKEN } })).body.problem, null)
})

test('a dashboard gets the messages that it asks for only when the owner agrees, and what it asks for later waits', async () => {
  const { call, saved } = start({ messages: { from: ['house'] } })
  const save = async (version: string | null, messages?: string[]) => (await call('POST', 'dashboards/clock', { version, files: { 'index.html': 'x', 'dashboard.json': JSON.stringify({ name: 'Clock', messages }) } })).body.version
  const messages = async () => (await call('GET', 'dashboards')).body[0].messages
  const allow = (can: unknown) => call('POST', 'dashboards/clock/messages', { can })
  const first = await save(null)
  assert.deepEqual(await messages(), { can: [], problem: null })
  assert.match((await allow(['read'])).body.problem, /only asks for: nothing/)
  const second = await save(first, ['read'])
  assert.deepEqual(await messages(), { can: ['read'], problem: 'Waits for you to allow: read.' })
  assert.match((await allow(['read', 'seen'])).body.problem, /only asks for: read/)
  for (const wrong of ['read', undefined]) assert.match((await allow(wrong)).body.problem, /"can"/)
  assert.deepEqual((await allow(['read'])).body, { can: ['read'], problem: null })
  assert.deepEqual(saved().messages, { from: ['house'], dashboards: { clock: ['read'] } })
  await save(second, ['read', 'seen'])
  assert.deepEqual(await messages(), { can: ['read', 'seen'], problem: 'Waits for you to allow: seen.' })
  await allow([])
  assert.equal((await messages()).problem, 'Waits for you to allow: read, seen.')
})

test('commands at once all count, and a slow connection does not hold up the others', async (t) => {
  const [mute, house] = await Promise.all([pretendHome(0, { isMute: true }), pretendHome()])
  t.after(() => Promise.all([mute.stop(), house.stop()]))
  const { call, saved } = start()
  await call('POST', 'connections/house', { kind: 'home-assistant', fields: { url: house.url, token: TOKEN } })
  const slow = call('POST', 'connections/mute', { kind: 'home-assistant', fields: { url: mute.url, token: TOKEN } })
  const started = performance.now()
  await Promise.all(['a', 'b', 'c'].map((name) => call('POST', `things/${name}`, { from: 'house', id: 'light.lamp' })))
  assert.ok(performance.now() - started < 3000)
  assert.deepEqual(Object.keys(saved().things).toSorted(), ['a', 'b', 'c'])
  assert.match((await slow).body.problem, /does not answer/)
  assert.deepEqual(Object.keys(saved().connections), ['house'])
})

test('Home Assistant and Norish follow more without a gap', async (t) => {
  const [house, kitchen] = await Promise.all([pretendHome(), pretendNorish()])
  t.after(() => Promise.all([house.stop(), kitchen.stop()]))
  for (const { source, secret, first, more, isWhole } of [
    { source: homeAssistant, secret: { url: house.url, token: TOKEN }, first: ['weather.town'], more: ['weather.town', 'light.lamp', 'calendar.family'], isWhole: (one: any) => one?.daily.length === 6 && one.hourly.length === 48 },
    { source: norish, secret: { url: kitchen.url, key: KEY }, first: ['groceries'], more: ['groceries', 'meals'], isWhole: (one: any) => one?.items.length === 3 },
  ]) {
    const all: News[] = []
    const connection = source.open(null, secret, first, (news) => all.push(news), () => {})
    await until(() => isWhole(all.at(-1)?.things[first[0]]))
    all.splice(0)
    connection.want!([...more, 'light.other'].filter((id) => source.kindOf(id)))
    connection.want!(more)
    await until(() => more.every((id) => all.at(-1)?.things[id]))
    connection.want!(first)
    await wait(100)
    const count = all.length
    connection.want!(more)
    await until(() => all.length > count && more.every((id) => all.at(-1)?.things[id]))
    assert.ok(all.every(({ isAway, things }) => !isAway && isWhole(things[first[0]])), source.kind)
    if (source === homeAssistant) {
      house.set('light.lamp', 'on', { brightness: 255 })
      await until(() => Object(all.at(-1)?.things['light.lamp']).level === 100)
      assert.equal(house.sockets(), 1)
      assert.ok(house.heard.every(({ type, entity_ids }) => type !== 'subscribe_entities' || entity_ids!.length))
    }
    connection.close()
  }
})

test('an app is connected by its address, and its key and address never come back', async (t) => {
  const [washing, open, plain, house] = await Promise.all([pretendMcp(), pretendMcp('alone', { needsKey: false }), pretendApi(), pretendHome()])
  t.after(() => Promise.all([washing.stop(), open.stop(), plain.stop(), house.stop()]))
  const { folder, heard, actions, call, saved } = start()
  const add = async (body: object) => call('POST', 'connections', body)
  for (const [wrong, problem] of [
    [{ address: washing.origin }, /wants you to sign in/], [{ address: washing.url, key: 'wrong-key' }, /does not accept the key/], [{ address: 'http://127.0.0.1:1' }, /no connection/], [{ address: 'washing.local' }, /must start with http/],
    [{ address: 'http://me:hidden@127.0.0.1/' }, /without a password/], [{}, /must start with http/], [{ app: 'nope' }, /no app "nope"/], [{ app: 'todoist' }, /Give the "key" too/],
    [{ address: plain.url, key: 'a-key', send: 'nonsense' }, /"send" says/], [{ app: 'immich', address: plain.url, key: 'a-key' }, /answered 404/],
  ] as const) assert.match((await add(wrong)).body.problem ?? 'none', problem, JSON.stringify(wrong))
  assert.deepEqual(readdirSync(folder).toSorted(), ['dashboards', 'screens.json'])

  const { body } = await add({ address: washing.origin, key: ` ${MCP_KEY}\n` })
  assert.deepEqual([body.name, body.id, body.title, body.kind, body.fields], ['washing-machine', 'washing-machine', 'Washing machine', 'mcp', { send: 'Authorization: Bearer {key}' }])
  assert.deepEqual(saved().connections, { 'washing-machine': { kind: 'mcp', label: 'Washing machine', access: 'screens.json.washing-machine.secret' } })
  assert.equal(statSync(`${folder}/screens.json.washing-machine.secret`).mode & 0o777, 0o600)
  assert.equal((await add({ address: `${open.origin}/` })).body.name, 'washing-machine-2')
  assert.deepEqual((await add({ address: plain.url })).body.kind, 'api')
  assert.equal((await add({ app: 'ha', address: house.url, key: TOKEN })).body.id, 'ha')
  assert.deepEqual((await call('GET', 'actions')).body.map(({ id, isConnected, problem }: { id: string, isConnected: boolean, problem: string | null }) => [id, isConnected, problem]),
    [['washing-machine', true, null], ['washing-machine-2', true, null], ['127-0-0-1', true, null], ['ha', true, null]])
  assert.deepEqual(await actions.call('washing-machine', 'get_washing', {}), { left: 40 })
  const [ha] = (await call('GET', 'catalog?search=home+assistant')).body
  assert.deepEqual([ha.id, ha.connection], ['ha', 'ha'])

  assert.equal((await call('POST', 'connections/washing-machine', { fields: { key: 'wrong-key' } })).code, 400)
  assert.match((await call('POST', 'connections/washing-machine', { fields: { url: open.url } })).body.problem, /fill this in again: Key/)
  assert.equal((await call('POST', 'connections/washing-machine', { fields: { key: MCP_KEY } })).body.title, 'Washing machine')
  await call('DELETE', 'connections/washing-machine')
  assert.ok(!existsSync(`${folder}/screens.json.washing-machine.secret`))
  await assert.rejects(actions.call('washing-machine', 'get_washing', {}), /not connected/)
  const all = heard.join()
  for (const secret of [MCP_KEY, TOKEN, 'wrong-key', 'hidden', washing.origin, plain.url]) assert.ok(!all.includes(secret), secret)
})

test('calendars are added and taken away by name, and an address never comes back', async (t) => {
  const { url, stop } = await pretendCalendars()
  t.after(stop)
  const { folder, heard, actions, call, saved } = start()
  const connect = (calendars: unknown) => call('POST', 'connections', { app: 'calendar', fields: { calendars } })
  for (const [wrong, problem] of [
    [{}, /Fill this in too: Calendars/], [{ Noor: 'hidden.example' }, /"Noor" needs an address/], [{ Noor: 'https://me:hidden@127.0.0.1/' }, /without a password/], [{ ' ': `${url}/hidden-sam` }, /The name of a calendar/],
    [{ Noor: `${url}/hidden-nope` }, /"Noor": There is no calendar at this address/], [{ Noor: `${url}/hidden-away` }, /do not follow/], [{ Noor: `${url}/hidden-round` }, /do not follow/],
    [{ Noor: `${url}/hidden-large` }, /too much/], [{ Noor: 'http://127.0.0.1:1/hidden' }, /no connection/], [{ Noor: 'webcal://127.0.0.1:1/hidden' }, /no connection/],
  ] as const) assert.match((await connect(wrong)).body.problem ?? 'none', problem, JSON.stringify(wrong))
  assert.match((await call('POST', 'connections', { app: 'calendar', address: `${url}/hidden-sam` })).body.problem, /Fill this in too: Calendars/)

  const { body } = await connect({ Noor: `${url}/hidden-noor?export` })
  assert.deepEqual([body.id, body.title, body.fields], ['calendar', 'Calendar', { calendars: ['Noor'] }])
  const secret = `${folder}/screens.json.calendar.secret`
  assert.equal(statSync(secret).mode & 0o777, 0o600)
  assert.deepEqual((await connect({ Sam: `${url}/hidden-sam` })).body.fields, { calendars: ['Noor', 'Sam'] })
  assert.deepEqual(saved().connections, { calendar: { kind: 'calendar', access: 'screens.json.calendar.secret' } })
  assert.deepEqual(Object(await actions.call('calendar', 'list_events', { start: '2026-12-26' })).events.map(({ who }: { who: string }) => who), ['Noor', 'Sam'])
  assert.deepEqual((await connect({ Noor: null })).body.fields, { calendars: ['Sam'] })
  await call('DELETE', 'connections/calendar')
  assert.equal(existsSync(secret), false)
  assert.ok(!heard.join().includes('hidden'))
})

test('Home is one of the examples, says what it may do, and to add it lets it do that unless someone switched changes off', async () => {
  for (const [before, after] of [[undefined, true], [false, false], [true, true]] as const) {
    const { call, saved, folder } = start({ mayChange: before })
    const [home] = (await call('GET', 'examples')).body
    assert.deepEqual([home.id, /lamps, heating and music/.test(home.about), typeof home.ask], ['home', true, 'string'])
    const { id } = (await call('POST', 'dashboards', { example: 'month' })).body
    assert.deepEqual([id, saved().mayChange], ['month', before])
    assert.equal((await call('POST', 'dashboards', { example: 'home' })).body.id, 'home')
    assert.equal(saved().mayChange, after)
    assert.deepEqual([existsSync(`${folder}/dashboards/home/things.js`), existsSync(`${folder}/dashboards/home/test`)], [true, false])
    assert.match((await call('POST', 'dashboards/home/needs', { lights: null })).body.problem, /by itself/)
  }
})

test('what a dashboard can do without is connected from what the home has, and let go of', async (t) => {
  const house = await pretendHome()
  t.after(house.stop)
  house.set('scene.film', 'unknown', { friendly_name: 'Film' })
  const { call } = start()
  const [home] = (await call('GET', 'examples')).body
  assert.deepEqual(home.optional.toSorted(), Object.keys(home.uses).toSorted())
  await call('POST', 'dashboards', { example: 'home' })
  await call('POST', 'connections/house', { kind: 'home-assistant', fields: { url: house.url, token: TOKEN } })
  assert.deepEqual((await call('GET', 'dashboards/home/offers')).body['mood.tv'], [{ id: 'scene.film', from: 'house', label: 'Film' }])
  const tv = (needs: { name: string }[]) => Object(needs.find(({ name }) => name === 'mood.tv'))
  const now = async () => tv((await call('GET', 'dashboards')).body[0].needs)
  assert.deepEqual([typeof (await now()).ask, (await now()).now, (await now()).problem], ['string', null, null])
  await call('POST', 'dashboards/home/need', { need: 'mood.tv', from: 'house', thing: 'scene.film' })
  assert.partialDeepStrictEqual((await now()).now, { from: 'house', id: 'scene.film' })
  assert.match((await call('POST', 'dashboards/home/need', { need: 'mood.tv', from: 'house', thing: 'lock.front' })).body.problem, /does not offer/)
  await call('POST', 'dashboards/home/needs', { 'mood.tv': null })
  assert.equal((await now()).now, null)
})
