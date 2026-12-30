import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readPackage } from '../../../server/src/dashboards/dashboard.ts'
import { connect, viewOf } from '../../../server/src/things/allowed.ts'
import { nameOfMany } from '../../../server/src/things/kinds.ts'
import type { Event, Forecast, Kind, Meal, Message, Status, Thing } from '/kit/aplat.d.ts'
import { lightsOf } from '../lights.ts'
import { MOODS, ageOf, batteryOf, changeOf, conditionOf, homeOf, inPlaces, isUnchanged, levelAt, levelOfAll, levelsFor, messageOf, readingsOf, reasonOf, valueOf, withClock, withWishes } from '../things.ts'
import type { Readings, Things, Wishes } from '../things.ts'

const { needs } = readPackage(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const now = new Date('2026-12-24T14:52')
const local = (text: string) => new Date(text).toISOString()
const CAN: Partial<Record<Kind, string[]>> = { light: ['dim'], list: ['tick'], scene: ['start'] }
/** Only with what a test is about. */
const thing = <K extends Kind>(kind: K, fields: Partial<Omit<Thing<K>, 'kind'>>) => ({ kind, label: null, can: CAN[kind] ?? [], isThere: true, oldSince: null, ...fields }) as unknown as Thing<K>
const light = (level: number, more: Partial<Thing<'light'>> = {}) => thing('light', { level, isOn: level > 0, ...more })
const calendar = (...events: readonly (readonly [title: string, start: string, end?: string])[]) => thing('calendar', { events: events.map(([title, start, end = start]): Event => ({ title, start, end, place: '' })) })
const hour = (at: string, precipitation: number | null, condition: Forecast['condition'] = 'cloudy') => ({ datetime: local(at), condition, precipitation, temperature: 4, templow: null }) as Forecast
const weather = (more: Partial<Thing<'weather'>> = {}) => thing('weather', { state: 'cloudy', temperature: 3.6, unit: '°C', daily: [], hourly: [], ...more })
const scene = (startedAt: string | null = null) => thing('scene', { startedAt: startedAt && local(startedAt) })
/** What it has, whatever kind it is. */
const anyOf = (thing: Thing): any => thing
const dinner = (day: string, title: string, more: Partial<Meal> = {}): Meal => ({ day, moment: 'dinner', title, people: 2, recipe: null, picture: null, ...more })

test('nothing connected gives nothing but a greeting', () => {
  const { focus, part, isDark, rooms, lamps, ground, groups, lightNamed, moods, zones, speakers, events, sunTimes, places, ...rest } = homeOf({}, now)
  assert.deepEqual([rooms, lamps, ground, moods, zones, speakers, events, sunTimes, places], [[], [], [], [], [], [], [], { rise: null, set: null }, null])
  assert.deepEqual(rest, { mood: null, outside: null, calendar: null, days: null, meals: null, groceries: null, energy: null, air: null, weather: null })
  assert.equal(focus.what, 'Good afternoon')
})

test('something of another kind under a name with one place is left out', () => {
  const home = homeOf({ weather: calendar(), meals: light(1), groceries: weather() }, now)
  assert.deepEqual([home.outside, home.meals, home.groceries], [null, null, null])
})

test('every need is optional, and the page asks for no more than it uses', () => {
  assert.ok(Object.values(needs).every(({ optional }) => optional))
  assert.ok(!Object.keys(needs).some((name) => /kitchen|living|bedroom/.test(name)), 'no room of one home')
  assert.ok(Object.keys(needs).every((name) => /^[a-z0-9][a-z0-9.-]{0,39}$/.test(name)))
  for (const name of Object.keys(MOODS)) assert.partialDeepStrictEqual(needs[`mood.${name.toLowerCase()}`], { kind: 'scene', can: ['start'], optional: true })
})

test('rooms come from the names, and lose their own name in the labels', () => {
  const { rooms } = homeOf({
    'living.ceiling': light(40, { label: 'Living room ceiling' }), 'living.sofa': light(0, { label: 'living.sofa' }), 'living.tv': thing('media', { state: 'off', title: null, volume: null }),
    'living.heating': thing('climate', { state: 'heat', target: 21, current: 20.5 }), 'hallway.ceiling': light(0, { label: 'Hallway' }),
  }, now)
  assert.deepEqual(rooms.map(({ name, status, rows }) => [name, status, rows.map(({ label }) => label)]), [['Living', '1 lamp on, 20.5°', ['Ceiling', 'Sofa']], ['Hallway', 'Lights off', ['Hallway']]])
  assert.equal(rooms[0].devices[0].text, '21.0°, now 20.5°')
})

test('a lamp that is gone is shown and cannot be changed, one of an app that is away can be tried', () => {
  const { rooms, lamps, moods } = homeOf({ 'kitchen.ceiling': light(50, { oldSince: local('2026-12-24T14:20') }), 'kitchen.counter': light(0, { isThere: false }) }, now)
  assert.equal(rooms[0].rows.length, 2)
  assert.deepEqual([lamps.map(({ name }) => name), moods.map(({ name }) => name)], [['kitchen.ceiling'], ['Off']])
})

test('only moods with a scene, and Off when no lamp is on', () => {
  const things = { 'dining.table': light(41), 'mood.dining': scene(), 'mood.tv': light(1) }
  assert.deepEqual(homeOf(things, now).moods.map(({ name }) => name), ['Dining', 'Off'])
  assert.equal(homeOf(things, now).mood, null)
  assert.equal(homeOf({ ...things, 'dining.table': light(0) }, now).mood, 'Off')
  assert.deepEqual(homeOf({ 'mood.dining': scene() }, now).moods, [])
})

test('Off is for the ground floor, and for all lamps of a home without floors', () => {
  const floor = (level: number | null) => ({ floor: { name: '', level } })
  const things = { 'dining.table': light(41, floor(0)), 'living.sofa': light(9), 'kitchen.counter': light(9, floor(-1)), 'bedroom.bedside': light(30, floor(1)) }
  const offOf = (given: Things) => homeOf(given, now).moods.find(({ name }) => name === 'Off')!.levels
  assert.deepEqual(offOf(things), { 'dining.table': 0 })
  assert.deepEqual(homeOf(things, now).lamps.length, 4)
  assert.deepEqual(offOf({ 'dining.table': light(1), 'bedroom.bedside': light(1) }), { 'dining.table': 0, 'bedroom.bedside': 0 })
  assert.deepEqual(homeOf({ 'dining.table': light(1, floor(null)) }, now).moods, [])
  assert.equal(homeOf({ ...things, 'dining.table': light(0, floor(0)) }, now).mood, 'Off')
})

test('a group that does not answer gives its place to its lamps', () => {
  const group = (more: Partial<Thing<'light'>> = {}) => light(40, { members: ['living.sofa', 'living.shelf'], ...more })
  const rows = (more: Partial<Thing<'light'>>) => homeOf({ 'living.sofa': light(40), 'living.shelf': light(0), 'living.bar': light(0), 'living.all': group(more) }, now).rooms[0].rows.map(({ name }) => name)
  assert.deepEqual([rows({}), rows({ isThere: false }), rows({ can: [] })], [['living.all', 'living.bar'], ['living.sofa', 'living.shelf', 'living.bar'], ['living.sofa', 'living.shelf', 'living.bar']])
  assert.equal(homeOf({ 'living.sofa': light(40), 'living.shelf': light(0), 'living.bar': light(0), 'living.all': group() }, now).rooms[0].status, '1 lamp on')
})

test('the ends of a slider are wide, and the middle is where it looks', () => {
  const line = { left: 100, width: 1000 }
  assert.deepEqual([0, 100, 140, 600, 1060, 1100, 1300].map((x) => levelAt(x, line)), [0, 0, 0, 50, 100, 100, 100])
})

test('one level for a room: what cannot be dimmed stays between 0 and 100', () => {
  const lamps = [{ name: 'a', level: 40, isDimmable: true }, { name: 'b', level: 0, isDimmable: true }, { name: 'tree', level: 100, isDimmable: false }]
  assert.deepEqual([levelsFor(lamps, 30), levelsFor(lamps, 100), levelsFor(lamps, 0)], [{ a: 30, b: 30 }, { a: 100, b: 100, tree: 100 }, { a: 0, b: 0, tree: 0 }])
  assert.deepEqual([levelOfAll(lamps), levelOfAll(lamps.slice(2, 3)), levelOfAll(lamps.slice(1, 2)), levelOfAll([])], [40, 100, 0, 0])
})

test('the newest message is shown, with how many more there are', () => {
  const message = (id: string, at: string, more: Partial<Message> = {}) => ({ id, title: id, text: '', at: local(at), hasMore: false, ...more })
  const washing = message('washing', '2026-12-24T14:20')
  assert.equal(messageOf([], now), null)
  assert.deepEqual(messageOf([washing], now), { id: 'washing', title: 'washing', text: '', canOpen: false, when: '14:20' })
  assert.equal(messageOf([washing, message('door', '2026-12-24T13:00'), message('post', '2026-12-23T18:00')], now)?.when, '14:20, 2 more')
  assert.equal(messageOf([message('post', '2026-12-23T18:00')], now)?.when, 'yesterday')
})

test('a message opens when it has more, or a text that the page does not show', () => {
  const canOpen = (more: Partial<Message>) => messageOf([{ id: '1', title: 'Door', text: '', at: local('2026-12-24T14:20'), hasMore: false, ...more }], now)?.canOpen
  assert.deepEqual([canOpen({}), canOpen({ hasMore: true }), canOpen({ text: 'Front door' })], [false, true, true])
})

test('what the screen runs on, in a sign and in words, and nothing while that is unknown', () => {
  const said = (power: string, percent: number) => { const { words, isLow, isCharging } = batteryOf({ power, percent })!; return [words, isLow, isCharging] }
  assert.deepEqual([said('charging', 15), said('battery', 20), said('battery', 15), said('usb', 60), said('full', 100)], [['Charging', false, true], ['On battery', false, false], ['On battery', true, false], ['Not charging', false, false], ['Full', false, false]])
  assert.deepEqual([batteryOf(null), batteryOf({ power: 'none', percent: null }), batteryOf({ power: 'sun', percent: 5 })], [null, null, null])
})

test('the corner has only what is worth knowing, and the details have all', () => {
  const app = (name: string, awaySince: string | null = null) => ({ name, isAway: awaySince !== null, awaySince: awaySince && local(awaySince), things: [`${name}.lamp`] })
  const status = (bars: number, ...apps: Status['apps'][number][]): Status => ({ since: local('2026-12-24T09:05'), wifi: { bars, name: null }, apps })
  const worth = (status: Status | null, power: Parameters<typeof batteryOf>[0]) => { const { battery, connection } = conditionOf(status, power, now); return [battery?.isWorth ?? null, connection?.isWorth ?? null] }
  assert.deepEqual([worth(null, null), worth(status(3, app('Norish')), { power: 'battery', percent: 80 }), worth(status(1), { power: 'charging', percent: 50 }), worth(status(3), { power: 'battery', percent: 15 })], [[null, null], [false, false], [false, true], [true, false]])
  const { connection, awayName } = conditionOf(status(1, app('Home Assistant', '2026-12-24T14:20'), app('Norish')), null, now)
  assert.deepEqual([connection?.state, awayName, connection?.apps], ['off', 'Home Assistant', [{ name: 'Home Assistant', isAway: true, since: '14:20' }, { name: 'Norish', isAway: false, since: null }]])
  assert.deepEqual([1, 2, 4].map((bars) => conditionOf(status(bars), null, now).connection?.state), ['weak', 'good', 'good'])
})

test('why something did not work names the app', () => {
  const status = { since: null, wifi: null, apps: [{ name: 'Home Assistant', isAway: false, awaySince: null, things: ['a.b'] }] }
  assert.deepEqual(['"a.b" is offline.', 'There is no answer.', 'Changing things is switched off in the settings.', 'Home Assistant did not do it: x'].map((text) => reasonOf(text, 'a.b', status)),
    ['No answer from Home Assistant', 'No answer from Home Assistant', 'Changes are switched off in Aplat', 'Home Assistant refused it'])
  assert.equal(reasonOf('"a.b" is offline.', 'a.b', null), 'No answer from the app')
})

test('a wish is shown as if it is done', () => {
  const things = { 'a.b': light(0), groceries: thing('list', { items: [{ id: '1', text: 'Milk', group: null, done: false }] }) }
  const shown = withWishes(things, { 'a.b': { value: 30 }, 'groceries 1': { value: true } })
  assert.deepEqual([anyOf(shown['a.b']).level, anyOf(shown['a.b']).isOn, anyOf(shown.groceries).items[0].done], [30, true, true])
  assert.equal(things['a.b'].level, 0)
})

test('since when something is old', () => {
  assert.deepEqual(['2026-12-24T14:20', '2026-12-23T23:00', '2026-12-20T10:00'].map((at) => ageOf(local(at), now)), ['Updated 14:20', 'Updated yesterday', 'Updated 20 December'])
  assert.deepEqual([ageOf(null, now), ageOf('1970-01-01T00:00:00.000Z', now)], [null, 'Not updated'])
})

test('the weather says what changes first', () => {
  const outlook = (...hourly: Forecast[]) => homeOf({ weather: weather({ hourly }) }, now).outside?.outlook
  assert.equal(outlook(hour('2026-12-24T14:00', 0), hour('2026-12-24T17:00', 1, 'rainy')), 'Rain from 17:00')
  assert.equal(outlook(hour('2026-12-24T14:00', 0), hour('2026-12-24T17:00', null, 'snowy')), 'Snow from 17:00')
  assert.equal(outlook(hour('2026-12-24T14:00', 1, 'rainy'), hour('2026-12-24T22:00', 0)), 'Dry again at 22:00')
  assert.equal(outlook(hour('2026-12-24T10:00', 3, 'rainy')), 'Cloudy')
  assert.equal(homeOf({ weather: weather({ temperature: null, state: null, isThere: false }) }, now).outside, null)
})

test('it is dark when the sun comes up before it goes down, and never by guessing', () => {
  const sun = (rise: string, set: string) => homeOf({ 'sun.rise': thing('sensor', { state: local(rise), unit: null }), 'sun.set': thing('sensor', { state: local(set), unit: null }) }, now).isDark
  assert.equal(sun('2026-12-25T08:45', '2026-12-24T16:38'), false)
  assert.equal(sun('2026-12-25T08:45', '2026-12-25T16:38'), true)
  assert.equal(sun('2026-12-23T08:45', '2026-12-23T16:38'), false)
  assert.equal(homeOf({}, now).isDark, false)
})

test('all calendars together, each event once, whole days without a time', () => {
  const things = {
    'calendar.1': calendar(['Dinner', local('2026-12-24T18:30')], ['Christmas', '2026-12-25', '2026-12-26'], ['Breakfast', local('2026-12-24T08:00')]),
    'calendar.2': calendar(['Bread', local('2026-12-24T16:00')], ['Dinner', local('2026-12-24T18:30')], ['Trip', local('2026-12-25T20:00'), local('2026-12-26T09:00')]),
  }
  const { days, focus } = homeOf(things, now)
  assert.deepEqual(days?.map(({ name, events }) => [name, ...events.map((event) => event.join(' '))]), [
    ['Today', '16:00 Bread', '18:30 Dinner'], ['Friday', 'All day Christmas', '20:00 Trip'], ['Saturday', 'All day Trip'], ['Sunday']])
  assert.deepEqual([focus.when, focus.what], ['16:00', 'Bread'])
})

test('what gets the large place through the day', () => {
  const things = { 'calendar.1': calendar(['Call', local('2026-12-24T21:00')], ['Haircut', local('2026-12-25T09:30')]), meals: thing('meals', { meals: [dinner('2026-12-24', 'Soup')] }) }
  const what = (time: string) => { const { focus } = homeOf(things, new Date(time)); return [focus.when, focus.what] }
  assert.deepEqual(what('2026-12-24T17:30'), ['Tonight', 'Soup'])
  assert.deepEqual(what('2026-12-24T20:30'), ['21:00', 'Call'])
  assert.deepEqual(what('2026-12-24T21:05'), ['Now', 'Call'])
  assert.deepEqual(what('2026-12-24T22:00'), ['', 'Good evening'])
  assert.deepEqual(what('2026-12-25T01:00'), ['', 'Good night'])
})

test('dinner of tonight', () => {
  const { meals } = homeOf({ meals: thing('meals', { meals: [dinner('2026-12-24', 'Porridge', { moment: 'breakfast' }), dinner('2026-12-24', 'Soup'), dinner('2026-12-26', 'Curry', { moment: null })] }) }, now)
  assert.equal(meals?.tonight?.title, 'Soup')
})

test('energy in the units of the page, and nothing for what is not a number', () => {
  const sensor = (state: number | null, unit: string, oldSince: string | null = null) => thing('sensor', { state, unit, oldSince })
  const { energy } = homeOf({ 'energy.sun.now': sensor(1.234, 'kW', '2026-12-24T10:00:00.000Z'), 'energy.use.now': sensor(null, 'W') }, now)
  assert.deepEqual([energy?.sun, energy?.use, energy?.oldSince], [1230, null, '2026-12-24T10:00:00.000Z'])
})

test('what is in use follows from the meter and the sun, and from its own sensor without a meter', () => {
  const watt = (state: number | null, oldSince: string | null = null) => thing('sensor', { state, unit: 'W', oldSince })
  const use = (more: Things) => homeOf({ 'energy.sun.now': watt(800), 'energy.use.now': watt(50), ...more }, now).energy?.use
  assert.deepEqual([use({}), use({ 'energy.grid.in': watt(300) }), use({ 'energy.grid.in': watt(0), 'energy.grid.out': watt(500) }), use({ 'energy.grid.in': watt(0), 'energy.grid.out': watt(900) })], [50, 1100, 300, 0])
  assert.equal(use({ 'energy.grid.in': watt(300), 'energy.grid.out': watt(null) }), null)
  assert.equal(homeOf({ 'energy.grid.in': watt(300, '2026-12-24T10:00:00.000Z') }, now).energy?.oldSince, '2026-12-24T10:00:00.000Z')
})

test('what this page may not change has no control', () => {
  const { rooms, lamps, moods, groceries } = homeOf({ 'dining.table': light(41, { can: [] }), groceries: thing('list', { items: [], can: [] }) }, now)
  assert.deepEqual([rooms[0].rows[0].canChange, lamps, moods, groceries?.canChange], [false, [], [], false])
})

test('Bed is on while a lamp upstairs is, and every scene that the home has can start at any time', () => {
  const at = (clock: string, more: Things = {}) => homeOf({ 'dining.table': light(0, { floor: { name: '', level: 0 } }), 'bedroom.bedside': light(40, { floor: { name: '', level: 1 } }), 'mood.cooking': scene(), 'mood.bed': scene('2026-12-24T22:00'), ...more }, new Date(`2026-12-24T${clock}`))
  assert.deepEqual(['12:00', '23:00'].map((clock) => at(clock).moods.map(({ name }) => name)), [['Cooking', 'Bed', 'Off'], ['Cooking', 'Bed', 'Off']])
  assert.equal(at('22:10').mood, 'Bed')
  assert.equal(at('22:10', { 'bedroom.bedside': light(0) }).mood, 'Off')
  assert.equal(at('22:10', { 'mood.dining': scene('2026-12-24T22:05') }).mood, 'Off')
})

test('the last scene that started is on while a lamp is', () => {
  const things = { 'living.sofa': light(77), 'mood.cooking': scene('2026-12-24T14:00'), 'mood.dining': scene('2026-12-24T14:30'), 'mood.tv': scene(null) }
  const { moods, mood, rooms } = homeOf(things, now)
  assert.deepEqual(moods.map(({ name, scene }) => [name, scene?.key]), [['Cooking', 'mood.cooking'], ['Dining', 'mood.dining'], ['TV', 'mood.tv'], ['Off', undefined]])
  assert.deepEqual([mood, rooms.length], ['Dining', 1])
  assert.equal(homeOf(withWishes(things, { 'mood.tv': { value: local('2026-12-24T14:52') } }), now).mood, 'TV')
  assert.equal(homeOf({ ...things, 'living.sofa': light(0) }, now).mood, 'Off')
  assert.equal(homeOf(things, new Date('2026-12-24T20:40')).mood, null)
  assert.equal(homeOf({ ...things, 'mood.dining': thing('scene', { startedAt: null, isThere: false }) }, now).moods.find(({ name }) => name === 'Dining'), undefined)
})

test('heating, air and what plays, with only the buttons that this page may use', () => {
  const zone = (more: Partial<Thing<'climate'>> = {}) => thing('climate', { state: 'heat', target: 20.5, current: 20.9, mode: 'auto', modes: ['auto', 'eco'], can: ['set', 'mode'], ...more })
  const { zones, air, speakers } = homeOf({
    'living.heating': zone(), 'bedroom.heating': zone({ state: 'off', can: [], modes: undefined, mode: undefined }), air: thing('fan', { isOn: true, mode: null, modes: ['low', 'high'], can: ['mode'] }),
    'living.tv': { ...thing('media', { state: 'on', title: null, volume: null, can: ['on', 'off', 'volume_up'] }), label: 'TV' }, 'living.music': thing('media', { state: 'paused', title: 'Clair', volume: 30, can: ['play', 'pause'] }),
  }, now)
  assert.deepEqual(zones.map(({ label, target, modes, canSet }) => [label, target, modes, canSet]), [['Living', 20.5, ['auto', 'eco'], true], ['Bedroom', null, [], false]])
  assert.deepEqual([air?.mode, air?.modes], [null, ['low', 'high']])
  assert.deepEqual(speakers.map(({ label, isOn, text, can }) => [label, isOn, text, Object.keys(can).filter((what) => can[what])]), [['Living', true, 'Paused', ['play', 'pause']], ['TV', true, 'On', ['on', 'off', 'volume_up']]])
})

test('a wish for heating, air or music is shown in the field that it changes', () => {
  const things = { 'living.heating': thing('climate', { state: 'heat', target: 20 }), air: thing('fan', { mode: 'low' }), 'living.music': thing('media', { state: 'paused', volume: 30 }) }
  const wishes = Object.fromEntries(([['living.heating', 'set', 21], ['air', 'mode', 'high'], ['living.music', 'play', true], ['living.music', 'volume', 50]] as const).map(([name, what, value]) => { const [field, to] = changeOf(what, value)!; return [`${name} ${field}`, { value: to }] }))
  const shown = withWishes(things, wishes)
  assert.deepEqual([anyOf(shown['living.heating']).target, anyOf(shown.air).mode, anyOf(shown['living.music']).state, anyOf(shown['living.music']).volume], [21, 'high', 'playing', 50])
  assert.deepEqual([changeOf('next', true), changeOf('play', true, 'on'), changeOf('off', true, 'on')], [null, null, ['state', 'off']])
})

test('what goes over the grid, in more than 0 and out less', () => {
  const watt = (state: number | null) => thing('sensor', { state, unit: 'W' })
  const grid = (things: Things) => homeOf(things, now).energy?.grid
  assert.equal(grid({ 'energy.grid.in': watt(300), 'energy.grid.out': watt(0) }), 300)
  assert.equal(grid({ 'energy.grid.in': watt(0), 'energy.grid.out': watt(500), 'energy.sun.now': watt(800) }), -500)
  assert.equal(grid({ 'energy.use.now': watt(200), 'energy.sun.now': watt(800) }), -600)
  assert.equal(grid({ 'energy.use.now': watt(200), 'energy.sun.now': watt(null) }), null)
  assert.equal(grid({ 'energy.use.now': watt(200) }), 200)
})

test('a group is as light as its lamps, also while one of them is only asked', () => {
  const things = { 'living.all': light(0, { members: ['living.sofa', 'living.shelf'] }), 'living.sofa': light(15), 'living.shelf': light(10), 'living.tree': light(0, { isDimmable: false }) }
  const levelIn = (wishes: Wishes) => homeOf(withWishes(things, wishes), now).lightNamed('living.all').level
  assert.equal(levelIn({}), 13)
  assert.equal(levelIn({ 'living.all': { value: 60 } }), 60)
  assert.equal(levelIn({ 'living.all': { value: 60 }, 'living.shelf': { value: 20 } }), 40)
  assert.equal(levelIn({ 'living.all': { value: 0 } }), 0)
  assert.equal(homeOf({ ...things, 'living.all': light(30, { members: ['living.sofa', 'living.shelf'], others: 2 }) }, now).lightNamed('living.all').level, 30)
})

test('dimming a room or a group leaves the lamps that are off alone, unless all are', () => {
  const at = (sofa: number, shelf: number, tree: number) => lightsOf(homeOf({ 'living.all': light(0, { members: ['living.sofa', 'living.shelf'] }), 'living.sofa': light(sofa), 'living.shelf': light(shelf), 'living.tree': light(tree, { isDimmable: false }), 'hall.left': light(100, { isDimmable: false }), 'hall.right': light(0, { isDimmable: false }) }, now)).levelsAt
  assert.deepEqual([at(40, 0, 0)('living', 60), at(40, 0, 100)('living', 100), at(0, 0, 100)('living', 60)], [{ 'living.sofa': 60 }, { 'living.sofa': 100, 'living.tree': 100 }, {}])
  assert.deepEqual([at(40, 0, 0)('living.all', 60), at(40, 20, 0)('living.all', 60), at(0, 0, 0)('living.all', 60)], [{ 'living.sofa': 60 }, { 'living.all': 60 }, { 'living.all': 60 }])
  assert.deepEqual([at(40, 0, 0)('living', 0), at(0, 0, 0)('living', 60)], [{ 'living.sofa': 0, 'living.shelf': 0, 'living.tree': 0 }, { 'living.sofa': 60, 'living.shelf': 60 }])
  assert.deepEqual(at(0, 0, 0)('hall', 100), { 'hall.left': 100, 'hall.right': 100 }, 'lamps that only switch have no level to dim')
})

const noon = Date.parse('2026-12-28T12:00:00Z')
const meter = (state: number | null) => thing('sensor', { state, unit: 'W' })
const nothing = { minute: null, things: {}, status: null, battery: null }
const averageAt = (said: readonly (readonly [at: number, watt: number | null])[], seconds: number) => {
  const readings = said.reduce<Readings>((all, [at, watt]) => readingsOf(all, { 'energy.use.now': meter(watt) }, noon + at * 1000), {})
  return anyOf(withClock(nothing, { ...nothing, things: { 'energy.use.now': meter(said.at(-1)![1]) } }, readings, noon + seconds * 1000, false).things['energy.use.now']).state
}

test('a meter is its average of the last minute, each reading for as long as it lasted', () => {
  assert.equal(averageAt([[0, 200], [50, 2000]], 60), 500)
  assert.equal(averageAt([[0, 200], [50, 2000], [55, 200]], 60), 350)
  assert.equal(averageAt([[0, 9000], [30, 100], [90, 400]], 120), 250)
  assert.equal(averageAt([[0, 300]], 600), 300)
  assert.equal(averageAt([[0, 300]], 0), 300)
  assert.equal(averageAt([[0, 300], [20, null], [40, 600]], 60), 450)
  assert.equal(averageAt([[0, 300], [20, null]], 60), null)
})

test('what is in use follows from the averages, in steps of 10 W', () => {
  const grid = [[0, 204], [30, 233]].reduce<Readings>((all, [at, watt]) => readingsOf(all, { 'energy.grid.in': meter(watt) }, noon + at * 1000), {})
  const { things } = withClock(nothing, { ...nothing, things: { 'energy.grid.in': meter(233) } }, grid, noon + 60_000, false)
  assert.equal(homeOf(things, new Date(noon)).energy?.use, 220)
})

test('a meter that says a number again does not wait for the minute', () => {
  const at = (watt: number | null) => ({ ...nothing, things: { 'energy.use.now': meter(watt) } })
  const readings = { 'energy.use.now': [{ at: noon, value: null }, { at: noon + 5000, value: 400 }] }
  const silent = withClock(nothing, at(null), { 'energy.use.now': [{ at: noon, value: null }] }, noon, false)
  assert.equal(anyOf(withClock(silent, at(400), readings, noon + 6000, false).things['energy.use.now']).state, 400)
})

test('what is new waits for the minute, unless someone is at the screen or it was not there before', () => {
  const at = (degrees: number, watt: number): { status: null, battery: null, things: Things } => ({ status: null, battery: null, things: { weather: weather({ temperature: degrees }), 'energy.use.now': meter(watt) } })
  const readings = { 'energy.use.now': [{ at: noon, value: 200 }, { at: noon + 30_000, value: 400 }] }
  const seen = ({ things }: { things: Things }) => [anyOf(things.weather).temperature, anyOf(things['energy.use.now']).state]
  const first = withClock(nothing, at(4, 200), { 'energy.use.now': [{ at: noon, value: 200 }] }, noon, false)
  assert.equal(withClock(first, at(5, 400), readings, noon + 59_000, false), first)
  assert.deepEqual(seen(withClock(first, at(5, 400), readings, noon + 60_000, false)), [5, 300])
  assert.deepEqual(seen(withClock(first, at(5, 400), readings, noon + 40_000, true)), [5, 200])
  const more = { ...at(5, 400), things: { ...at(5, 400).things, lamp: light(40) } }
  assert.equal(withClock(first, more, readings, noon + 40_000, false).things.lamp, more.things.lamp)
})

const FLOOR = { cellar: -1, ground: 0, up: 1 }
/** One of many, as the server names it. */
type Where = [area?: string | null, floor?: keyof typeof FLOOR | null]
const one = (need: string, id: string, made: Thing, ...[area = null, floor = null]: Where) => ({ [nameOfMany(need, { from: 'house', id })]: { ...made, area, floor: floor && { name: floor, level: FLOOR[floor] } } })
const lamp = (id: string, label: string, ...where: Where) => one('lights', `light.${id}`, light(0, { label }), ...where)
const zone = (label: string, more: Partial<Thing<'climate'>> = {}) => thing('climate', { state: 'heat', target: 20, current: 19, modes: [], label, ...more })
const HOUSE = {
  ...lamp('a', 'Study', 'Study', 'up'), ...lamp('b', 'Living room sofa', 'Living room', 'ground'), ...lamp('c', 'Wine', 'Wine', 'cellar'), ...lamp('d', 'Garland'), ...lamp('e', 'Bath', 'Bath', 'ground'), ...lamp('f', 'Shed', 'Shed'),
  ...one('heating', 'climate.a', zone('Radiator'), 'Study', 'up'), ...one('heating', 'climate.b', zone('Floor heating'), 'Bath', 'ground'), ...one('heating', 'climate.c', zone('Boiler')),
}
const names = (all: readonly { name: string }[]) => all.map(({ name }) => name)

test('rooms are the areas: ground floor, up, cellar, no floor, and what has no area last', () => {
  const { rooms, ground, zones, places } = homeOf(HOUSE, now)
  assert.deepEqual(names(rooms), ['Bath', 'Living room', 'Study', 'Wine', 'Shed', 'Other'])
  assert.deepEqual([rooms[1].rows[0].label, ground.length, zones.map(({ label }) => label)], ['Sofa', 2, ['Bath', 'Study', 'Boiler']])
  assert.deepEqual(names(places ?? []), names(rooms))
})

test('someone puts the rooms in order and leaves some out, also of Off and Leaving, and a new one comes last', () => {
  const { rooms, lamps, zones, places } = homeOf(HOUSE, now, { places: { order: ['Study', 'Gone', 'Wine', 'Bath'], out: ['Bath', 'Other'] } })
  assert.deepEqual(names(rooms), ['Study', 'Wine', 'Living room', 'Shed'])
  assert.deepEqual([lamps.length, zones.map(({ label }) => label)], [4, ['Study', 'Boiler']])
  assert.deepEqual(places?.filter(({ isOut }) => isOut).map(({ name }) => name), ['Bath', 'Other'])
  const out = names(places)
  assert.deepEqual([homeOf(HOUSE, now, { places: { out } }).rooms.length, homeOf(HOUSE, now, { places: { out } }).places?.some(({ isOut }) => isOut)], [6, false], 'never all of them')
})

test('a home without areas is one room, and a page with its own names has nothing to put in order', () => {
  assert.deepEqual(names(homeOf({ ...lamp('a', 'Desk'), ...lamp('b', 'Table'), ...one('heating', 'climate.a', zone('Heating')) }, now).rooms), ['Home'])
  assert.equal(homeOf({ 'kitchen.counter': light(0, { area: 'Cucina' }) }, now).rooms[0].name, 'Kitchen')
  assert.equal(homeOf({ 'kitchen.counter': light(0) }, now).places, null)
})

test('a speaker shows only what it can do, one that is gone is left out, and a fan on the ceiling is no ventilation', () => {
  const player = (more: Partial<Thing<'media'>>) => thing('media', { state: 'playing', title: null, volume: 20, can: ['on', 'off', 'play', 'pause', 'volume'], ...more })
  const { speakers, air } = homeOf({
    ...one('music', 'media_player.box', player({ label: 'Box', does: ['play', 'pause'] })), ...one('music', 'media_player.tv', player({ label: 'Screen', isTv: true })), ...one('music', 'media_player.gone', player({ isThere: false })),
    ...one('fans', 'fan.ceiling', thing('fan', { isOn: true, mode: null, modes: [] })), ...one('fans', 'fan.air', thing('fan', { isOn: true, mode: 'auto', modes: ['auto', 'low'] })),
  }, now)
  assert.deepEqual(speakers.map(({ label, isTv, can }) => [label, isTv, can.on, can.pause]), [['Box', false, false, true], ['Screen', true, true, true]])
  assert.equal(air?.name, 'fans/house/fan.air')
  const turning = (label: string) => homeOf(one('fans', 'fan.a', thing('fan', { isOn: true, mode: null, modes: [], speed: 40, speeds: [25, 50, 75, 100], can: ['speed'], label })), now).air
  assert.deepEqual([turning('Ventilatie')?.speed, turning('Ventilator slaapkamer'), turning('Ceiling')], [40, null, null], 'one with only a speed is ventilation by its name')
})

test('the first weather and list get their place, and only the calendars that someone chose', () => {
  const all = { ...one('groceries', 'groceries', thing('list', { items: [] })), ...one('weather', 'weather.a', weather({ isThere: false })), ...one('weather', 'weather.b', weather()) }
  assert.deepEqual(inPlaces(all).names, { weather: 'weather/house/weather.b', groceries: 'groceries/house/groceries' })
  assert.deepEqual(Object.keys(inPlaces(all).things).toSorted(), ['groceries', 'weather', 'weather/house/weather.a'])
  assert.deepEqual(inPlaces({ weather: weather(), ...all }).names, { groceries: 'groceries/house/groceries' })
  const agenda = (id: string) => one('calendars', id, calendar([id, '2026-12-24']))
  const events = (calendars: readonly string[]) => homeOf({ ...agenda('calendar.a'), ...agenda('calendar.b'), ...agenda('Noor') }, now, { calendars }).events.map(({ title }) => title)
  assert.deepEqual([events(['calendar.a']), events(['calendar.all']), events([]).length], [['calendar.a', 'Noor'], ['calendar.a', 'calendar.b', 'Noor'], 3])
})

test('what the server makes of the needs of this page is what the page draws', () => {
  const { needs } = readPackage(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const made = { 'light.a': light(40, { label: 'Kitchen counter', area: 'Kitchen' }), 'climate.a': zone('Radiator', { area: 'Kitchen' }), 'weather.a': weather() }
  const found = Object.entries(made).map(([id, { kind }]) => ({ from: 'house', id, kind }))
  const { things } = viewOf(connect(needs, new Map(), new Map(), found).allowed, new Map([['house', { isAway: false, at: now, things: made }]]), true)
  const { rooms, zones, outside } = homeOf(inPlaces(things).things, now)
  assert.deepEqual([rooms[0].name, rooms[0].rows[0].label, rooms[0].rows[0].canChange, zones[0].canSet, outside?.degrees], ['Kitchen', 'Counter', true, true, 4])
})

test('what said yes and is as before did not change, and what is on its way or was changed by somebody else is not told', () => {
  const things = (more: Readonly<Record<string, Thing | undefined>> = {}) => ({
    air: thing('fan', { mode: 'low', modes: ['low', 'medium', 'high'] }), heat: thing('climate', { target: 20 }), music: thing('media', { state: 'paused', volume: 30 }),
    lamp: light(40), plug: light(0, { isDimmable: false }), 'mood.tv': thing('scene', { startedAt: '2026-12-28T20:00:00Z' }), 'mood.new': thing('scene', { startedAt: null }), ...more,
  })
  const told = (key: string, value: unknown, more: Parameters<typeof things>[0] = {}, earlier: readonly unknown[] = []) => isUnchanged(things(more), key, { value, before: [valueOf(things(), key), ...earlier] })
  assert.deepEqual([told('air mode', 'medium'), told('heat target', 21), told('music state', 'playing'), told('lamp', 80), told('plug', 50), told('mood.tv', 'now')], Array(6).fill(true), 'as before')
  assert.deepEqual([
    told('air mode', 'medium', { air: thing('fan', { mode: 'medium' }) }), told('lamp', 80, { lamp: light(79) }), told('plug', 50, { plug: light(100, { isDimmable: false }) }), told('lamp', 40),
    told('mood.tv', 'now', { 'mood.tv': thing('scene', { startedAt: '2026-12-28T21:00:00Z' }) }),
  ], Array(5).fill(false), 'as asked')
  assert.deepEqual([told('air mode', 'medium', { air: thing('fan', { mode: 'high' }) }), told('lamp', 80, { lamp: light(60) })], [false, false], 'somebody else, or on its way')
  assert.equal(told('air mode', 'high', { air: thing('fan', { mode: 'medium' }) }, ['medium']), true, 'only the first of two presses came through')
  assert.deepEqual([told('mood.new', 'now'), told('lamp', 80, { lamp: light(40, { isThere: false }) }), told('lamp', 80, { lamp: undefined }), told('groceries 3', true)], Array(4).fill(false), 'nobody can tell')
})
