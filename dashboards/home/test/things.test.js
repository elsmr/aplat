import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MOODS, ageOf, batteryOf, calmEnergy, changeOf, conditionOf, homeOf, levelAt, levelOfAll, levelsFor, messageOf, reasonOf, withWishes } from '../things.js'

const { needs } = JSON.parse(readFileSync(new URL('../dashboard.json', import.meta.url), 'utf8'))
const now = new Date('2026-12-24T14:52')
const local = (text) => new Date(text).toISOString()
const CAN = { light: ['dim'], list: ['tick'], scene: ['start'] }
const thing = (kind, fields) => ({ kind, label: null, can: CAN[kind] ?? [], isThere: true, oldSince: null, ...fields })
const light = (level, more) => thing('light', { level, isOn: level > 0, ...more })
const calendar = (...events) => thing('calendar', { events: events.map(([title, start, end = start]) => ({ title, start, end, place: '' })) })
const hour = (at, precipitation, condition = 'cloudy') => ({ datetime: local(at), condition, precipitation, temperature: 4, templow: null })
const weather = (more) => thing('weather', { state: 'cloudy', temperature: 3.6, unit: '°C', daily: [], hourly: [], ...more })
const scene = (startedAt = null) => thing('scene', { startedAt: startedAt && local(startedAt) })
const dinner = (day, title, more) => ({ day, moment: 'dinner', title, people: 2, recipe: null, picture: null, ...more })

test('nothing connected gives nothing but a greeting', () => {
  const { focus, part, isDark, rooms, lamps, ground, groups, lightNamed, moods, zones, speakers, events, sunTimes, ...rest } = homeOf({}, now)
  assert.deepEqual([rooms, lamps, ground, moods, zones, speakers, events, sunTimes], [[], [], [], [], [], [], [], { rise: null, set: null }])
  assert.deepEqual(rest, { mood: null, outside: null, calendar: null, days: null, meals: null, groceries: null, energy: null, air: null, weather: null })
  assert.equal(focus.what, 'Good afternoon')
})

test('something of another kind under a name with one place is left out', () => {
  const home = homeOf({ weather: calendar(), meals: light(1), groceries: weather() }, now)
  assert.deepEqual([home.outside, home.meals, home.groceries], [null, null, null])
})

test('every need is optional, and the page asks for no more than it uses', () => {
  assert.ok(Object.values(needs).every(({ optional }) => optional))
  assert.ok(Object.keys(needs).every((name) => /^[a-z0-9][a-z0-9.-]{0,39}$/.test(name)))
  for (const name of Object.keys(MOODS)) assert.deepEqual(needs[`mood.${name.toLowerCase()}`], { kind: 'scene', can: ['start'], optional: true })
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
  const floor = (level) => ({ floor: { name: '', level } })
  const things = { 'dining.table': light(41, floor(0)), 'living.sofa': light(9), 'kitchen.counter': light(9, floor(-1)), 'bedroom.bedside': light(30, floor(1)) }
  const offOf = (given) => homeOf(given, now).moods.find(({ name }) => name === 'Off').levels
  assert.deepEqual(offOf(things), { 'dining.table': 0 })
  assert.deepEqual(homeOf(things, now).lamps.length, 4)
  assert.deepEqual(offOf({ 'dining.table': light(1), 'bedroom.bedside': light(1) }), { 'dining.table': 0, 'bedroom.bedside': 0 })
  assert.deepEqual(homeOf({ 'dining.table': light(1, floor(null)) }, now).moods, [])
  assert.equal(homeOf({ ...things, 'dining.table': light(0, floor(0)) }, now).mood, 'Off')
})

test('a group that does not answer gives its place to its lamps', () => {
  const group = (more) => light(40, { members: ['living.sofa', 'living.shelf'], ...more })
  const rows = (more) => homeOf({ 'living.sofa': light(40), 'living.shelf': light(0), 'living.bar': light(0), 'living.all': group(more) }, now).rooms[0].rows.map(({ name }) => name)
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
  const message = (id, at, more) => ({ id, title: id, text: '', at: local(at), hasMore: false, ...more })
  const washing = message('washing', '2026-12-24T14:20')
  assert.equal(messageOf([], now), null)
  assert.deepEqual(messageOf([washing], now), { id: 'washing', title: 'washing', text: '', canOpen: false, when: '14:20' })
  assert.equal(messageOf([washing, message('door', '2026-12-24T13:00'), message('post', '2026-12-23T18:00')], now).when, '14:20, 2 more')
  assert.equal(messageOf([message('post', '2026-12-23T18:00')], now).when, 'yesterday')
})

