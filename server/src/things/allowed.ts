import * as v from 'valibot'
import { read } from '@elsmr/aplat-core'
import { ACTIONS, QUESTIONS, isMany, nameOfMany, rightsOf } from '@elsmr/aplat-kit'
import type { Kind, ManyKind, Value } from '@elsmr/aplat-kit'
import type { Need } from '@elsmr/aplat-dashboard'
import type { News, Offered, Source } from './connection.ts'

/** What a page may see and change, by the short names that it uses. This is the lock: a source often cannot limit what we may do. */
export type Allowed = ReadonlyMap<string, One>
type One = { from: string, id: string, kind: Kind, can: readonly string[] }
export type Wish = { from: string, id: string, action: string, value: Value, canSkip: boolean }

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
    const possible = rightsOf(kind)
    need(Array.isArray(can) && can.every((what) => possible.includes(what)), `"${name}" can only have in "can": ${possible.join(', ') || 'nothing'}.`)
    return [name, { from, id, kind, can: [...can] }] as const
  }))
}

export type Found = { from: string, id: string, kind: ManyKind }
/** What the connections have of the kinds that some page wants all of. */
export const foundIn = (offered: ReadonlyMap<string, readonly Offered[]>, kinds: ReadonlySet<ManyKind>): readonly Found[] =>
  [...offered].flatMap(([from, all]) => all.flatMap(({ id, kind }) => (isMany(kind) && kinds.has(kind) ? [{ from, id, kind }] : [])))
/** The kinds that a dashboard wants all of. */
export const manyIn = (needs: Readonly<Record<string, Need>>): readonly ManyKind[] => Object.values(needs).flatMap((need) => (need.many ? [need.kind] : []))

/** What the owner chose for one need of a dashboard: the thing, and what the dashboard may do with it. */
export type Right = { thing: string, can: readonly string[] }
/** A need with what it got, and why it is not more. */
type Met = { name: string, ask?: string, kind: Kind, can: readonly string[], optional: boolean, many?: true, thing: string | null, problem: string | null, given: One | null }

/**
 * What a dashboard gets for its needs, by its own names. It never gets more than it asks for, than the owner gave it, or than the thing allows.
 * So a dashboard that starts to ask for more has to wait for the owner. A need for `many` gets all of its kind that was `found`, each
 * under a name like "lights/house/light.counter", except what has a name of its own already.
 */
export const connect = (needs: Readonly<Record<string, Need>>, rights: ReadonlyMap<string, Right>, allowed: Allowed, found: readonly Found[] = []) => {
  const all = Object.entries(needs).map(([name, { kind, can, optional, ask, many = false }]): Met => {
    const said = { name, ...(ask && { ask }) }
    if (many) return { ...said, kind, can, optional, many, thing: null, problem: null, given: null }
    const right = rights.get(name)
    const thing = allowed.get(right?.thing ?? '')
    const [forbidden, waiting] = [thing, right].map((one) => can.filter((what) => !one?.can.includes(what)))
    const problem = !thing ? (optional ? null : 'Not connected to a thing.')
      : thing.kind !== kind ? `Connected to a ${thing.kind}, but this must be a ${kind}.`
      : forbidden.length ? `The thing does not allow: ${forbidden.join(', ')}.`
      : waiting.length ? `Waits for you to allow: ${waiting.join(', ')}.` : null
    const given = can.filter((what) => thing?.can.includes(what) && right?.can.includes(what))
    return { ...said, kind, can, optional, thing: right?.thing ?? null, problem, given: thing?.kind === kind ? { ...thing, can: given } : null }
  })
  const named = all.flatMap(({ name, given }) => (given ? [[name, given] as const] : []))
  const isNamed = (one: Found) => named.some(([, { from, id }]) => from === one.from && id === one.id)
  const others = found.filter((one) => !isNamed(one))
  const every = all.filter((one) => 'many' in one).flatMap(({ name, kind, can }) => others.filter((one) => one.kind === kind).map(({ from, id }) => [nameOfMany(name, { from, id }), { from, id, kind, can }] as const))
  return {
    allowed: new Map([...named, ...every]) as Allowed,
    needs: all.map(({ given, ...need }) => need),
  }
}

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).toSorted().join(' ')

/** The thing that clearly fits a need: the only one of its kind with the same words in its short name or label. Only to propose it, the owner decides. */
export const suggestionFor = ({ name, kind }: { name: string, kind: Kind }, things: readonly { name: string, kind: Kind, label: string }[]) => {
  const fitting = things.filter((one) => one.kind === kind && [one.name, one.label].some((text) => wordsOf(text) === wordsOf(name)))
  return fitting.length === 1 ? fitting[0].name : null
}

/** The earliest moment, or null when there is none. */
const earliest = (...moments: (string | null)[]) => moments.filter((one) => one !== null).toSorted()[0] ?? null

/** What a page gets to see. Things that their source does not have are left out. `can` is what works now: no actions while nothing may change. */
export const viewOf = (allowed: Allowed, news: ReadonlyMap<string, News>, mayChange: boolean) => ({
  things: Object.fromEntries([...allowed].flatMap(([name, { from, id, kind, can }], _, all) => {
    const { isAway, at, things } = news.get(from) ?? { isAway: true, at: null, things: {} }
    const thing = things[id]
    if (thing?.kind !== kind) return []
    const members = thing.kind === 'light' && thing.members?.flatMap((member) => all.find(([, one]) => one.from === from && one.id === member)?.[0] ?? [])
    const named = members && { members, others: thing.members!.length - members.length }
    const awaySince = isAway ? (at ?? new Date(0)).toISOString() : null
    return [[name, { area: null, floor: null, ...thing, ...named, label: thing.label ?? name, can: can.filter((what) => mayChange || !ACTIONS[kind][what]), oldSince: earliest(awaySince, thing.oldSince) }]]
  })),
})
export type View = ReturnType<typeof viewOf>

const NOT_ALLOWED = 'This page may not do that.'
const allowedFor = (allowed: Allowed, name: unknown, what: unknown) => {
  const thing = typeof name === 'string' ? allowed.get(name) : undefined
  if (!thing || typeof what !== 'string' || !thing.can.includes(what)) throw new Error(NOT_ALLOWED)
  return { ...thing, what }
}

const valueFor = <T>(schema: v.GenericSchema<unknown, T>, what: string, value: unknown) => read(schema, value, `"${what}" does not know this value.`)

/** Turns what a page wants into what a connection has to do, or says why not. */
export const wishFor = (allowed: Allowed, name: unknown, action: unknown, value: unknown): Wish => {
  const { from, id, kind, what } = allowedFor(allowed, name, action)
  const known = ACTIONS[kind][what]
  if (!known) throw new Error(NOT_ALLOWED)
  return { from, id, action: what, value: valueFor(known.value, what, value), canSkip: known.canSkip }
}

/** The same for a question. */
export const questionFor = (allowed: Allowed, name: unknown, question: unknown, value: unknown) => {
  const { from, id, kind, what } = allowedFor(allowed, name, question)
  const known = QUESTIONS[kind]?.[what]
  if (!known) throw new Error(NOT_ALLOWED)
  return { from, id, question: what, value: valueFor(known, what, value) }
}
