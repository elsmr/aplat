import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { openPhones } from '../src/connections/home-assistant/phones.ts'
import { statesOf, tellSensors } from '../src/connections/home-assistant/sensors.ts'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import type { Sensed } from '../src/things/connection.ts'
import { TOKEN, pretendHome } from './pretend-home.ts'

const EVERY = 10
const ROOM: Sensed = { isOnline: true, air: { celsius: 21.5, humidity: 48, isRoom: true }, percent: null }
const until = async (isTrue: () => unknown, most = 5000) => {
  const end = performance.now() + most
  while (!isTrue()) {
    assert.ok(performance.now() < end, `waited too long: ${isTrue}`)
    await wait(5)
  }
}

const start = async (t: TestContext, first: Sensed | null = ROOM) => {
  const home = await pretendHome()
  const now: { sensed: Sensed | null, kept: unknown } = { sensed: first, kept: null }
  const said: string[] = []
  const open = () => {
    const stop = new AbortController()
    const phones = openPhones({ url: home.url, token: TOKEN }, { kept: now.kept, keep: async (value) => { now.kept = value } })
    tellSensors(phones, [{ id: 'kitchen', name: 'Kitchen' }], () => now.sensed, (text) => said.push(text), stop.signal, EVERY)
    return () => stop.abort()
  }
  const stop = open()
  t.after(() => { stop(); return home.stop() })
  return { home, now, said, open, stop, sensors: () => home.sensors.get('screen-kitchen') ?? {} }
}

test('a screen becomes a device with real sensors, and only changes are sent', async (t) => {
  const { home, now, sensors } = await start(t)
  await until(() => sensors().connection)
  assert.deepEqual([...home.phones.values()].map(({ device_name: name }) => name), ['Kitchen screen'])
  assert.deepEqual(Object.keys(sensors()), ['temperature', 'humidity', 'connection'], 'no battery')
  const { count, ...temperature } = sensors().temperature
  assert.deepEqual(temperature, { type: 'sensor', unique_id: 'temperature', state: 21.5, icon: null, name: 'Temperature', device_class: 'temperature', unit_of_measurement: '°C', state_class: 'measurement', entity_category: null })
  assert.deepEqual([sensors().connection.type, sensors().connection.state], ['binary_sensor', true])
  now.sensed = { ...ROOM, air: { celsius: 21.6, humidity: 48, isRoom: true }, percent: 80 }
  await until(() => sensors().battery?.state === 80 && sensors().temperature.state === 21.6)
  await wait(EVERY * 10)
  assert.deepEqual([sensors().temperature.count, sensors().humidity.count], [count + 1, 1])
})

test('until someone compared it, it is called that of the device', async (t) => {
  const { now, sensors } = await start(t, { ...ROOM, air: { celsius: 24, humidity: 40, isRoom: false } })
  await until(() => sensors().connection)
  assert.deepEqual(['temperature', 'humidity'].map((one) => [sensors()[one].name, sensors()[one].entity_category]), [['Device temperature', 'diagnostic'], ['Device humidity', 'diagnostic']])
  now.sensed = ROOM
  await until(() => sensors().humidity.name === 'Humidity')
  assert.deepEqual([sensors().temperature.name, sensors().temperature.state, sensors().temperature.entity_category], ['Temperature', 21.5, null])
  now.sensed = { ...ROOM, air: { celsius: 24, humidity: 40, isRoom: false } }
  await until(() => sensors().humidity.name === 'Device humidity')
})

test('what a screen measured before it went away does not look like now', async (t) => {
  assert.deepEqual([...statesOf({ ...ROOM, percent: 5, isOnline: false }).values()], ['unavailable', 'unavailable', 'unavailable', false])
  const { home, now, sensors } = await start(t, null)
  await wait(EVERY * 5)
  assert.equal(home.phones.size, 0, 'nothing is known yet')
  now.sensed = ROOM
  await until(() => sensors().connection)
  now.sensed = { ...ROOM, isOnline: false }
  await until(() => sensors().temperature.state === 'unavailable' && sensors().connection.state === false)
  now.sensed = ROOM
  await until(() => sensors().temperature.state === 21.5)
})

test('after a restart it is the same device, and a removed one comes back only after many refusals', async (t) => {
  const { home, now, said, open, stop, sensors } = await start(t)
  await until(() => sensors().connection)
  const [[hook, phone]] = home.phones
  stop()
  t.after(open())
  now.sensed = { ...ROOM, air: { celsius: 19, humidity: 50, isRoom: true } }
  await until(() => sensors().temperature.state === 19)
  assert.deepEqual([...home.phones.keys()], [hook])

  home.phones.clear()
  now.sensed = ROOM
  await until(() => said.length)
  home.phones.set(hook, phone)
  await until(() => sensors().temperature.state === 21.5)
  assert.deepEqual([...home.phones.keys()], [hook], 'Home Assistant only started')

  home.phones.clear()
  home.sensors.clear()
  await wait(EVERY * 5)
  assert.equal(home.phones.size, 0, 'nothing changed, so nobody noticed')
  now.sensed = { ...ROOM, air: { celsius: 18, humidity: 50, isRoom: true } }
  await until(() => sensors().connection)
  assert.notDeepEqual([...home.phones.keys()], [hook])
  assert.ok(!said.join().match(new RegExp([TOKEN, hook].join('|'))), 'the log has no secrets')
})

test('messages and sensors share one phone, and without the permission there is none', async (t) => {
  const home = await pretendHome()
  let kept: unknown = null
  const signIn = { screens: [{ id: 'hall', name: 'Hall' }], kept: null, keep: async (value: unknown) => { kept = value } }
  const phones = openPhones({ url: home.url, token: TOKEN }, signIn)
  const hall = { id: 'screen-hall', name: 'Hall screen' }
  const [one, two] = await Promise.all([phones.hookOf(hall), phones.hookOf(hall)])
  assert.deepEqual([one === two, home.phones.size, Object(kept).hooks], [true, 1, { 'screen-hall': one }])
  home.phones.clear()
  const { close } = homeAssistant.open(null, { url: home.url, token: TOKEN }, ['light.lamp'], () => {}, () => {})
  t.after(() => { close(); return home.stop() })
  await until(() => home.heard.some(({ type }) => type === 'subscribe_entities'))
  await wait(50)
  assert.equal(home.phones.size, 0)
})