test('a message opens when it has more, or a text that the page does not show', () => {
  const canOpen = (more) => messageOf([{ id: '1', title: 'Door', text: '', at: local('2026-12-24T14:20'), hasMore: false, ...more }], now).canOpen
  assert.deepEqual([canOpen({}), canOpen({ hasMore: true }), canOpen({ text: 'Front door' })], [false, true, true])
})

test('what the screen runs on, in a sign and in words, and nothing while that is unknown', () => {
  const said = (power, percent) => { const { sign, level, words, isLow } = batteryOf({ power, percent }); return [sign, level, words, isLow] }
  assert.deepEqual(said('charging', 15), ['battery-charging', '15\u00a0%', 'Charging', false])
  assert.deepEqual(said('battery', 20), ['battery-low', '20\u00a0%', 'On the battery', false])
  assert.deepEqual(said('battery', 15), ['battery-low', '15\u00a0%', 'On the battery', true])
  assert.deepEqual([40, 75].map((percent) => said('battery', percent)[0]), ['battery-medium', 'battery-full'])
  assert.deepEqual(said('usb', 60), ['plug', '60\u00a0%', 'Not charging', false])
  assert.deepEqual(said('full', 100), ['plug', '100\u00a0%', 'Full, on USB', false])
  assert.deepEqual(said('none', null), ['plug', '', 'No battery', false])
  assert.deepEqual([batteryOf(null), batteryOf({ power: 'sun', percent: 5 })], [null, null])
})

test('the corner has only what is worth knowing, and the details have all', () => {
  const app = (name, awaySince = null) => ({ name, isAway: awaySince !== null, awaySince: awaySince && local(awaySince), things: [`${name}.lamp`] })
  const status = (bars, ...apps) => ({ since: local('2026-12-24T09:05'), wifi: { bars, name: null }, apps })
  const signs = (...given) => conditionOf(...given, now).signs.map((sign) => sign.join(' '))
  assert.deepEqual([signs(null, null), signs(status(3, app('Norish')), { power: 'battery', percent: 80 }), signs(status(2), { power: 'full', percent: 100 })], [[], [], []])
  const bad = conditionOf(status(1, app('Home Assistant', '2026-12-24T14:20'), app('Norish')), { power: 'battery', percent: 15 }, now)
  assert.deepEqual([bad.all, conditionOf(status(4, app('Norish')), { power: 'battery', percent: 80 }, now).all], [[['wifi-low'], ['unplug'], ['battery-low', '15\u00a0%']], [['wifi'], ['server'], ['battery-full', '80\u00a0%']]])
  assert.deepEqual(bad.signs, [['unplug'], ['wifi-low', 'Weak'], ['battery-low', '15\u00a0%']])
  assert.deepEqual(bad.rows.map(([, name, text]) => `${name}: ${text}`), ['Wi-Fi: Weak', 'Aplat: Connected since 09:05', 'Battery: On the battery, 15\u00a0%', 'Home Assistant: Does not answer since 14:20', 'Norish: Connected'])
  assert.deepEqual(conditionOf(null, null, now).rows, [])
})

test('why something did not work names the app', () => {
  const status = { apps: [{ name: 'Home Assistant', isAway: false, things: ['a.b'] }] }
  assert.deepEqual(['"a.b" is away.', 'There is no answer.', 'Changing things is switched off in the settings.', 'Home Assistant did not do it: x'].map((text) => reasonOf(text, 'a.b', status)),
    ['No answer from Home Assistant', 'No answer from Home Assistant', 'Changes are switched off in Aplat', 'Home Assistant refused it'])
  assert.equal(reasonOf('"a.b" is away.', 'a.b', null), 'No answer from the app')
})

test('a wish is shown as if it is done', () => {
  const things = { 'a.b': light(0), groceries: thing('list', { items: [{ id: '1', text: 'Milk', group: null, done: false }] }) }
  const shown = withWishes(things, { 'a.b': { value: 30 }, 'groceries 1': { value: true } })
  assert.deepEqual([shown['a.b'].level, shown['a.b'].isOn, shown.groceries.items[0].done], [30, true, true])
  assert.equal(things['a.b'].level, 0)
})

test('since when something is old', () => {
  assert.deepEqual(['2026-12-24T14:20', '2026-12-23T23:00', '2026-12-20T10:00'].map((at) => ageOf(local(at), now)), ['Updated 14:20', 'Updated yesterday', 'Updated 20 December'])
  assert.deepEqual([ageOf(null, now), ageOf('1970-01-01T00:00:00.000Z', now)], [null, 'Not updated'])
})

