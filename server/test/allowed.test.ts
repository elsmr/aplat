import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nothingKnown } from '../src/connections/home-assistant/data.ts'
import type { Entity, HomeData } from '../src/connections/home-assistant/data.ts'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import { orderFor, thingsOf } from '../src/connections/home-assistant/translate.ts'
import { norish } from '../src/connections/norish/source.ts'
import { readPackage } from '../src/dashboards/dashboard.ts'
import { connect, readAllowed, viewOf, wishFor } from '../src/things/allowed.ts'
import type { News, Source } from '../src/things/connection.ts'
import { said, seen } from './fits.ts'
import { VENTILATION, ZONE } from './pretend-home.ts'

const connections = new Map([['home', { source: homeAssistant }]])
const read = (list: object) => readAllowed(Object.fromEntries(Object.entries(list).map(([name, one]) => [name, one && { from: 'home', ...one }])), connections)
const allowed = read({
  'kitchen.counter': { id: 'light.lamp', can: ['switch', 'dim'] },
  'hall': { id: 'light.hall' },
  'blind': { id: 'cover.window' },
  'garage': { id: 'cover.garage' },
  'music': { id: 'media_player.box' },
  'weather': { id: 'weather.town' },
  'anna': { id: 'calendar.anna' },
})
const nowhere = { area: null, floor: null }
const where = { ...nowhere, isDimmable: true, members: null, others: 0 }
const home = (entities: Record<string, Entity>): HomeData => ({ ...nothingKnown, isAway: false, at: new Date(0), entities })
const see = (data: HomeData) =>
  seen(viewOf(allowed, new Map([['home', said({ isAway: data.isAway, at: data.at, things: thingsOf([...allowed.values()].map(({ id }) => id), data) })]]), true).things)

test('what is dangerous can never be in the list', () => {
  for (const id of ['lock.front', 'alarm_control_panel.home', 'camera.door', 'person.anna', 'device_tracker.phone', 'script.leave', 'automation.x', 'switch.door', 'button.door', 'homeassistant.restart', 'constructor.x', 'light.a,lock.front', 'light', 'all']) {
    assert.throws(() => read({ x: { id } }), /"x"/, id)
  }
  for (const can of [['open'], ['turn_on'], ['constructor'], 'switch']) assert.throws(() => read({ x: { id: 'light.a', can } }), /can only have/)
  assert.throws(() => read({ x: { id: 'cover.a', can: ['open'] } }), /nothing/)
  for (const wrong of [null, [], 'x', { 'Big': { from: 'home', id: 'light.a' } }, { '-x': { from: 'home', id: 'light.a' } }, { x: null }]) assert.throws(() => readAllowed(wrong, connections))
  assert.throws(() => readAllowed({ x: { from: 'elsewhere', id: 'light.a' } }, connections), /"from"/)
})

test('a page sees only allowed things, and of those only what it needs', () => {
  const things = see({
    ...home({
      'light.lamp': { state: 'on', attributes: { friendly_name: 'Lamp', brightness: 128, secret: 1 } },
      'light.hall': { state: 'unavailable', attributes: {} },
      'cover.window': { state: 'open', attributes: { device_class: 'blind', current_position: 40 } },
      'cover.garage': { state: 'open', attributes: { device_class: 'garage' } },
      'media_player.box': { state: 'playing', attributes: { media_title: 'Song', volume_level: 0.25, entity_picture: '/api/x?token=secret' } },
      'weather.town': { state: 'rainy', attributes: { temperature: 50, temperature_unit: '°F', precipitation_unit: 'in' } },
      'lock.front': { state: 'locked', attributes: {} },
    }),
    daily: { 'weather.town': { list: [{ datetime: '2026-12-25T00:00:00Z', condition: 'nonsense', temperature: 32, precipitation: 1, wind_speed: 5, secret: 1 }], at: new Date(0), isOld: true } },
  })
  assert.deepEqual(things, {
    'kitchen.counter': { kind: 'light', label: 'Lamp', can: ['switch', 'dim'], isThere: true, oldSince: null, isOn: true, level: 50, ...where },
    'hall': { kind: 'light', label: 'hall', can: [], isThere: false, oldSince: null, isOn: false, level: 0, ...where },
    'blind': { kind: 'cover', label: 'blind', can: [], isThere: true, oldSince: null, ...nowhere, state: 'open', position: 40 },
    'music': { kind: 'media', label: 'music', can: [], isThere: true, oldSince: null, state: 'playing', title: 'Song', volume: 25, isTv: false, ...nowhere },
    'weather': { kind: 'weather', label: 'weather', can: [], isThere: true, ...nowhere, state: 'rainy', temperature: 10, unit: '°C', oldSince: '1970-01-01T00:00:00.000Z', hourly: [], daily: [{
      datetime: '2026-12-25T00:00:00Z', condition: null, temperature: 0, templow: null, precipitation: 25.4, precipitation_probability: null, wind_speed: null, wind_bearing: null, humidity: null,
    }] },
  })
})

