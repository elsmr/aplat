import { WORDS } from '../../things/kinds.ts'
import type { Event, Forecast, Kind, Thing } from '../../things/kinds.ts'
import type { Entity, HomeData, Part } from './data.ts'

export type Order = { domain: string, service: string, service_data: Record<string, unknown>, target: { entity_id: string } }

type HomeKind = Exclude<Kind, 'list' | 'meals'>

/**
 * The domains a page may see. Whatever is not here is refused: locks, alarms, cameras, people, scripts and every domain that is yet to come.
 */
export const KINDS: ReadonlyMap<string, HomeKind> = new Map([
  ['light', 'light'], ['cover', 'cover'], ['climate', 'climate'], ['fan', 'fan'], ['media_player', 'media'], ['sensor', 'sensor'], ['weather', 'weather'], ['calendar', 'calendar'],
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

/** What this one calls each of our words, like "Comfort temperature" for `comfort`. */
const presetsOf = <T extends string>(words: readonly T[], { preset_modes: names }: Entity['attributes']): ReadonlyMap<T, string> => new Map(words.flatMap((word) => {
  const name = Array.isArray(names) ? names.find((one) => typeof one === 'string' && one.toLowerCase().startsWith(word)) : undefined
  return name === undefined ? [] : [[word, name] as const]
}))
const isOnPreset = ({ preset_mode: now }: Entity['attributes']) => ([, name]: readonly [string, string]) => name === now

/** A thermostat that heats and cools has no `temperature` but two, and heats up to the lower one. */
const hasRange = ({ temperature, target_temp_low: low }: Entity['attributes']) => typeof temperature !== 'number' && typeof low === 'number'
const heatingOf = (state: string, attributes: Entity['attributes']) => {
  const presets = presetsOf(['comfort', 'eco'], attributes)
  const hasAuto = Array.isArray(attributes.hvac_modes) && attributes.hvac_modes.includes('auto')
  return {
    target: numberOf(hasRange(attributes) ? attributes.target_temp_low : attributes.temperature),
    mode: state === 'auto' ? 'auto' as const : [...presets].find(isOnPreset(attributes))?.[0] ?? null,
    modes: [...(hasAuto ? ['auto' as const] : []), ...presets.keys()],
  }
}

/** Four are enough to choose from, but a fan that has only a few of its own would answer with another one. */
const speedsOf = ({ supported_features: features, percentage_step: step }: Entity['attributes']): readonly number[] => {
  if (typeof features !== 'number' || !(features & 1)) return []
  const own = typeof step === 'number' && step >= 20 ? Math.round(100 / step) : 4
  return Array.from({ length: own }, (_, i) => Math.floor((i + 1) * 100 / own))
}
/** PyLoxone gives every ventilation the same names, sends them as `setMode`, and a Miniserver has no such command for one. */
const hasRealPresets = ({ platform }: Entity['attributes']) => platform !== 'loxone'

/** The bits in which Home Assistant says what a media player can do. */
const FEATURES = { pause: 1, volume: 4, next: 32, on: 128, off: 256, volume_up: 1024, volume_down: 1024, play: 16384 }
const doneBy = (features: number) => Object.entries(FEATURES).filter(([, bit]) => features & bit).map(([what]) => what)

/** Only the fields that a page needs. Other attributes can hold secrets, like the address of a picture. */
const thingOf = (id: string, kind: HomeKind, { state, attributes }: Entity, data: HomeData): Thing => {
  const isThere = !['unavailable', 'unknown'].includes(state)
  const place = data.places.get(id)
  const common = { label: textOf(attributes.friendly_name), isThere, oldSince: null, area: place?.area || null, floor: place?.floor ?? null }
  switch (kind) {
    case 'light': return {
      kind, ...common, isOn: state === 'on', level: state === 'on' ? percent(attributes.brightness, 255) ?? 100 : 0, isDimmable: isDimmable(attributes),
      members: membersOf(attributes), others: 0,
    }
    case 'cover': return { kind, ...common, state: wordOf(WORDS.cover, state), position: numberOf(attributes.current_position) }
    case 'climate': return { kind, ...common, state: wordOf(WORDS.climate, state), current: numberOf(attributes.current_temperature), ...heatingOf(state, attributes) }
    case 'fan': {
      const presets = hasRealPresets(attributes) ? presetsOf(WORDS.fan, attributes) : new Map()
      const speeds = speedsOf(attributes)
      return {
        kind, ...common, isOn: state === 'on', mode: [...presets].find(isOnPreset(attributes))?.[0] ?? null, modes: [...presets.keys()],
        speed: speeds.length ? state === 'on' ? percent(attributes.percentage, 100) : 0 : null, speeds,
      }
    }
    case 'media': return { kind, ...common, state: wordOf(WORDS.media, state), title: textOf(attributes.media_title), volume: percent(attributes.volume_level, 1), isTv: attributes.device_class === 'tv', ...(typeof attributes.supported_features === 'number' && { does: doneBy(attributes.supported_features) }) }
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

type Say = (value: unknown, now: Entity['attributes']) => readonly [service: string, data?: Record<string, unknown>] | null
const setPreset = (name: string | undefined): ReturnType<Say> => (name === undefined ? null : ['set_preset_mode', { preset_mode: name }])

/** The only orders that things ever give to Home Assistant, by kind and action. Null for a value that makes no sense. */
const ORDERS: Readonly<Partial<Record<HomeKind, Readonly<Record<string, Say>>>>> = {
  light: {
    switch: (value) => (typeof value === 'boolean' ? [value ? 'turn_on' : 'turn_off'] : null),
    dim: (value) => (typeof value !== 'number' ? null : value === 0 ? ['turn_off'] : ['turn_on', { brightness_pct: value }]),
  },
  scene: { start: () => ['turn_on'] },
  climate: {
    set: (value, now) => (typeof value !== 'number' ? null
      : ['set_temperature', hasRange(now) ? { target_temp_low: value, target_temp_high: Math.max(value, numberOf(now.target_temp_high) ?? value) } : { temperature: value }]),
    mode: (value, now) => (value === 'auto' ? ['set_hvac_mode', { hvac_mode: 'auto' }] : setPreset(presetsOf(['comfort', 'eco'], now).get(value as 'eco'))),
  },
  fan: {
    mode: (value, now) => setPreset(presetsOf(WORDS.fan, now).get(value as 'auto')),
    speed: (value) => (typeof value === 'number' ? ['set_percentage', { percentage: value }] : null),
  },
  media: {
    on: () => ['turn_on'], off: () => ['turn_off'], play: () => ['media_play'], pause: () => ['media_pause'], next: () => ['media_next_track'],
    volume: (value) => (typeof value === 'number' ? ['volume_set', { volume_level: value / 100 }] : null),
    volume_up: () => ['volume_up'], volume_down: () => ['volume_down'],
  },
}

/** `now` are the attributes that it has now. */
export const orderFor = (id: string, action: string, value: unknown, now: Entity['attributes'] = {}): Order => {
  const orders = ORDERS[kindOf(id) ?? 'sensor'] ?? {}
  const order = Object.hasOwn(orders, action) ? orders[action](value, now) : null
  if (!order) throw new Error(`Home Assistant cannot do "${action}" with this.`)
  const [service, service_data = {}] = order
  return { domain: domainOf(id), service, service_data, target: { entity_id: id } }
}
