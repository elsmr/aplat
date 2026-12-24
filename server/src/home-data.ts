export type Entity = { state: string, attributes: Readonly<Record<string, unknown>> }
export type Forecast = Readonly<Record<string, unknown>>
export type Event = { title: string, start: string, end: string, place: string }
/** What we know of the home, by the ids of Home Assistant. */
export type HomeData = {
  isAway: boolean
  /** The last moment at which we knew that this was right. Null before the first time. */
  at: Date | null
  entities: Readonly<Record<string, Entity>>
  daily: Readonly<Record<string, readonly Forecast[]>>
  hourly: Readonly<Record<string, readonly Forecast[]>>
  events: Readonly<Record<string, readonly Event[]>>
}

/** Home Assistant sends short names: `a` added, `c` changed, `r` removed, and inside those `s` state and `a` attributes. */
type Short = { s?: string, a?: Record<string, unknown> }
export type EntitiesMessage = {
  a?: Record<string, Short>
  c?: Record<string, { '+'?: Short, '-'?: { a?: string[] } }>
  r?: string[]
}

export const nothingKnown: HomeData = { isAway: true, at: null, entities: {}, daily: {}, hourly: {}, events: {} }

const change = (entity: Entity, { '+': more = {}, '-': less = {} }: { '+'?: Short, '-'?: { a?: string[] } }): Entity => ({
  state: more.s ?? entity.state,
  attributes: Object.fromEntries(Object.entries({ ...entity.attributes, ...more.a }).filter(([name]) => !less.a?.includes(name))),
})

export const readEntities = (entities: HomeData['entities'], { a = {}, c = {}, r = [] }: EntitiesMessage): HomeData['entities'] => {
  const added = Object.entries(a).map(([id, { s = '', a: attributes = {} }]) => [id, { state: s, attributes }] as const)
  const changed = Object.entries(c).filter(([id]) => entities[id]).map(([id, one]) => [id, change(entities[id], one)] as const)
  const all = { ...entities, ...Object.fromEntries(added), ...Object.fromEntries(changed) }
  return Object.fromEntries(Object.entries(all).filter(([id]) => !r.includes(id)))
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : '')

/** A whole day has a date without a time as its start and end. */
export const readEvents = (events: readonly Record<string, unknown>[]): Event[] =>
  events.map(({ summary, start, end, location }) => ({ title: textOf(summary), start: textOf(start), end: textOf(end), place: textOf(location) }))
