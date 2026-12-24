/** Prints what is in a home, so that someone can choose what goes on a page. Only looks, changes nothing. */
import { readFileSync } from 'node:fs'
import { ERR_CANNOT_CONNECT, ERR_INVALID_AUTH } from 'home-assistant-js-websocket'
import type { Access } from './home.ts'
import { connectTo } from './home.ts'

/** Everything else stays out: people, trackers, locks, alarms, cameras and whatever comes later. */
const KINDS = ['light', 'cover', 'climate', 'scene', 'script', 'media_player', 'weather', 'calendar',
  'input_boolean', 'input_button', 'input_datetime', 'input_number', 'input_select', 'input_text', 'counter', 'schedule', 'timer']

type Thing = { id: string, name: string, area: string, notes: string[] }
type State = { entity_id: string, attributes: { friendly_name?: string, device_class?: string } }
type Entry = { entity_id: string, area_id: string | null, device_id: string | null, hidden_by: string | null }

export const readAccess = (file: string): Access => {
  try {
    const { url, token } = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof url === 'string' && URL.canParse(url) && typeof token === 'string' && token) return { url, token }
  } catch {}
  throw new Error(`${file} must be a file like { "url": "http://homeassistant.local:8123", "token": "..." }`)
}

const kindOf = (id: string) => id.split('.')[0]

const listHome = async (access: Access): Promise<Thing[]> => {
  const connection = await connectTo(access)
  const ask = <T>(type: string) => connection.sendMessagePromise<T>({ type })
  try {
    const [states, areas, devices, entries] = await Promise.all([
      ask<State[]>('get_states').then((all) => all.filter(({ entity_id }) => KINDS.includes(kindOf(entity_id)))),
      ask<{ area_id: string, name: string }[]>('config/area_registry/list'),
      ask<{ id: string, area_id: string | null }[]>('config/device_registry/list'),
      ask<Entry[]>('config/entity_registry/list'),
    ])
    const areaNames = new Map(areas.map(({ area_id, name }) => [area_id, name]))
    const areaOfDevice = new Map(devices.map(({ id, area_id }) => [id, area_id]))
    const entryOf = new Map(entries.map((entry) => [entry.entity_id, entry]))
    return states.map(({ entity_id: id, attributes: { friendly_name, device_class } }) => {
      const entry = entryOf.get(id)
      const area = entry?.area_id ?? areaOfDevice.get(entry?.device_id ?? '') ?? ''
      return { id, name: friendly_name ?? '', area: areaNames.get(area) ?? '', notes: [device_class ?? '', entry?.hidden_by ? 'hidden' : ''].filter(Boolean) }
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

const explain = (error: unknown) => {
  if (error === ERR_CANNOT_CONNECT) return 'Home Assistant does not answer at this address.'
  if (error === ERR_INVALID_AUTH) return 'Home Assistant refuses the token.'
  return String(Object(error).message ?? error)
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
