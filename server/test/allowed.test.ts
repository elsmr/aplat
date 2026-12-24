import assert from 'node:assert/strict'
import { test } from 'node:test'
import { orderFor, readAllowed, viewOf } from '../src/allowed.ts'
import { nothingKnown } from '../src/home-data.ts'
import type { Entity, HomeData } from '../src/home-data.ts'

const allowed = readAllowed({
  'kitchen.counter': { id: 'light.lamp', can: ['switch', 'dim'] },
  'hall': { id: 'light.hall' },
  'blind': { id: 'cover.window' },
  'garage': { id: 'cover.garage' },
  'music': { id: 'media_player.box' },
  'weather': { id: 'weather.town' },
  'anna': { id: 'calendar.anna' },
})
const home = (entities: Record<string, Entity>): HomeData => ({ ...nothingKnown, isAway: false, at: new Date(0), entities })

test('what is dangerous can never be in the list', () => {
  for (const id of ['lock.front', 'alarm_control_panel.home', 'camera.door', 'person.anna', 'device_tracker.phone', 'script.leave', 'automation.x', 'switch.door', 'scene.night', 'button.door', 'homeassistant.restart', 'constructor.x', 'light.a,lock.front', 'light', 'all']) {
    assert.throws(() => readAllowed({ x: { id } }), /"x"/, id)
  }
  for (const can of [['open'], ['turn_on'], ['constructor'], 'switch']) assert.throws(() => readAllowed({ x: { id: 'light.a', can } }), /can only have/)
  assert.throws(() => readAllowed({ x: { id: 'cover.a', can: ['open'] } }), /nothing/)
  for (const wrong of [null, [], 'x', { 'Big': { id: 'light.a' } }, { '-x': { id: 'light.a' } }, { x: null }]) assert.throws(() => readAllowed(wrong))
})

test('a page sees only allowed things, and of those only what it needs', () => {
  const { things, isAway, at } = viewOf(allowed, {
    ...home({
      'light.lamp': { state: 'on', attributes: { friendly_name: 'Lamp', brightness: 128, secret: 1 } },
      'light.hall': { state: 'unavailable', attributes: {} },
      'cover.window': { state: 'open', attributes: { device_class: 'blind', current_position: 40 } },
      'cover.garage': { state: 'open', attributes: { device_class: 'garage' } },
      'media_player.box': { state: 'playing', attributes: { media_title: 'Song', volume_level: 0.25, entity_picture: '/api/x?token=secret' } },
      'weather.town': { state: 'rainy', attributes: { temperature: 4, temperature_unit: '°C' } },
      'lock.front': { state: 'locked', attributes: {} },
    }),
    daily: { 'weather.town': { list: [{ temperature: 1 }], at: new Date(0), isOld: true } },
  })
  assert.deepEqual([isAway, at], [false, null])
  assert.deepEqual(things, {
    'kitchen.counter': { kind: 'light', label: 'Lamp', isThere: true, isOn: true, level: 50 },
    'hall': { kind: 'light', label: 'hall', isThere: false, isOn: false, level: 0 },
    'blind': { kind: 'cover', label: 'blind', isThere: true, state: 'open', position: 40 },
    'music': { kind: 'media_player', label: 'music', isThere: true, state: 'playing', title: 'Song', volume: 25 },
    'weather': { kind: 'weather', label: 'weather', isThere: true, state: 'rainy', temperature: 4, unit: '°C', oldSince: '1970-01-01T00:00:00.000Z', daily: [{ temperature: 1 }], hourly: [] },
  })
})

test('while the home is away the page knows how old everything is', () => {
  const { isAway, at } = viewOf(allowed, { ...home({}), isAway: true })
  assert.deepEqual([isAway, at], [true, '1970-01-01T00:00:00.000Z'])
})

test('a wish becomes an order only when it is allowed', () => {
  const target = { entity_id: 'light.lamp' }
  assert.deepEqual(orderFor(allowed, 'kitchen.counter', 'dim', 40.4), { domain: 'light', service: 'turn_on', service_data: { brightness_pct: 40 }, target })
  assert.deepEqual(orderFor(allowed, 'kitchen.counter', 'dim', 0), { domain: 'light', service: 'turn_off', service_data: {}, target })
  assert.deepEqual(orderFor(allowed, 'kitchen.counter', 'switch', true), { domain: 'light', service: 'turn_on', service_data: {}, target })
  for (const [name, what, value] of [['hall', 'switch', true], ['blind', 'open', 1], ['light.lamp', 'switch', true], ['lock.front', 'unlock', 1], ['kitchen.counter', 'constructor', 1], ['constructor', 'x', 1], [{}, {}, {}],
    ['kitchen.counter', 'dim', 101], ['kitchen.counter', 'dim', NaN], ['kitchen.counter', 'dim', '50'], ['kitchen.counter', 'switch', 'lock.front'], ['kitchen.counter', 'switch', { entity_id: 'lock.front' }]] as unknown[][]) {
    assert.throws(() => orderFor(allowed, name, what, value), JSON.stringify([name, what, value]))
  }
})
