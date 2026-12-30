import { setTimeout as wait } from 'node:timers/promises'
import * as v from 'valibot'
import { LOOSELY, readOr } from '@elsmr/aplat-core'
import type { Sensed, SignIn } from '../../things/connection.ts'
import { reasonOf } from './follow.ts'
import { phoneOf } from './phones.ts'
import type { Phone, Phones } from './phones.ts'

const EVERY = 10_000
const LONGEST_PAUSE = 60_000
/** After so many the owner removed the device. While Home Assistant starts it does not know its phones either, for some minutes. */
const REFUSALS = 12
/** Home Assistant shows this as "Unavailable". */
const AWAY = 'unavailable'

type State = number | boolean | string
type Sensor = { type: 'sensor' | 'binary_sensor', unique_id: string, more: Readonly<Record<string, string | null>>, of: (sensed: Sensed) => number | boolean | null }

/** What is in the case is no measurement of the room, so until someone compared it, it has a name that says so. After that it is the same sensor with another name. */
const airSensors = (isRoom: boolean): readonly Sensor[] => {
  const more = { state_class: 'measurement', entity_category: isRoom ? null : 'diagnostic' }
  const of = (what: 'celsius' | 'humidity') => ({ air }: Sensed) => (air?.isRoom === isRoom ? air[what] : null)
  return [
    { type: 'sensor', unique_id: 'temperature', more: { ...more, name: isRoom ? 'Temperature' : 'Device temperature', device_class: 'temperature', unit_of_measurement: '°C' }, of: of('celsius') },
    { type: 'sensor', unique_id: 'humidity', more: { ...more, name: isRoom ? 'Humidity' : 'Device humidity', device_class: 'humidity', unit_of_measurement: '%' }, of: of('humidity') },
  ]
}
const SENSORS: readonly Sensor[] = [
  ...airSensors(false), ...airSensors(true),
  { type: 'sensor', unique_id: 'battery', more: { name: 'Battery', device_class: 'battery', unit_of_measurement: '%', state_class: 'measurement', entity_category: 'diagnostic' }, of: ({ percent }) => percent },
  { type: 'binary_sensor', unique_id: 'connection', more: { name: 'Connection', device_class: 'connectivity', entity_category: 'diagnostic' }, of: ({ isOnline }) => isOnline },
]

/** What each sensor has to be now. One that never had a value is not there: a screen without a battery has no sensor for it. */
export const statesOf = (sensed: Sensed): ReadonlyMap<Sensor, State> => new Map(SENSORS.flatMap((sensor) => {
  const state = sensor.of(sensed)
  if (state === null) return []
  return [[sensor, sensed.isOnline || sensor.unique_id === 'connection' ? state : AWAY]]
}))

/** Home Assistant says "all right" to an id that it does not know, so only what is in the answer counts. */
const DONE = v.object({ success: v.literal(true) })
const isDone = (answer: unknown) => v.is(DONE, answer)
class Unknown extends Error {}

/**
 * Keeps the sensors of every screen in Home Assistant as they are here, until `signal`. They belong to the device that the screen is
 * there as a phone. After a restart Home Assistant has their last values by itself. `read` gives null while nothing is known of a screen.
 */
export const tellSensors = (phones: Phones, screens: SignIn['screens'], read: (id: string) => Sensed | null, say: (text: string) => void, signal: AbortSignal, every = EVERY) => {
  type Told = { hook: string | null, states: ReadonlyMap<Sensor, State> }

  const tell = async (phone: Phone, before: Told, sensed: Sensed): Promise<Told> => {
    const hook = await phones.hookOf(phone)
    const told = hook === before.hook ? before.states : new Map<Sensor, State>()
    const states = statesOf(sensed)
    const send = async (type: string, data: unknown) => (await phones.say(phone.id, type, data)).text().then((text) => readOr(v.unknown(), text, null))
    /** Without `icon: null` each of them would look like a phone. */
    const bodyOf = ([{ type, unique_id }, state]: [Sensor, State]) => ({ type, unique_id, state, icon: null })
    for (const one of [...states].filter(([sensor]) => !told.has(sensor))) {
      if (!isDone(await send('register_sensor', { ...bodyOf(one), ...one[0].more }))) throw new Unknown('Home Assistant does not know this screen.')
    }
    const changed = [...states].filter(([sensor, state]) => told.has(sensor) && told.get(sensor) !== state)
    const answer = changed.length ? await send('update_sensor_states', changed.map(bodyOf)) : null
    if (!changed.every(([{ unique_id: id }]) => isDone(v.parse(LOOSELY, answer)[id]))) throw new Unknown('Home Assistant does not know this sensor.')
    const others = [...told].filter(([{ unique_id: id }]) => ![...states.keys()].some((sensor) => sensor.unique_id === id))
    return { hook, states: new Map([...others, ...states]) }
  }

  const follow = async (phone: Phone, id: string) => {
    const nothing: Told = { hook: null, states: new Map() }
    let told = nothing
    let failures = 0
    let refusals = 0
    while (!signal.aborted) {
      await wait(failures ? Math.min(every * 2 ** failures, every * LONGEST_PAUSE / EVERY) : every, null, { signal }).catch(() => {})
      const sensed = signal.aborted ? null : read(id)
      if (!sensed) continue
      try {
        told = await tell(phone, told, sensed)
        failures = 0
        refusals = 0
      } catch (error) {
        if (signal.aborted) return
        if (failures++ === 0) say(`No sensors for "${phone.name}" yet: ${reasonOf(error)}`)
        told = nothing
        refusals = error instanceof Unknown ? refusals + 1 : refusals
        if (refusals < REFUSALS) continue
        refusals = 0
        await phones.forget(phone.id).catch(() => {})
      }
    }
  }
  for (const screen of screens) void follow(phoneOf(screen), screen.id)
}