test('a lamp says where it is and whether it can be dimmed, and a group what the page has of it', () => {
  const ids = ['light.sofa', 'light.tree', 'light.all', 'light.hidden']
  const known = readAllowed({ sofa: { from: 'home', id: 'light.sofa' }, tree: { from: 'home', id: 'light.tree' }, all: { from: 'home', id: 'light.all' } }, new Map([['home', { source: homeAssistant }]]))
  const modes = (...supported_color_modes: string[]) => ({ state: 'on', attributes: { supported_color_modes } })
  const floor = { name: 'Ground floor', level: 0 }
  const things = thingsOf(ids, { ...home({ 'light.sofa': modes('color_temp'), 'light.tree': modes('onoff'), 'light.all': { state: 'on', attributes: { entity_id: ['light.sofa', 'light.hidden', 'light.tree', 7] } } }), places: new Map([['light.sofa', { area: 'Living', floor }]]) })
  const seen = Object.values(viewOf(known, new Map([['home', { isAway: false, at: null, things }]]), true).things).map((one) => (one.kind === 'light' ? [one.isDimmable, one.area, one.floor, one.members, one.others] : []))
  assert.deepEqual(seen, [[true, 'Living', floor, null, 0], [false, null, null, null, 0], [true, null, null, ['sofa', 'tree'], 1]])
})

test('while a source is away its things say since when, those of others do not', () => {
  const lamp = { kind: 'light', label: null, isThere: true, oldSince: null, isOn: true, level: 9, ...where } as const
  const both = readAllowed({ a: { from: 'home', id: 'light.a' }, b: { from: 'other', id: 'light.a' }, c: { from: 'never', id: 'light.a' } },
    new Map(['home', 'other', 'never'].map((name) => [name, { source: homeAssistant }])))
  const { things } = viewOf(both, new Map([
    ['home', { isAway: true, at: new Date(1000), things: { 'light.a': lamp } }],
    ['other', { isAway: false, at: new Date(2000), things: { 'light.a': lamp } }],
  ]), true)
  assert.deepEqual(Object.entries(things).map(([name, { oldSince }]) => [name, oldSince]), [['a', '1970-01-01T00:00:01.000Z'], ['b', null]])
})

test('a page sees what it can do now: no actions while nothing may change, but questions', () => {
  const list = readAllowed({ lamp: { from: 'home', id: 'light.a', can: ['dim'] }, dinner: { from: 'food', id: 'meals', can: ['recipe'] } },
    new Map<string, { source: Source }>([['home', { source: homeAssistant }], ['food', { source: norish }]]))
  const common = { label: null, isThere: true, oldSince: null }
  const news = new Map<string, News>([
    ['home', { isAway: false, at: new Date(), things: { 'light.a': { kind: 'light', ...common, isOn: true, level: 9, ...where } } }],
    ['food', { isAway: false, at: new Date(), things: { meals: { kind: 'meals', ...common, meals: [] } } }],
  ])
  const can = (mayChange: boolean) => Object.values(viewOf(list, news, mayChange).things).map((thing) => thing.can)
  assert.deepEqual([can(true), can(false)], [[['dim'], ['recipe']], [[], ['recipe']]])
})

