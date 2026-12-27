import { WORDS } from '../../things/kinds.ts'
import type { Event, Forecast, Kind, Thing } from '../../things/kinds.ts'
import type { Entity, HomeData, Part } from './data.ts'

export type Order = { domain: string, service: string, service_data: Record<string, unknown>, target: { entity_id: string } }

type HomeKind = Exclude<Kind, 'list' | 'meals'>

/**
 * The domains a page may see. Whatever is not here is refused: locks, alarms, cameras, people, scripts and every domain that is yet to come.
 */
const KINDS: ReadonlyMap<string, HomeKind> = new Map([
  ['light', 'light'], ['cover', 'cover'], ['climate', 'climate'], ['media_player', 'media'], ['sensor', 'sensor'], ['weather', 'weather'], ['calendar', 'calendar'],
  ['scene', 'scene'],
])
/** A garage door is a cover too, so a cover has to say that it is one of these. */
const SAFE_COVERS = ['awning', 'blind', 'curtain', 'shade', 'shutter']

const domainOf = (id: string) => id.split('.')[0]
export const kindOf = (id: string): HomeKind | null => (/^[a-z_]+\.[a-z0-9_]+$/.test(id) ? KINDS.get(domainOf(id)) ?? null : null)
export const isSafe = (id: string, { device_class: type }: Entity['attributes']) => kindOf(id) !== 'cover' || SAFE_COVERS.includes(String(type))

const numberOf = (value: unknown) => (typeof value === 'number' ? value : null)
export const textOf = (value: unknown) => (typeof value === 'string' ? value : null)
const percent = (value: unknown, most: number) => (typeof value === 'number' ? Math.round(value / most * 100) : null)
const wordOf = <T extends string>(words: readonly T[], value: unknown) => words.find((word) => word === value) ?? null

/** How to get from the units that a home can choose to ours. */
const UNITS: ReadonlyMap<unknown, (value: number) => number> = new Map([
  ['°C', (value) => value], ['°F', (value) => (value - 32) / 1.8],
  ['mm', (value) => value], ['in', (value) => value * 25.4],
  ['km/h', (value) => value], ['m/s', (value) => value * 3.6], ['mph', (value) => value * 1.609344], ['kn', (value) => value * 1.852], ['ft/s', (value) => value * 1.09728],
])
/** Null for a unit that we do not know: better nothing than something wrong. */
const measure = (value: unknown, unit: unknown) => {
  const convert = UNITS.get(unit)
  return typeof value === 'number' && convert ? Math.round(convert(value) * 10) / 10 : null
}

const forecastOf = (units: Entity['attributes']) => (one: Readonly<Record<string, unknown>>): Forecast => ({
  datetime: textOf(one.datetime) ?? '',
  condition: wordOf(WORDS.weather, one.condition),
  temperature: measure(one.temperature, units.temperature_unit),
  templow: measure(one.templow, units.temperature_unit),
  precipitation: measure(one.precipitation, units.precipitation_unit),
  precipitation_probability: numberOf(one.precipitation_probability),
  wind_speed: measure(one.wind_speed, units.wind_speed_unit),
  wind_bearing: numberOf(one.wind_bearing),
  humidity: numberOf(one.humidity),
})

const listOf = <T>(part?: Part<T>) => part?.list ?? []
/** When the oldest of these was still right, or null when all are. */
const oldSince = (...parts: (Part<unknown> | undefined)[]) =>
  parts.filter((part) => part?.isOld).map((part) => part!.at.toISOString()).toSorted()[0] ?? null

/** Home Assistant says for every lamp how it can shine. One that does not say so may be dimmed: that does no harm. */
const isDimmable = ({ supported_color_modes: modes }: Entity['attributes']) => !Array.isArray(modes) || modes.some((mode) => mode !== 'onoff')
const membersOf = ({ entity_id: ids }: Entity['attributes']) => (Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && kindOf(id) === 'light') : null)

/** Only the fields that a page needs. Other attributes can hold secrets, like the address of a picture. */
const thingOf = (id: string, kind: HomeKind, { state, attributes }: Entity, data: HomeData): Thing => {
  const isThere = !['unavailable', 'unknown'].includes(state)
  const common = { label: textOf(attributes.friendly_name), isThere, oldSince: null }
  switch (kind) {
    case 'light': return {
      kind, ...common, isOn: state === 'on', level: state === 'on' ? percent(attributes.brightness, 255) ?? 100 : 0, isDimmable: isDimmable(attributes),
      area: data.places.get(id)?.area || null, floor: data.places.get(id)?.floor ?? null, members: membersOf(attributes), others: 0,
    }
    case 'cover': return { kind, ...common, state: wordOf(WORDS.cover, state), position: numberOf(attributes.current_position) }
    case 'climate': return { kind, ...common, state: wordOf(WORDS.climate, state), target: numberOf(attributes.temperature), current: numberOf(attributes.current_temperature) }
    case 'media': return { kind, ...common, state: wordOf(WORDS.media, state), title: textOf(attributes.media_title), volume: percent(attributes.volume_level, 1) }
    case 'sensor': return { kind, ...common, state: !isThere ? null : state.trim() && Number.isFinite(Number(state)) ? Number(state) : state, unit: textOf(attributes.unit_of_measurement) }
    case 'weather': return {
      kind, ...common, oldSince: oldSince(data.daily[id], data.hourly[id]),
      state: wordOf(WORDS.weather, state), temperature: measure(attributes.temperature, attributes.temperature_unit), unit: '°C',
      daily: listOf(data.daily[id]).map(forecastOf(attributes)), hourly: listOf(data.hourly[id]).map(forecastOf(attributes)),
    }
    /** A scene that was never started is "unknown". */
    case 'scene': return { kind, ...common, isThere: state !== 'unavailable', startedAt: isThere ? state : null }
    case 'calendar': return { kind, ...common, oldSince: oldSince(data.events[id]), events: listOf<Event>(data.events[id]) }
  }
}

/** Things that are missing in Home Assistant or not safe are left out. */
export const thingsOf = (wanted: readonly string[], data: HomeData): Record<string, Thing> =>
  Object.fromEntries(wanted.flatMap((id) => {
    const [entity, kind] = [data.entities[id], kindOf(id)]
    return entity && kind && isSafe(id, entity.attributes) ? [[id, thingOf(id, kind, entity, data)]] : []
  }))

/** The only orders that Home Assistant ever gets from us. */
export const orderFor = (id: string, action: string, value: unknown): Order => {
  const target = { entity_id: id }
  const domain = 'light'
  if (kindOf(id) === 'light' && action === 'switch' && typeof value === 'boolean') return { domain, service: value ? 'turn_on' : 'turn_off', service_data: {}, target }
  if (kindOf(id) === 'light' && action === 'dim' && value === 0) return { domain, service: 'turn_off', service_data: {}, target }
  if (kindOf(id) === 'light' && action === 'dim' && typeof value === 'number') return { domain, service: 'turn_on', service_data: { brightness_pct: value }, target }
  if (kindOf(id) === 'scene' && action === 'start') return { domain: 'scene', service: 'turn_on', service_data: {}, target }
  throw new Error(`Home Assistant cannot do "${action}" with this.`)
}
