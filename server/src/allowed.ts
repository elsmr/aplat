import type { Entity, HomeData, Part } from './home-data.ts'

/** What a page may see and change, by the short names that it uses. This is the lock: Home Assistant itself cannot limit a token. */
export type Allowed = ReadonlyMap<string, { id: string, can: readonly string[] }>
export type Order = { domain: string, service: string, service_data: Record<string, unknown>, target: { entity_id: string } }
type Known = { data: HomeData, id: string }

const numberOf = (value: unknown) => (typeof value === 'number' ? value : null)
const textOf = (value: unknown) => (typeof value === 'string' ? value : null)
const percent = (value: unknown, most: number) => (typeof value === 'number' ? Math.round(value / most * 100) : null)

const listOf = <T>(part?: Part<T>) => part?.list ?? []
/** When the oldest of these was still right, or null when all are. */
const oldSince = (...parts: (Part<unknown> | undefined)[]) => {
  const old = parts.filter((part) => part?.isOld).map((part) => part!.at.toISOString())
  return old.toSorted()[0] ?? null
}

/**
 * The kinds a page may see, each with only the fields it needs. Other attributes can hold secrets, like the address of a picture.
 * Whatever is not here is refused: locks, alarms, cameras, people, scripts and every kind that is yet to come.
 */
const SEEN: Record<string, (entity: Entity, known: Known) => object> = {
  light: ({ state, attributes }) => ({ isOn: state === 'on', level: state === 'on' ? percent(attributes.brightness, 255) ?? 100 : 0 }),
  cover: ({ state, attributes }) => ({ state, position: numberOf(attributes.current_position) }),
  climate: ({ state, attributes }) => ({ state, target: numberOf(attributes.temperature), current: numberOf(attributes.current_temperature) }),
  media_player: ({ state, attributes }) => ({ state, title: textOf(attributes.media_title), volume: percent(attributes.volume_level, 1) }),
  sensor: ({ state, attributes }) => ({ state, unit: textOf(attributes.unit_of_measurement) }),
  weather: ({ state, attributes }, { data, id }) => ({
    state, temperature: numberOf(attributes.temperature), unit: textOf(attributes.temperature_unit), 
    oldSince: oldSince(data.daily[id], data.hourly[id]), daily: listOf(data.daily[id]), hourly: listOf(data.hourly[id]),
  }),
  calendar: (_, { data, id }) => ({ oldSince: oldSince(data.events[id]), events: listOf(data.events[id]) }),
}
/** A garage door is a cover too, so a cover has to say that it is one of these. */
const SAFE_COVERS = ['awning', 'blind', 'curtain', 'shade', 'shutter']

type Change = (value: unknown) => { service: string, service_data: Record<string, unknown> } | null
/** What a page may do with a kind. Null for a value that makes no sense. */
const CHANGES: Record<string, Record<string, Change>> = {
  light: {
    switch: (value) => (typeof value === 'boolean' ? { service: value ? 'turn_on' : 'turn_off', service_data: {} } : null),
    dim: (value) => {
      if (typeof value !== 'number' || !(value >= 0 && value <= 100)) return null
      const level = Math.round(value)
      return level ? { service: 'turn_on', service_data: { brightness_pct: level } } : { service: 'turn_off', service_data: {} }
    },
  },
}

const domainOf = (id: string) => id.split('.')[0]

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}

/** Reads a list like { "kitchen.counter": { "id": "light.counter", "can": ["switch", "dim"] } }. */
export const readAllowed = (json: unknown): Allowed => {
  need(json && typeof json === 'object' && !Array.isArray(json), '"allowed" must be a list of names, each with an "id".')
  return new Map(Object.entries(json as object).map(([name, one]) => {
    const { id, can = [] } = Object(one)
    need(/^[a-z0-9][a-z0-9.-]{0,39}$/.test(name), `The name "${name}" may only have small letters, digits, dots and dashes.`)
    need(typeof id === 'string' && /^[a-z_]+\.[a-z0-9_]+$/.test(id), `"${name}" needs the "id" of one thing in Home Assistant, like light.counter.`)
    need(Object.hasOwn(SEEN, domainOf(id)), `"${name}" is not allowed: a page can never have "${domainOf(id)}".`)
    const possible = Object.keys(CHANGES[domainOf(id)] ?? {})
    need(Array.isArray(can) && can.every((what) => possible.includes(what)), `"${name}" can only have in "can": ${possible.join(', ') || 'nothing'}.`)
    return [name, { id, can: [...can] }] as const
  }))
}

const isSafe = (id: string, { attributes }: Entity) => domainOf(id) !== 'cover' || SAFE_COVERS.includes(String(attributes.device_class))

/** What a page gets to see. Things that are missing in Home Assistant or not safe are left out. */
export const viewOf = (allowed: Allowed, data: HomeData) => ({
  isAway: data.isAway,
  /** While Home Assistant is away: the last moment at which this was right. */
  at: data.isAway ? data.at?.toISOString() ?? null : null,
  things: Object.fromEntries([...allowed].flatMap(([name, { id }]) => {
    const entity = data.entities[id]
    if (!entity || !isSafe(id, entity)) return []
    const isThere = !['unavailable', 'unknown'].includes(entity.state)
    return [[name, { kind: domainOf(id), label: textOf(entity.attributes.friendly_name) ?? name, isThere, ...SEEN[domainOf(id)](entity, { data, id }) }]]
  })),
})
export type View = ReturnType<typeof viewOf>

/** Turns the wish of a page into what Home Assistant has to do, or says why not. */
export const orderFor = (allowed: Allowed, name: unknown, what: unknown, value: unknown): Order => {
  const thing = typeof name === 'string' ? allowed.get(name) : undefined
  if (!thing || typeof what !== 'string' || !thing.can.includes(what)) throw new Error('This page may not do that.')
  const domain = domainOf(thing.id)
  const change = CHANGES[domain][what](value)
  if (!change) throw new Error(`"${what}" does not know this value.`)
  return { domain, ...change, target: { entity_id: thing.id } }
}