test('the weather says what changes first', () => {
  const outlook = (...hourly) => homeOf({ weather: weather({ hourly }) }, now).outside.outlook
  assert.equal(outlook(hour('2026-12-24T14:00', 0), hour('2026-12-24T17:00', 1, 'rainy')), 'Rain from 17:00')
  assert.equal(outlook(hour('2026-12-24T14:00', 0), hour('2026-12-24T17:00', null, 'snowy')), 'Snow from 17:00')
  assert.equal(outlook(hour('2026-12-24T14:00', 1, 'rainy'), hour('2026-12-24T22:00', 0)), 'Dry again at 22:00')
  assert.equal(outlook(hour('2026-12-24T10:00', 3, 'rainy')), 'Cloudy')
  assert.equal(homeOf({ weather: weather({ temperature: null, state: null, isThere: false }) }, now).outside, null)
})

test('it is dark when the sun comes up before it goes down, and never by guessing', () => {
  const sun = (rise, set) => homeOf({ 'sun.rise': thing('sensor', { state: local(rise), unit: null }), 'sun.set': thing('sensor', { state: local(set), unit: null }) }, now).isDark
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
  assert.deepEqual(days.map(({ name, events }) => [name, ...events.map((event) => event.join(' '))]), [
    ['Today', '16:00 Bread', '18:30 Dinner'], ['Friday', 'All day Christmas', '20:00 Trip'], ['Saturday', 'All day Trip'], ['Sunday']])
  assert.deepEqual([focus.when, focus.what], ['16:00', 'Bread'])
})

test('what gets the large place through the day', () => {
  const things = { 'calendar.1': calendar(['Call', local('2026-12-24T21:00')], ['Haircut', local('2026-12-25T09:30')]), meals: thing('meals', { meals: [dinner('2026-12-24', 'Soup')] }) }
  const what = (time) => { const { focus } = homeOf(things, new Date(time)); return [focus.when, focus.what] }
  assert.deepEqual(what('2026-12-24T17:30'), ['Tonight', 'Soup'])
  assert.deepEqual(what('2026-12-24T20:30'), ['21:00', 'Call'])
  assert.deepEqual(what('2026-12-24T21:05'), ['Now', 'Call'])
  assert.deepEqual(what('2026-12-24T22:00'), ['', 'Good evening'])
  assert.deepEqual(what('2026-12-25T01:00'), ['', 'Good night'])
})

test('dinner of tonight', () => {
  const { meals } = homeOf({ meals: thing('meals', { meals: [dinner('2026-12-24', 'Porridge', { moment: 'breakfast' }), dinner('2026-12-24', 'Soup'), dinner('2026-12-26', 'Curry', { moment: null })] }) }, now)
  assert.equal(meals.tonight.title, 'Soup')
})

test('energy in the units of the page, and nothing for what is not a number', () => {
  const sensor = (state, unit, oldSince = null) => thing('sensor', { state, unit, oldSince })
  const { energy } = homeOf({ 'energy.sun.now': sensor(1.234, 'kW', '2026-12-24T10:00:00.000Z'), 'energy.use.now': sensor(null, 'W') }, now)
  assert.deepEqual([energy.sun, energy.use, energy.oldSince], [1230, null, '2026-12-24T10:00:00.000Z'])
})

test('what is in use follows from the meter and the sun, and from its own sensor without a meter', () => {
  const watt = (state, oldSince = null) => thing('sensor', { state, unit: 'W', oldSince })
  const use = (more) => homeOf({ 'energy.sun.now': watt(800), 'energy.use.now': watt(50), ...more }, now).energy.use
  assert.deepEqual([use({}), use({ 'energy.grid.in': watt(300) }), use({ 'energy.grid.in': watt(0), 'energy.grid.out': watt(500) }), use({ 'energy.grid.in': watt(0), 'energy.grid.out': watt(900) })], [50, 1100, 300, 0])
  assert.equal(use({ 'energy.grid.in': watt(300), 'energy.grid.out': watt(null) }), null)
  assert.equal(homeOf({ 'energy.grid.in': watt(300, '2026-12-24T10:00:00.000Z') }, now).energy.oldSince, '2026-12-24T10:00:00.000Z')
})

test('what this page may not change has no control', () => {
  const { rooms, lamps, moods, groceries } = homeOf({ 'dining.table': light(41, { can: [] }), groceries: thing('list', { items: [], can: [] }) }, now)
  assert.deepEqual([rooms[0].rows[0].canChange, lamps, moods, groceries.canChange], [false, [], [], false])
})

