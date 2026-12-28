/** Prints what is in a home, so that someone can choose what goes on a page. Only looks, changes nothing. */
import { readFileSync } from 'node:fs'
import type { Connection } from 'home-assistant-js-websocket'
import { accessOf, connectTo, explain } from './follow.ts'
import type { Access } from './follow.ts'

/** Everything else stays out: people, trackers, locks, alarms, cameras and whatever comes later. */
const KINDS = ['light', 'cover', 'climate', 'fan', 'scene', 'script', 'media_player', 'weather', 'calendar',
  'input_boolean', 'input_button', 'input_datetime', 'input_number', 'input_select', 'input_text', 'counter', 'schedule', 'timer']

type Thing = { id: string, name: string, area: string, notes: string[] }
type State = { entity_id: string, attributes: { friendly_name?: string, device_class?: string } }
type Entry = { entity_id: string, area_id: string | null, device_id: string | null, hidden_by: string | null, entity_category?: string | null }

const kindOf = (id: string) => id.split('.')[0]

/** Where every thing is, by the id of the entity. An area that it has itself goes before that of its device. An old Home Assistant has no floors. What only sets up or checks a device, like its status light, counts as hidden. */
export const placesIn = async (connection: Connection) => {
  const ask = <T>(type: string) => connection.sendMessagePromise<T>({ type })
  const [floors, areas, devices, entries] = await Promise.all([
    ask<{ floor_id: string, name: string, level: number | null }[]>('config/floor_registry/list').catch(() => []),
    ask<{ area_id: string, name: string, floor_id?: string | null }[]>('config/area_registry/list'),
    ask<{ id: string, area_id: string | null }[]>('config/device_registry/list'),
    ask<Entry[]>('config/entity_registry/list'),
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
    const [states, places] = await Promise.all([connection.sendMessagePromise<State[]>({ type: 'get_states' }), placesIn(connection)])
    return states.filter(({ entity_id }) => KINDS.includes(kindOf(entity_id))).map(({ entity_id: id, attributes: { friendly_name, device_class } }) => {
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
    return accessOf(JSON.parse(readFileSync(file, 'utf8')))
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