test('heating and a fan say which of our words they are on', () => {
  const one = (id: string, state: string, attributes: object) => { const { target, mode, modes, isOn } = Object(thingsOf([id], home({ [id]: { state, attributes: { ...attributes } } }))[id]); return [target ?? isOn, mode, modes] }
  const all = ['auto', 'comfort', 'eco']
  assert.deepEqual([
    one('climate.a', 'auto', ZONE), one('climate.a', 'heat_cool', ZONE), one('climate.a', 'heat_cool', { ...ZONE, preset_mode: 'Building protection', temperature: null, target_temp_low: 7 }), one('climate.a', 'heat', { temperature: 21 }),
    one('fan.a', 'on', VENTILATION), one('fan.a', 'off', { preset_mode: 'Turbo', preset_modes: ['Turbo', 'High'] }), one('fan.a', 'on', {}),
  ], [[18, 'auto', all], [18, 'eco', all], [7, null, all], [21, null, []], [true, 'auto', ['auto', 'low', 'medium', 'high', 'away']], [false, null, ['high']], [true, null, []]])
})

test('a sensor gives a number where it is one', () => {
  const one = (state: string) => Object(thingsOf(['sensor.a'], home({ 'sensor.a': { state, attributes: {} } }))['sensor.a']).state
  assert.deepEqual(['21.5', '-3', 'on', '', 'unknown'].map(one), [21.5, -3, 'on', '', null])
})

test('a wish goes on only when it is allowed', () => {
  const lamp = { from: 'home', id: 'light.lamp' }
  assert.deepEqual(wishFor(allowed, 'kitchen.counter', 'dim', 40.4), { ...lamp, action: 'dim', value: 40, canSkip: true })
  assert.deepEqual(wishFor(allowed, 'kitchen.counter', 'switch', false), { ...lamp, action: 'switch', value: false, canSkip: false })
  for (const [name, what, value] of [['hall', 'switch', true], ['blind', 'open', 1], ['light.lamp', 'switch', true], ['lock.front', 'unlock', 1], ['kitchen.counter', 'constructor', 1], ['constructor', 'x', 1], [{}, {}, {}],
    ['kitchen.counter', 'dim', 101], ['kitchen.counter', 'dim', NaN], ['kitchen.counter', 'dim', '50'], ['kitchen.counter', 'switch', 'lock.front'], ['kitchen.counter', 'switch', { entity_id: 'lock.front' }]] as unknown[][]) {
    assert.throws(() => wishFor(allowed, name, what, value), JSON.stringify([name, what, value]))
  }
})

