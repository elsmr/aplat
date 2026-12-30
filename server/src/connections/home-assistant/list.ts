/** Prints what is in a home, so that someone can choose what goes on a page. Only looks, changes nothing. */
import { readFileSync } from 'node:fs'
import * as v from 'valibot'
import { NAMED, maybe, read, readJson, whatFits } from '@elsmr/aplat-core'
import type { Connection } from 'home-assistant-js-websocket'
import { accessOf, connectTo, explain } from './follow.ts'
import type { Access } from './follow.ts'

/** Everything else stays out: people, trackers, locks, alarms, cameras and whatever comes later. */
const KINDS = ['light', 'cover', 'climate', 'fan', 'scene', 'script', 'media_player', 'weather', 'calendar',
  'input_boolean', 'input_button', 'input_datetime', 'input_number', 'input_select', 'input_text', 'counter', 'schedule', 'timer']

type Thing = { id: string, name: string, area: string, notes: string[] }
const TEXT = maybe(v.string())
export const STATES = whatFits(v.object({ entity_id: v.string(), attributes: v.optional(NAMED, {}) }))
const FLOORS = whatFits(v.object({ floor_id: v.string(), name: v.string(), level: maybe(v.number()) }))
const AREAS = whatFits(v.object({ area_id: v.string(), name: v.string(), floor_id: TEXT }))
const DEVICES = whatFits(v.object({ id: v.string(), area_id: TEXT }))
const ENTRIES = whatFits(v.object({ entity_id: v.string(), area_id: TEXT, device_id: TEXT, hidden_by: TEXT, entity_category: TEXT }))
/** What Home Assistant answers to this, as far as we read it. */
export const askFor = async <const S extends v.GenericSchema>(connection: Connection, type: string, schema: S) => read(schema, await connection.sendMessagePromise({ type }), 'Home Assistant sent something strange.')

const kindOf = (id: string) => id.split('.')[0]

/** Where every thing is, by the id of the entity. An area that it has itself goes before that of its device. An old Home Assistant has no floors. What only sets up or checks a device, like its status light, counts as hidden. */
export const placesIn = async (connection: Connection) => {
  const [floors, areas, devices, entries] = await Promise.all([
    askFor(connection, 'config/floor_registry/list', FLOORS).catch(() => []),
    askFor(connection, 'config/area_registry/list', AREAS),
    askFor(connection, 'config/device_registry/list', DEVICES),
    askFor(connection, 'config/entity_registry/list', ENTRIES),
  ])
  const floorOf = new Map(floors.map(({ floor_id, name, level }) => [floor_id, { name, level }]))
  const areaOf = new Map(areas.map(({ area_id, name, floor_id }) => [area_id, { name, floor: floorOf.get(floor_id ?? '') ?? null }]))
  const areaOfDevice = new Map(devices.map(({ id, area_id }) => [id, area_id]))
  return new Map(entries.map(({ entity_id, area_id, device_id, hidden_by, entity_category }) => {
    const { name: area = '', floor = null } = areaOf.get(area_id ?? areaOfDevice.get(device_id ?? '') ?? '') ?? {}
    return [entity_id, { area, floor, isHidden: Boolean(hidden_by || entity_category) }]
  }))
}

const listHome = async (access: Access): Promise<Thing[]> => {
  const connection = await connectTo(access)
  try {
    const [states, places] = await Promise.all([askFor(connection, 'get_states', STATES), placesIn(connection)])
    return states.filter(({ entity_id }) => KINDS.includes(kindOf(entity_id))).map(({ entity_id: id, attributes }) => {
      const { friendly_name, device_class } = read(v.object({ friendly_name: TEXT, device_class: TEXT }), attributes)
      const { area = '', isHidden = false } = places.get(id) ?? {}
      return { id, name: friendly_name ?? '', area, notes: [device_class ?? '', isHidden ? 'hidden' : ''].filter(Boolean) }
    })
  } finally {
    connection.close()
  }
}

export const describe = (things: readonly Thing[]) => {
  const part = (title: string, lines: string[]) => (lines.length ? [`${title}\n${lines.toSorted().map((line) => `  ${line}\n`).join('')}`] : [])
  const line = ({ id, name, area, notes }: Thing) => `${[area || '(no area)', name || '(no name)', id].join(' | ')}${notes.length ? ` (${notes.join(', ')})` : ''}`
  return [
    ...part('areas', [...new Set(things.map(({ area }) => area).filter(Boolean))]),
    ...KINDS.flatMap((kind) => part(kind, things.filter(({ id }) => kindOf(id) === kind).map(line))),
  ].join('\n')
}

/** The file holds a secret, so problems with it never show what is in it. */
const readAccess = (file: string) => {
  try {
    return accessOf(readJson(v.unknown(), readFileSync(file, 'utf8')))
  } catch {
    throw new Error(`${file} must be a file like { "url": "http://homeassistant.local:8123", "token": "..." }`)
  }
}

if (import.meta.main) {
  try {
    const file = process.argv[2]
    if (!file) throw new Error('Say where the address and token are: pnpm home <file>')
    console.log(describe(await listHome(readAccess(file))))
  } catch (error) {
    console.error(explain(error))
    process.exitCode = 1
  }
}
