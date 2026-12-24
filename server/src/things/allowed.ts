import { ACTIONS } from './kinds.ts'
import type { Kind, News, Source } from './kinds.ts'

/** What a page may see and change, by the short names that it uses. This is the lock: a source often cannot limit what we may do. */
export type Allowed = ReadonlyMap<string, { from: string, id: string, kind: Kind, can: readonly string[] }>
export type Wish = { from: string, id: string, action: string, value: boolean | number, canSkip: boolean }

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}

/** Reads a list like { "kitchen.counter": { "from": "home", "id": "light.counter", "can": ["switch", "dim"] } }. */
export const readAllowed = (json: unknown, connections: ReadonlyMap<string, { source: Source }>): Allowed => {
  need(json && typeof json === 'object' && !Array.isArray(json), '"things" must be a list of names, each with "from" and "id".')
  return new Map(Object.entries(json as object).map(([name, one]) => {
    const { from, id, can = [] } = Object(one)
    need(/^[a-z0-9][a-z0-9.-]{0,39}$/.test(name), `The name "${name}" may only have small letters, digits, dots and dashes.`)
    const source = connections.get(from)?.source
    if (!source) throw new Error(`"${name}" needs "from": the name of one of the "connections".`)
    need(typeof id === 'string' && id, `"${name}" needs the "id" of one thing in "${from}".`)
    const kind = source.kindOf(id)
    if (!kind) throw new Error(`"${name}" is not allowed: a page can never have "${id}" from ${source.kind}.`)
    const possible = Object.keys(ACTIONS[kind])
    need(Array.isArray(can) && can.every((what) => possible.includes(what)), `"${name}" can only have in "can": ${possible.join(', ') || 'nothing'}.`)
    return [name, { from, id, kind, can: [...can] }] as const
  }))
}

/** The earliest moment, or null when there is none. */
const earliest = (...moments: (string | null)[]) => moments.filter((one) => one !== null).toSorted()[0] ?? null

/** What a page gets to see. Things that their source does not have are left out. */
export const viewOf = (allowed: Allowed, news: ReadonlyMap<string, News>) => ({
  things: Object.fromEntries([...allowed].flatMap(([name, { from, id, kind }]) => {
    const { isAway, at, things } = news.get(from) ?? { isAway: true, at: null, things: {} }
    const thing = things[id]
    if (thing?.kind !== kind) return []
    const awaySince = isAway ? (at ?? new Date(0)).toISOString() : null
    return [[name, { ...thing, label: thing.label ?? name, oldSince: earliest(awaySince, thing.oldSince) }]]
  })),
})
export type View = ReturnType<typeof viewOf>

/** Turns what a page asks into what a connection has to do, or says why not. */
export const wishFor = (allowed: Allowed, name: unknown, action: unknown, value: unknown): Wish => {
  const thing = typeof name === 'string' ? allowed.get(name) : undefined
  if (!thing || typeof action !== 'string' || !thing.can.includes(action)) throw new Error('This page may not do that.')
  const { read, canSkip } = ACTIONS[thing.kind][action]
  const checked = read(value)
  if (checked === null) throw new Error(`"${action}" does not know this value.`)
  return { from: thing.from, id: thing.id, action, value: checked, canSkip }
}