test('Home Assistant gets only orders that we know', () => {
  const order = { domain: 'light', service: 'turn_on', service_data: {}, target: { entity_id: 'light.lamp' } }
  assert.deepEqual(orderFor('light.lamp', 'dim', 40), { ...order, service_data: { brightness_pct: 40 } })
  assert.deepEqual(orderFor('light.lamp', 'dim', 0), { ...order, service: 'turn_off' })
  assert.deepEqual(orderFor('light.lamp', 'switch', true), order)
  assert.deepEqual(orderFor('scene.tv', 'start', true), { domain: 'scene', service: 'turn_on', service_data: {}, target: { entity_id: 'scene.tv' } })
  const asked = (...what: Parameters<typeof orderFor>) => { const { domain, service, service_data: data } = orderFor(...what); return [`${domain}.${service}`, data] }
  assert.deepEqual([
    asked('climate.a', 'set', 20.5, { temperature: 18 }), asked('climate.a', 'set', 20, { temperature: null, target_temp_low: 18, target_temp_high: 26 }), asked('climate.a', 'set', 27, { target_temp_low: 18, target_temp_high: 26 }),
    asked('climate.a', 'mode', 'auto', ZONE), asked('climate.a', 'mode', 'comfort', ZONE), asked('fan.a', 'mode', 'away', VENTILATION),
    asked('media_player.a', 'play', true), asked('media_player.a', 'pause', true), asked('media_player.a', 'next', true), asked('media_player.a', 'volume', 35),
    asked('media_player.a', 'on', true), asked('media_player.a', 'off', true), asked('media_player.a', 'volume_up', true), asked('media_player.a', 'volume_down', true),
  ], [
    ['climate.set_temperature', { temperature: 20.5 }], ['climate.set_temperature', { target_temp_low: 20, target_temp_high: 26 }], ['climate.set_temperature', { target_temp_low: 27, target_temp_high: 27 }],
    ['climate.set_hvac_mode', { hvac_mode: 'auto' }], ['climate.set_preset_mode', { preset_mode: 'Comfort temperature' }], ['fan.set_preset_mode', { preset_mode: 'Away' }],
    ['media_player.media_play', {}], ['media_player.media_pause', {}], ['media_player.media_next_track', {}], ['media_player.volume_set', { volume_level: 0.35 }],
    ['media_player.turn_on', {}], ['media_player.turn_off', {}], ['media_player.volume_up', {}], ['media_player.volume_down', {}],
  ])
  for (const [id, action, value] of [['climate.a', 'mode', 'comfort'], ['climate.a', 'mode', 'Building protection'], ['climate.a', 'set', '20'], ['fan.a', 'mode', 'low'], ['fan.a', 'switch', true], ['media_player.a', 'start', true], ['lock.front', 'switch', true], ['cover.garage', 'switch', true], ['script.leave', 'switch', true], ['script.leave', 'start', true], ['light.lamp', 'start', true], ['light.a,lock.front', 'switch', true], ['light.lamp', 'constructor', 1], ['light.lamp', 'switch', 'x']] as const) {
    assert.throws(() => orderFor(id, action, value), id)
  }
})

test('a scene that was never started is there, and one that is gone is not', () => {
  const states = { 'scene.new': 'unknown', 'scene.used': '2026-12-25T18:00:00+00:00', 'scene.gone': 'unavailable' }
  const data = home(Object.fromEntries(Object.entries(states).map(([id, state]) => [id, { state, attributes: {} }])))
  const common = { kind: 'scene', label: null, oldSince: null, ...nowhere }
  assert.deepEqual(thingsOf(Object.keys(states), data), {
    'scene.new': { ...common, isThere: true, startedAt: null }, 'scene.used': { ...common, isThere: true, startedAt: '2026-12-25T18:00:00+00:00' }, 'scene.gone': { ...common, isThere: false, startedAt: null },
  })
})

test('a page can get all lamps of a home, but never all scenes or sensors, and nothing twice', () => {
  const asks = (kind: string) => readPackage(JSON.stringify({ aplat: { title: 'x', things: { all: { kind, many: true } } } })).needs
  for (const kind of ['scene', 'sensor', 'lock']) assert.throws(() => asks(kind), /things\.all/, kind)
  assert.deepEqual(asks('light'), { all: { kind: 'light', can: [], optional: true, many: true } })
  const { needs } = readPackage(JSON.stringify({ aplat: { title: 'x', things: { counter: { kind: 'light', can: ['dim'] }, lights: { kind: 'light', can: ['dim'], many: true } } } }))
  const found = [['light.lamp', 'light'], ['light.new', 'light'], ['cover.window', 'cover']].map(([id, kind]) => ({ from: 'home', id, kind: kind as 'light' }))
  const given = connect(needs, new Map([['counter', { thing: 'kitchen.counter', can: ['dim'] }]]), allowed, found)
  assert.deepEqual([...given.allowed].map(([name, { id, can }]) => [name, id, can]), [['counter', 'light.lamp', ['dim']], ['lights/home/light.new', 'light.new', ['dim']]])
  assert.deepEqual(given.needs.map(({ problem }) => problem), [null, null])
  assert.equal(wishFor(given.allowed, 'lights/home/light.new', 'dim', 40).id, 'light.new')
  for (const name of ['lights/home/cover.window', 'lights/home/lock.front', 'lights']) assert.throws(() => wishFor(given.allowed, name, 'dim', 40), /may not/)
})