test('Bed is on while a lamp upstairs is, and every scene that the home has can start at any time', () => {
  const at = (clock, more) => homeOf({ 'dining.table': light(0, { floor: { name: '', level: 0 } }), 'bedroom.bedside': light(40, { floor: { name: '', level: 1 } }), 'mood.cooking': scene(), 'mood.bed': scene('2026-12-24T22:00'), ...more }, new Date(`2026-12-24T${clock}`))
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
  const zone = (more) => thing('climate', { state: 'heat', target: 20.5, current: 20.9, mode: 'auto', modes: ['auto', 'eco'], can: ['set', 'mode'], ...more })
  const { zones, air, speakers } = homeOf({
    'living.heating': zone(), 'bedroom.heating': zone({ state: 'off', can: [], modes: undefined, mode: undefined }), air: thing('fan', { isOn: true, mode: null, modes: ['low', 'high'], can: ['mode'] }),
    'living.tv': { ...thing('media', { state: 'on', title: null, volume: null, can: ['on', 'off', 'volume_up'] }), label: 'TV' }, 'living.music': thing('media', { state: 'paused', title: 'Clair', volume: 30, can: ['play', 'pause'] }),
  }, now)
  assert.deepEqual(zones.map(({ label, target, modes, canSet }) => [label, target, modes, canSet]), [['Living', 20.5, ['auto', 'eco'], true], ['Bedroom', null, [], false]])
  assert.deepEqual([air.mode, air.modes], [null, ['low', 'high']])
  assert.deepEqual(speakers.map(({ label, isOn, text, can }) => [label, isOn, text, Object.keys(can).filter((what) => can[what])]), [['Living', true, 'Paused', ['play', 'pause']], ['TV', true, 'On', ['on', 'off', 'volume_up']]])
})

test('a wish for heating, air or music is shown in the field that it changes', () => {
  const things = { 'living.heating': thing('climate', { state: 'heat', target: 20 }), air: thing('fan', { mode: 'low' }), 'living.music': thing('media', { state: 'paused', volume: 30 }) }
  const wishes = Object.fromEntries([['living.heating', 'set', 21], ['air', 'mode', 'high'], ['living.music', 'play', true], ['living.music', 'volume', 50]].map(([name, what, value]) => { const [field, to] = changeOf(what, value); return [`${name} ${field}`, { value: to }] }))
  const shown = withWishes(things, wishes)
  assert.deepEqual([shown['living.heating'].target, shown.air.mode, shown['living.music'].state, shown['living.music'].volume], [21, 'high', 'playing', 50])
  assert.deepEqual([changeOf('next', true), changeOf('play', true, 'on'), changeOf('off', true, 'on')], [null, null, ['state', 'off']])
})

test('what goes over the grid, in more than 0 and out less', () => {
  const watt = (state) => thing('sensor', { state, unit: 'W' })
  const grid = (things) => homeOf(things, now).energy.grid
  assert.equal(grid({ 'energy.grid.in': watt(300), 'energy.grid.out': watt(0) }), 300)
  assert.equal(grid({ 'energy.grid.in': watt(0), 'energy.grid.out': watt(500), 'energy.sun.now': watt(800) }), -500)
  assert.equal(grid({ 'energy.use.now': watt(200), 'energy.sun.now': watt(800) }), -600)
  assert.equal(grid({ 'energy.use.now': watt(200), 'energy.sun.now': watt(null) }), null)
  assert.equal(grid({ 'energy.use.now': watt(200) }), 200)
})

test('a group is as light as its lamps, also while one of them is only asked', () => {
  const things = { 'living.all': light(0, { members: ['living.sofa', 'living.shelf'] }), 'living.sofa': light(15), 'living.shelf': light(10), 'living.tree': light(0, { isDimmable: false }) }
  const levelIn = (wishes) => homeOf(withWishes(things, wishes), now).lightNamed('living.all').level
  assert.equal(levelIn({}), 13)
  assert.equal(levelIn({ 'living.all': { value: 60 } }), 60)
  assert.equal(levelIn({ 'living.all': { value: 60 }, 'living.shelf': { value: 20 } }), 40)
  assert.equal(levelIn({ 'living.all': { value: 0 } }), 0)
  assert.equal(homeOf({ ...things, 'living.all': light(30, { members: ['living.sofa', 'living.shelf'], others: 2 }) }, now).lightNamed('living.all').level, 30)
})

test('energy changes at most once a minute, but not what is old or missing', () => {
  const now = Date.parse('2026-12-28T12:00:05Z')
  const energy = { sun: 900, use: 400, grid: -500, hasSun: true, oldSince: null }
  const first = calmEnergy(null, energy, now)
  assert.equal(calmEnergy(first, { ...energy, use: 410 }, now + 50_000).energy.use, 400)
  assert.equal(calmEnergy(first, { ...energy, use: 410 }, now + 55_000).energy.use, 410)
  assert.equal(calmEnergy(first, { ...energy, use: null }, now).energy.use, null)
  assert.equal(calmEnergy(first, { ...energy, oldSince: '2026-12-28T12:00:06Z' }, now + 1000).energy.oldSince, '2026-12-28T12:00:06Z')
  assert.equal(calmEnergy(first, null, now).energy, null)
})
