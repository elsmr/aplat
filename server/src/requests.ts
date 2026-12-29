import * as v from 'valibot'
import { LINKS } from './actions/links.ts'
import { readJson } from './contract.ts'
import { ANSWERS, SETS, isSoft } from './gestures.ts'
import type { Ticks } from './protocol.ts'
import { STATES, WAYS } from './rehearse/ways.ts'

const TEXT = v.string()
const FLAG = v.optional(v.boolean())
const NAMED = v.record(v.string(), v.unknown())
const LIST = v.pipe(v.array(v.string()), v.readonly())
/** A setting. What it may be depends on the screen, and the settings say that. */
const SETTING = v.optional(v.unknown())
const nameOf = (most: number, says: string) => v.pipe(v.string(says), v.trim(), v.minLength(1, says), v.maxLength(most, says))
const oneOf = <const T extends string>(all: readonly { id: T }[]) => v.picklist(all.map(({ id }) => id))
/** The newest version that the change was made on. Null for a dashboard that is not there yet. */
const BASE = v.nullish(TEXT)

/**
 * What each command of `/api` takes, by command. It is checked here, once: whether it fits what this home has, the command says itself. A field that is not
 * known is passed over, so that an app that is still open after an update goes on.
 */
export const REQUESTS = {
  'POST newest': v.object({ asks: v.boolean() }),
  'POST signed-in': v.object({ signIn: TEXT, address: TEXT }),
  'POST screens': v.object({ name: nameOf(100, 'Give the screen a "name" of at most 100 letters.'), model: SETTING, size: SETTING, turn: SETTING, mac: SETTING, key: v.optional(TEXT) }),
  /** All others are settings of its parts, like "click". */
  'POST screens/id': v.looseObject({
    name: v.optional(v.pipe(TEXT, v.minLength(1, '"name" must be a text.'))), dashboard: v.optional(v.nullable(TEXT)), dashboards: v.optional(LIST), turns: SETTING, pinch: SETTING,
    buttons: v.optional(NAMED), turn: SETTING, touch: SETTING, mac: SETTING, every: SETTING,
  }),
  'POST screens/id/sounds': v.object({
    set: v.optional(v.pipe(v.number(), v.check((set) => SETS[set - 1] !== undefined, `"set" must be a number from 1 to ${SETS.length}.`))), name: v.optional(v.picklist(ANSWERS)),
    ticks: v.optional(v.custom<Ticks>(isSoft, '"ticks" must be a list like [[20, 2, 14], [20, 4, 2]]: 1 to 10 times pushes of 1 to 20 microseconds, 1 to 4 of them, and the rest after those, at least 2 milliseconds. All of it at most 80.')),
  }),
  'POST dashboards': v.union([v.strictObject({ example: TEXT }), v.strictObject({ copy: TEXT, name: v.optional(v.pipe(TEXT, v.maxLength(100))) })], 'Give an "example", or "copy" with the id of a dashboard.'),
  /** With `keep`, screens go on with what they have until someone shows them the newest. */
  'POST dashboards/id': v.object({ version: BASE, files: v.unknown(), keep: FLAG, asked: v.optional(TEXT) }),
  'POST dashboards/id/back': v.object({ version: TEXT, to: TEXT, keep: FLAG }),
  'POST dashboards/id/way': v.object({ way: oneOf(WAYS) }),
  'POST dashboards/id/need': v.object({ need: TEXT, from: TEXT, thing: TEXT }),
  /** By the name of the need. Null lets go of one. */
  'POST dashboards/id/needs': v.record(v.string(), v.nullable(v.object({ thing: TEXT, can: v.optional(LIST, []) }))),
  'POST dashboards/id/messages': v.object({ can: LIST }),
  'POST dashboards/id/connections': LINKS,
  /** With `to`, one of the releases by its commit, else the newest. */
  'POST dashboards/id/update': v.object({ version: TEXT, to: v.optional(TEXT), isSure: FLAG }),
  /** All others say how large it is, see `panelIn`. */
  'POST previews': v.looseObject({ dashboard: v.optional(TEXT), example: v.optional(TEXT), version: v.nullish(TEXT), way: v.optional(oneOf(WAYS)), state: v.optional(oneOf(STATES)) }),
  'POST previews/id': v.object({ phase: v.picklist(['down', 'move', 'up']), x: v.pipe(v.number(), v.integer()), y: v.pipe(v.number(), v.integer()) }),
  'POST connections': v.object({
    app: v.optional(TEXT), address: v.optional(TEXT), key: v.optional(TEXT, ''), send: v.optional(TEXT), fields: v.optional(NAMED), another: v.optional(v.boolean(), false),
    title: v.optional(nameOf(40, '"title" must be a name of at most 40 letters.')),
  }),
  'POST connections/id': v.object({ kind: v.optional(TEXT), fields: v.optional(NAMED) }),
  'POST things': v.object({ mayChange: v.boolean() }),
  'POST things/id': v.object({ from: v.optional(TEXT), id: v.optional(TEXT), can: v.optional(LIST) }),
  'POST shared': v.pipe(v.object({ address: v.optional(TEXT), zip: v.optional(TEXT), folder: v.optional(TEXT) }), v.check(({ address, zip }) => (address === undefined) !== (zip === undefined), 'Give the "address" of a repository or a "zip", and the "folder" when there are several.')),
  'POST shared/id': v.object({ name: v.optional(TEXT), mark: TEXT }),
  'POST devices': v.object({ name: nameOf(60, 'Give the agent a "name" of its own, of at most 60 letters.') }),
} as const
type Commands = typeof REQUESTS
/** What a command gets, after the check. */
export type Given<C extends keyof Commands> = v.InferOutput<Commands[C]>
/** What one sends, by command. For the app. */
export type Requests = { [C in keyof Commands]: v.InferInput<Commands[C]> }

/** The body of a command. Fails with what is wrong with it, in a sentence. */
export const asked = <C extends keyof Commands>(command: C, body: string): Given<C> => readJson(REQUESTS[command], body) as Given<C>
