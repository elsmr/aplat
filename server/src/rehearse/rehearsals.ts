import { createHmac, randomBytes } from 'node:crypto'
import * as v from 'valibot'
import type { Live } from '../actions/actions.ts'
import type { Uses } from '../actions/visit.ts'
import { knows } from '@elsmr/aplat-kit/demo'
import { eachInEach } from '@elsmr/aplat-core'
import type { KnownAction } from '../things/connection.ts'
import { formOf, rehearse } from './rehearse.ts'
import type { How, ShapeFor } from './rehearse.ts'
import { learn, merge } from './shape.ts'
import type { Shape } from './shape.ts'

type Shapes = Readonly<Record<string, Shape>>
/** `shapes` by the name of the connection, and then by action. */
type Kept = { salt: string, shapes: Readonly<Record<string, Shapes>> }
type Parts = {
  live: () => Live
  /** What it remembered with `keep`, also after a restart. */
  kept: unknown
  keep: (kept: Kept) => Promise<unknown>
  /** The name in the settings of the connection with this id. */
  nameOf: (id: string) => string | undefined
}

/** One action is not looked at more often, because many answers are alike. */
const BETWEEN = 60_000
const TOGETHER = 5000
/** Of one connection. Those that were not seen for the longest time go first. */
const MOST_SHAPES = 80

/** Only its start: Aplat learned all of it, and with a wrong one only Demo is wrong. */
const SHAPE = v.custom<Shape>((one) => v.is(v.looseObject({ seen: v.number() }), one))
const read = (kept: unknown): Kept => {
  const { salt, shapes } = Object(kept)
  return { salt: typeof salt === 'string' ? salt : randomBytes(16).toString('hex'), shapes: eachInEach(SHAPE, shapes) }
}
const without = <T>(all: Readonly<Record<string, T>>, isGone: (name: string) => boolean) => Object.fromEntries(Object.entries(all).filter(([name]) => !isGone(name)))

/** Tries of dashboards, and what answers look like. */
export const openRehearsals = ({ live, kept, keep, nameOf }: Parts) => {
  let known = read(kept)
  let last: ReadonlyMap<string, number> = new Map()
  let soon: NodeJS.Timeout | undefined
  const write = () => {
    clearTimeout(soon)
    soon = undefined
    keep(known).catch(({ message }) => console.error(`What answers look like cannot be saved: ${message}`))
  }
  const change = (next: Partial<Kept>) => {
    known = { ...known, ...next }
    soon ??= setTimeout(write, TOGETHER).unref()
  }

  /** What an input asks for can be personal, like a path with a name in it, so only a mark of it is kept. */
  const keyOf = (action: string, input: unknown, sort: KnownAction['sort']) => (sort ? `${action} ${createHmac('sha256', known.salt).update(sort(input)).digest('hex').slice(0, 16)}` : action)
  const shapeFor: ShapeFor = (connection, action, input, one) => known.shapes[nameOf(connection) ?? '']?.[keyOf(action, input, one?.sort)] ?? null

  return {
    /** Learns from a real answer. It never fails, because nobody who asked an app cares about this. */
    heard: (connection: string, { name: action, sort }: KnownAction, input: unknown, answer: unknown) => {
      try {
        const name = nameOf(connection)
        const key = keyOf(action, input, sort)
        if (!name || Date.now() - (last.get(`${name} ${key}`) ?? 0) < BETWEEN) return
        last = new Map([...last, [`${name} ${key}`, Date.now()]])
        const { [key]: before, ...rest } = known.shapes[name] ?? {}
        const shape = learn(answer, input)
        const all = Object.entries({ ...rest, [key]: before ? merge(before, shape) : shape }).slice(-MOST_SHAPES)
        change({ shapes: { ...known.shapes, [name]: Object.fromEntries(all) } })
      } catch {
        console.error(`What an answer of "${action}" looks like cannot be remembered.`)
      }
    },
    /** Forgets connections that are gone, or that lead to something else now. */
    forget: (isGone: (name: string) => boolean) => {
      if (!Object.keys(known.shapes).some(isGone)) return
      last = new Map()
      known = { ...known, shapes: without(known.shapes, isGone) }
      write()
    },
    open: (how: How) => rehearse(live(), shapeFor, how),
    /** For a page in Demo: answers of the actions that Demo does not know, in the form that is known of them. No app is asked. */
    formsFor: async (uses: Uses): Promise<Readonly<Record<string, object>>> => Object.fromEntries(await Promise.all(Object.entries(uses).map(async ([app, actions]) => {
      const all = await Promise.all(actions.filter((action) => !knows(app, action)).map(async (action) => [action, formOf(app, action, {}, await live().known(app, action, false), shapeFor)] as const))
      return [app, Object.fromEntries(all.filter(([, answer]) => answer !== undefined))] as const
    }))),
  }
}
