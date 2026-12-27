import type { Event, Floor } from '../../things/kinds.ts'

/** `changed` is when it got this state, in seconds since 1970. */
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

/** All in order, or an error: half a message would leave us with a wrong picture of the home. */
const objectsIn = (value: unknown = {}): [string, Record<string, unknown>][] => {
  const entries = isObject(value) ? Object.entries(value) : []
  if (!isObject(value) || !entries.every((entry): entry is [string, Record<string, unknown>] => isObject(entry[1]))) throw new Error('strange data')
  return entries as [string, Record<string, unknown>][]
}

const change = (entity: Entity, more: Record<string, unknown>, less: Record<string, unknown>): Entity => {
  const [added, removed] = [more.a ?? {}, less.a ?? []]
  const changed = typeof more.lc === 'number' ? more.lc : entity.changed
  if (!isObject(added) || !Array.isArray(removed)) throw new Error('strange data')
  return {
    state: typeof more.s === 'string' ? more.s : entity.state,
    attributes: Object.fromEntries(Object.entries({ ...entity.attributes, ...added }).filter(([name]) => !removed.includes(name))),
    ...(changed !== undefined && { changed }),
  }
}

/** Home Assistant sends short names: `a` added, `c` changed, `r` removed, and inside those `s` state and `a` attributes. */
export const readEntities = (entities: HomeData['entities'], message: unknown): HomeData['entities'] => {
  if (!isObject(message)) throw new Error('strange data')
  const { a, c, r = [] } = message
  if (!Array.isArray(r)) throw new Error('strange data')
  const added = objectsIn(a).map(([id, one]) => [id, change({ state: '', attributes: {} }, one, {})] as const)
  const changed = objectsIn(c).filter(([id]) => entities[id]).map(([id, one]) => {
    const parts = new Map(objectsIn(one))
    return [id, change(entities[id], parts.get('+') ?? {}, parts.get('-') ?? {})] as const
  })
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

const textOf = (value: unknown) => (typeof value === 'string' ? value : '')

/** A whole day has a date without a time as its start and end. */
export const readEvent = ({ summary, start, end, location }: Record<string, unknown>): Event =>
  ({ title: textOf(summary), start: textOf(start), end: textOf(end), place: textOf(location) })
