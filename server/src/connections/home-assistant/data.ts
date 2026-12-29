import * as v from 'valibot'
import { NAMED, maybe, read, whatFits } from '../../contract.ts'
import type { Event, Floor } from '../../things/kinds.ts'

/** `changed` is when it got this state, in seconds since 1970. What is in `attributes` depends on the thing, so whoever reads one looks at what it is. */
export type Entity = { state: string, attributes: Readonly<Record<string, unknown>>, changed?: number }
type Forecast = Readonly<Record<string, unknown>>
/** A list that arrives as a whole. `isOld` when nothing says any more that it is still right; `at` is when it was. */
export type Part<T> = { list: readonly T[], at: Date, isOld: boolean }
type Parts<T> = Readonly<Record<string, Part<T>>>
/** What we know of the home, by the ids of Home Assistant. */
export type HomeData = {
  isAway: boolean
  /** The last moment at which we knew that this was right. Null before the first time. */
  at: Date | null
  entities: Readonly<Record<string, Entity>>
  daily: Parts<Forecast>
  hourly: Parts<Forecast>
  events: Parts<Event>
  places: ReadonlyMap<string, { area: string, floor: Floor | null }>
}

export const nothingKnown: HomeData = { isAway: true, at: null, entities: {}, daily: {}, hourly: {}, events: {}, places: new Map() }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** For valibot a list is an object too. */
const noList = <const S extends v.GenericSchema>(schema: S) => v.pipe(v.unknown(), v.check((one) => !Array.isArray(one)), schema)
/** Home Assistant sends short names: `a` added, `c` changed, `r` removed, and inside those `s` state, `a` attributes and `lc` when it got this state. */
const MORE = noList(v.object({ s: maybe(v.string()), a: v.nullish(noList(NAMED), {}), lc: maybe(v.number()) }))
const LESS = noList(v.object({ a: v.nullish(whatFits(v.string()), []) }))
const CHANGES = noList(v.object({
  a: v.optional(noList(v.record(v.string(), MORE)), {}),
  c: v.optional(noList(v.record(v.string(), noList(v.object({ '+': v.optional(MORE), '-': v.optional(LESS) })))), {}),
  r: v.optional(whatFits(v.string()), []),
}))

const change = (entity: Entity, more?: v.InferOutput<typeof MORE>, less?: v.InferOutput<typeof LESS>): Entity => {
  const changed = more?.lc ?? entity.changed
  return {
    state: more?.s ?? entity.state,
    attributes: Object.fromEntries(Object.entries({ ...entity.attributes, ...more?.a }).filter(([name]) => !less?.a.includes(name))),
    ...(changed !== undefined && { changed }),
  }
}

/** All of a message, or an error: half of one would leave us with a wrong picture of the home. */
export const readEntities = (entities: HomeData['entities'], message: unknown): HomeData['entities'] => {
  const { a, c, r } = read(CHANGES, message, 'strange data')
  const added = Object.entries(a).map(([id, one]) => [id, change({ state: '', attributes: {} }, one)] as const)
  const changed = Object.entries(c).filter(([id]) => entities[id]).map(([id, one]) => [id, change(entities[id], one['+'], one['-'])] as const)
  const all = { ...entities, ...Object.fromEntries(added), ...Object.fromEntries(changed) }
  return Object.fromEntries(Object.entries(all).filter(([id]) => !r.includes(id)))
}

/** Home Assistant says null when it could not get the list: then we keep the old one, and say that it is old. */
export const readPart = <T>(parts: Parts<T>, id: string, list: unknown, read: (one: Record<string, unknown>) => T): Parts<T> => {
  if (Array.isArray(list)) return { ...parts, [id]: { list: list.filter(isObject).map(read), at: new Date(), isOld: false } }
  return parts[id] ? { ...parts, [id]: { ...parts[id], isOld: true } } : parts
}

const allOld = <T>(parts: Parts<T>): Parts<T> => Object.fromEntries(Object.entries(parts).map(([id, part]) => [id, { ...part, isOld: true }]))

/** After a new connection nothing is sure until it arrives again. */
export const makeOld = (data: HomeData): HomeData => ({ ...data, daily: allOld(data.daily), hourly: allOld(data.hourly), events: allOld(data.events) })

const TEXT = v.optional(v.fallback(v.string(), ''), '')
const EVENT = v.object({ summary: TEXT, start: TEXT, end: TEXT, location: TEXT })
/** A whole day has a date without a time as its start and end. */
export const readEvent = (one: unknown): Event => {
  const { summary, start, end, location } = read(EVENT, one)
  return { title: summary, start, end, place: location }
}
