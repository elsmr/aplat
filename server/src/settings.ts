import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import * as v from 'valibot'
import { api, mcp } from './connections/app/source.ts'
import { calendar } from './connections/calendar/source.ts'
import { homeAssistant } from './connections/home-assistant/source.ts'
import { norish } from './connections/norish/source.ts'
import { openMeteo } from './connections/open-meteo/source.ts'
import { isDashboard } from '@elsmr/aplat-dashboard'
import { FORM, readIn } from './form.ts'
import { MAIL } from '@elsmr/aplat-dashboard'
import { ownParts } from '@elsmr/eink-devices'
import { buttonsFor, chosenFor } from './chosen.ts'
import { known, panels, whole } from '@elsmr/aplat-dashboard/panel'
import type { Buttons, Chosen } from '@elsmr/eink-devices'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import type { Turn } from './screens/picture.ts'
import { ALL_LINKS } from './actions/links.ts'
import type { Links } from './actions/links.ts'
import { LOOSELY, read } from '@elsmr/aplat-core'
import { onlyFor, readTurns } from './screens/schedule.ts'
import type { Turns } from '@elsmr/aplat-api/schedule'
import { readAllowed } from './things/allowed.ts'
import type { Allowed, Right } from './things/allowed.ts'
import type { Source } from './things/connection.ts'
import type { ThingsSettings } from './things/things.ts'

/** Shows its `dashboards` in turn, first `dashboard`, or the page at `url` when that is null. With neither there is nothing on it yet. `home` is only about that page. */
export type Screen = Omit<Chosen, 'touch'> & {
  id: string, name: string, key: Buffer, dashboard: string | null, url: string | null, home: boolean, model: string
  /** Several fingers that come together go Home. A trial. */
  pinch: boolean
  buttons: Buttons
  dashboards: readonly string[]
  /** When it goes to the next one by itself. */
  turns: Turns | null
  /** As the page sees it: turned like the screen. */
  panel: Panel
  /** How far the page is turned clockwise on the glass. */
  turn: Turn
  /** Only for screens that fetch a picture: every so many minutes, and the address of a TRMNL device. */
  every: number, mac: string | null
}
/** For each dashboard what the owner chose for each of its needs. */
export type Rights = ReadonlyMap<string, ReadonlyMap<string, Right>>
/** What the owner connected, chose and allowed. `mail` is what each dashboard may do with the messages of its screen. */
export type Owned = { things: ThingsSettings, rights: Rights, mail: ReadonlyMap<string, readonly string[]>, /** What each dashboard takes for an app. */ links: Readonly<Record<string, Links>> }
/** Who may send messages: these connections, and other apps, each with a key. `answer` is the address that hears what was seen. */
export type Senders = { from: readonly string[], apps: readonly { name: string, key: Buffer, answer: string | null }[] }
/** `sensors` are the connections that hear what the screens measure. */
export type Settings = { port: number, /** Nobody set it up yet, so the first browser may have it. Only in a file that Aplat made itself. */ isNew: boolean, /** Whether it looks for a newer Aplat. */ asksForVersions: boolean, screens: readonly Screen[], pretend: Screen | null, messages: Senders, sensors: readonly string[] } & Owned

export const SOURCES: readonly Source[] = [homeAssistant, norish, openMeteo, calendar]
/** Any app at an address. They have actions, but no things. */
export const APPS: readonly Source[] = [mcp, api]
const PRETEND = 'pretend'
const USUAL = 'reterminal-e1003'
/** Any screen with a browser. Its settings say the `size`. */
const OTHER = 'other'

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}

export const isWebPage = (url: unknown): url is string =>
  typeof url === 'string' && URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol)

/** All that people wrote by hand and that worked goes on working: a number of `inches` may be a text, and what nobody knows is passed over. */
const side = (says: string) => v.pipe(v.number(says), v.integer(says), v.minValue(200, says), v.maxValue(4000, says))
const SIDES = 'The "size" of a screen needs a "width" and a "height" in pixels, each from 200 to 4000.'
const INCHES = 'The "size" of a screen needs "inches" from corner to corner, from 2 to 60.'
const SIZE = v.pipe(LOOSELY, v.object({
  width: side(SIDES), height: side(SIDES),
  inches: v.optional(v.pipe(v.unknown(), v.transform(Number), v.minValue(2, INCHES), v.maxValue(60, INCHES)), null),
  shades: v.optional(v.picklist([2, 4, 16], '"shades" in the "size" of a screen must be 2, 4 or 16.'), 16),
}))
const readSize = (size: unknown): Panel => {
  const { width, height, inches, shades } = read(SIZE, size)
  return { ...panels['kindle-paperwhite-3'], width: whole(width), height: whole(height), dpi: Math.round(Math.hypot(width, height) / inches), shades, parts: ownParts, touch: 'one' }
}
const MODELS = [...Object.keys(panels) as (keyof typeof panels)[], OTHER] as const
const KEY = /^[0-9a-f]{64}$/i
const HOW_KEY = 'needs a "key" of 64 hex digits. Make one with: openssl rand -hex 32'

/** What every screen has. All others are settings of its parts, like "click". */
const pageOf = (who: string) => {
  const [list, minutes, mac] = [`"dashboards" of ${who} must be a list of names of dashboards.`, `"every" of ${who} must be a number of minutes, from 1 to 1440.`, `"mac" of ${who} must look like 94:A9:90:00:00:01.`]
  return v.looseObject({
    dashboard: v.optional(v.custom<string>(isDashboard, `"dashboard" of ${who} must be the name of a folder with a dashboard, in small letters, digits and dashes.`)),
    dashboards: v.optional(v.array(v.custom<string>(isDashboard, list), list)),
    turns: v.optional(v.unknown()),
    url: v.optional(v.custom<string>(isWebPage, `"url" of ${who} must start with http:// or https://.`)),
    home: v.optional(v.boolean(`"home" of ${who} must be true or false.`), false),
    model: v.optional(v.picklist(MODELS, `A "model" of a screen must be one of: ${MODELS.join(', ')}.`), USUAL),
    size: v.optional(v.unknown()),
    pinch: v.optional(v.boolean(isPinch(who)), false),
    buttons: v.optional(v.unknown()),
    every: v.optional(v.pipe(v.number(minutes), v.integer(minutes), v.minValue(1, minutes), v.maxValue(1440, minutes))),
    turn: v.optional(v.picklist([0, 90, 180, 270], `"turn" of ${who} must be 0, 90, 180 or 270.`), 0),
    mac: v.optional(v.pipe(v.string(mac), v.regex(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i, mac), v.toUpperCase())),
  })
}
type Page = v.InferOutput<ReturnType<typeof pageOf>>
const isPinch = (who: string) => `"pinch" of ${who} must be true or false, and only for a screen that hears several fingers.`

const MOST_DASHBOARDS = 12
/** With only a `dashboard` that is all there is, with only `dashboards` it starts with the first. */
const readRound = (who: string, { dashboard, dashboards = dashboard === undefined ? [] : [dashboard], turns = null }: Partial<Page>) => {
  need(new Set(dashboards).size === dashboards.length && dashboards.length <= MOST_DASHBOARDS, `"dashboards" of ${who} must have at most ${MOST_DASHBOARDS}, each only once.`)
  need(dashboard === undefined || dashboards.includes(dashboard), `"dashboard" of ${who} must be one of its "dashboards".`)
  return { dashboard: dashboard ?? dashboards[0] ?? null, dashboards, turns: turns === null ? null : readTurns(who, turns, dashboards) }
}
const readPage = (who: string, given: Readonly<Record<string, unknown>>) => {
  /** Nothing is on it, and then what else is said about dashboards does not count. */
  const isEmpty = given.dashboard === null && given.url === undefined
  const { url, home, model, size, pinch, buttons, every, turn, mac, ...more } = read(pageOf(who), isEmpty ? { ...given, dashboard: undefined, dashboards: undefined, turns: undefined } : given)
  const round = readRound(who, more)
  need(isEmpty || round.dashboard !== null || url !== undefined, `Give ${who} a "dashboard" or a "url".`)
  const device = model === OTHER ? readSize(size) : panels[model]
  const { touch, ...chosen } = chosenFor(who, device, more)
  need(!pinch || device.touch === 'many', isPinch(who))
  need(device.listens === 'sometimes' || (every === undefined && mac === undefined), `Leave out "every" and "mac" of ${who}, because it shows changes at once.`)
  const isUpright = turn === 90 || turn === 270
  const panel: Panel = { ...device, ...(!touch && { touch: 'none' }), ...(isUpright && { width: whole(device.height), height: device.width }) }
  return { ...round, url: url ?? null, home, model, ...chosen, pinch, buttons: buttonsFor(who, device, buttons), every: every ?? 15, turn, mac: mac ?? null, panel }
}

/** Who it is, before the rest is read: what is wrong there is said with this id. */
const readScreen = (given: unknown, i: number): Screen => {
  const HOW_ID = `Screen ${i + 1} needs an "id" of small letters, digits and dashes.`
  const { id, ...rest } = read(v.pipe(LOOSELY, v.looseObject({ id: v.pipe(v.string(HOW_ID), v.regex(/^(?!xn--)[a-z0-9-]{1,32}$/, HOW_ID), v.notValue(PRETEND, `The id "${PRETEND}" is taken by the pretend screen.`)) })), given)
  const [who, HOW_NAME] = [`screen "${id}"`, `Screen "${id}" needs a "name".`]
  const { name, key, ...page } = read(v.looseObject({ name: v.pipe(v.string(HOW_NAME), v.minLength(1, HOW_NAME)), key: v.pipe(v.string(`Screen "${id}" ${HOW_KEY}`), v.regex(KEY, `Screen "${id}" ${HOW_KEY}`)) }), rest)
  return { id, name, key: Buffer.from(key, 'hex'), ...readPage(who, page) }
}

const KINDS = [...SOURCES, ...APPS]
/** A `title` or `access` that is no text counts for nothing. */
const TEXT = v.optional(v.fallback(v.nullable(v.string()), null), null)
const readConnection = (name: string, given: unknown, folder: string) => {
  need(/^[a-z0-9-]{1,32}$/.test(name), `The connection "${name}" may only have small letters, digits and dashes in its name.`)
  const settings = read(LOOSELY, given)
  const { kind, access, title } = read(v.object({ kind: v.picklist(KINDS.map((one) => one.kind), `The connection "${name}" needs a "kind": ${KINDS.map((one) => one.kind).join(' or ')}.`), access: TEXT, title: TEXT }), settings)
  const source = KINDS.find((one) => one.kind === kind)!
  try {
    return { source, settings: source.read(settings), access: access === null ? null : resolve(folder, access), title }
  } catch (error) {
    throw new Error(`Look at the connection "${name}": ${(error as Error).message}`)
  }
}

const readThings = ({ connections, things = {}, mayChange }: File, folder: string): ThingsSettings => {
  const connected = new Map(Object.entries(connections ?? {}).map(([name, one]) => [name, readConnection(name, one, folder)]))
  return { connections: connected, allowed: readAllowed(things, connected), mayChange }
}

/** The pretend screen is only the url of its page, or { "dashboard": "clock", "model": "trmnl" }, or { "url": "...", "home": true }. */
const readPretend = (pretend: unknown): Screen | null => {
  if (pretend === undefined) return null
  const page = readPage('the pretend screen', typeof pretend === 'string' ? { url: pretend } : read(LOOSELY, pretend))
  need('glass' in page.panel, `The pretend screen can only be one of: ${[...Object.keys(known), OTHER].join(', ')}.`)
  return { id: PRETEND, name: 'Pretend screen', key: randomBytes(32), ...page }
}

const readLinks = (given: unknown = {}) => {
  try {
    return read(ALL_LINKS, given)
  } catch {
    throw new Error('"links" must be like { "home": { "ha": "house" } }: the connection that a dashboard takes for an app, or null for none.')
  }
}
const readRights = (dashboards: File['dashboards'], allowed: Allowed): Rights => new Map(Object.entries(dashboards ?? {}).map(([name, needs]) => {
  need(isDashboard(name), `"${name}" in "dashboards" is not the name of a dashboard.`)
  return [name, new Map(Object.entries(read(LOOSELY, needs)).map(([one, right]) => {
    const [HOW_THING, HOW_CAN] = [`"${one}" of the dashboard "${name}" must have a "thing": one of the "things".`, `"can" of "${one}" of the dashboard "${name}" must be a list.`]
    return [one, read(v.pipe(LOOSELY, v.object({ thing: v.pipe(v.string(HOW_THING), v.check((thing) => allowed.has(thing), HOW_THING)), can: v.optional(v.array(v.string(HOW_CAN), HOW_CAN), []) })), right)]
  }))]
}))

const namesOf = (what: string) => v.optional(v.array(v.string(what), what), [])
const MESSAGES = v.pipe(LOOSELY, v.object({ from: namesOf('"from" of "messages" must be a list of names of "connections".'), apps: v.optional(LOOSELY), dashboards: v.optional(LOOSELY) }))
const readApp = ([name, app]: [string, unknown]): Senders['apps'][number] => {
  const who = `The app "${name}" in "messages"`
  need(/^[a-z0-9-]{1,32}$/.test(name), `${who} may only have small letters, digits and dashes in its name.`)
  const { key, answer } = read(v.pipe(LOOSELY, v.object({
    key: v.pipe(v.string(`${who} ${HOW_KEY}`), v.regex(KEY, `${who} ${HOW_KEY}`)),
    answer: v.optional(v.nullable(v.custom<string>(isWebPage, `"answer" of the app "${name}" in "messages" must start with http:// or https://.`)), null),
  })), app)
  return { name, key: Buffer.from(key, 'hex'), answer }
}
const readMail = (dashboards: Readonly<Record<string, unknown>> = {}): Owned['mail'] => new Map(Object.entries(dashboards).map(([name, can]) => {
  const says = `"${name}" in "dashboards" of "messages" must be the name of a dashboard, with a list of: ${MAIL.join(', ')}.`
  need(isDashboard(name), says)
  return [name, read(v.array(v.picklist(MAIL, says), says), can)]
}))

const PORT = '"port" must be a number, like 4180.'
/** screens.json. Each part of it that has names is read by itself, so that what is wrong is said with the name. */
const FILE = v.looseObject({
  form: v.optional(v.literal(FORM, '"form" says how this file is written, and only Aplat changes it.')),
  port: v.pipe(v.number(PORT), v.integer(PORT), v.minValue(1, PORT), v.maxValue(65535, PORT)),
  screens: v.array(v.unknown(), '"screens" must be a list. It may be empty.'),
  isNew: v.optional(v.boolean('"isNew" must be true or false.'), false),
  asksForVersions: v.optional(v.boolean('"asksForVersions" must be true or false.'), true),
  mayChange: v.optional(v.boolean('"mayChange" must be true or false.'), false),
  connections: v.optional(LOOSELY), dashboards: v.optional(LOOSELY),
  things: v.optional(v.unknown()), pretend: v.optional(v.unknown()), links: v.optional(v.unknown()), messages: v.optional(v.unknown()),
  sensors: namesOf('"sensors" must be a list of names of "connections".'),
})
type File = v.InferOutput<typeof FILE>

/** Reads the text of screens.json, with the files that it names in `folder`. Errors say what to change and never show a key. */
export const readSettings = (text: string, folder = '.'): Settings => {
  const given = readIn(text)
  const settings = read(FILE, given)
  const { port, asksForVersions, sensors } = settings
  const messages = read(MESSAGES, settings.messages)
  const screens = settings.screens.map(readScreen)
  const [ids, keys, macs] = [screens.map(({ id }) => id), screens.map(({ key }) => key.toString('hex')), screens.flatMap(({ mac }) => mac ?? [])]
  const isOnce = (all: readonly string[]) => new Set(all).size === all.length
  need(isOnce(ids), 'Two screens have the same id.')
  need(isOnce(keys), 'Two screens have the same key.')
  need(isOnce(macs), 'Two screens have the same "mac".')
  const apps = Object.entries(messages.apps ?? {}).map(readApp)
  need(isOnce([...keys, ...apps.map(({ key }) => key.toString('hex'))]), 'An app in "messages" has the same key as another app or a screen.')
  const pretend = readPretend(settings.pretend)
  const things = readThings(settings, folder)
  need(settings.things !== undefined || settings.connections !== undefined || ![...screens, pretend].some((one) => one?.home), 'A screen has "home": true, but there are no "things" that it may see.')
  const isNew = settings.isNew && Object.keys(given).every((name) => ['form', 'port', 'isNew', 'asksForVersions', 'screens'].includes(name)) && !screens.length
  return { port, isNew, asksForVersions, screens, pretend, messages: { from: messages.from, apps }, sensors, things, rights: readRights(settings.dashboards, things.allowed), links: readLinks(settings.links), mail: readMail(messages.dashboards) }
}

/** `any`, because this is what is in the file. Whoever changes it reads the whole file again with `readSettings` before it is kept. */
type Json = Readonly<Record<string, any>>
const inFile = (text: string): Json => readIn(text)
/** Whatever changed, it is not new any more. */
const textOf = (settings: object) => `${JSON.stringify({ form: FORM, ...settings, isNew: undefined }, null, 2)}\n`

type Round = { dashboard?: string | null, dashboards?: readonly string[], turns?: Turns | null }
/** A `dashboard` that is not in the list yet comes at its end. A list of one is written as only a `dashboard`. */
const changeRound = (old: Round, { dashboard, dashboards, turns }: Round): Round => {
  const list = dashboard === null ? [] : dashboards ?? old.dashboards ?? (old.dashboard ? [old.dashboard] : [])
  const all = dashboard && !list.includes(dashboard) ? [...list, dashboard] : list
  const shown = [dashboard, old.dashboard].find((one) => one && all.includes(one)) ?? all[0]
  const next = turns === undefined ? old.turns : turns
  // One that somebody gives now has to fit, one from before loses what is gone.
  const fitting = !next ? undefined : turns ? next : onlyFor(readTurns('it', next, null), all)
  return { dashboard: shown, dashboards: all.length > 1 ? all : undefined, turns: all.length ? fitting : undefined }
}

/** The text of screens.json with another name, other dashboards, or anything else that is `more` for one screen. Without a dashboard it shows its url again, or nothing. */
export const changeScreen = (text: string, id: string, { dashboard, dashboards, turns, ...more }: Round & Readonly<Record<string, unknown>>) => {
  const settings = inFile(text)
  const round = { dashboard, dashboards, turns }
  /** `null` takes one out. */
  const plain = Object.fromEntries(Object.entries(more).filter(([, value]) => value !== undefined).map(([what, value]) => [what, value ?? undefined]))
  /** One that has nothing left to show says so, or it would look like a mistake. */
  const orNothing = (one: { dashboard?: unknown, url?: unknown }) => (one.dashboard === undefined && one.url === undefined ? { ...one, dashboard: null } : one)
  const change = (one: object) => ({ ...one, ...plain, ...(Object.values(round).every((value) => value === undefined) ? {} : orNothing({ ...one, ...plain, ...changeRound(one, round) })) })
  const { screens, pretend } = settings
  const isPretend = id === PRETEND && pretend !== undefined
  need(isPretend || (Array.isArray(screens) && screens.some((one) => Object(one).id === id)), `There is no screen "${id}" in the settings.`)
  need(!isPretend || more.name === undefined, 'The pretend screen keeps its name.')
  const next = isPretend
    ? { ...settings, pretend: change(typeof pretend === 'string' ? { url: pretend } : pretend) }
    : { ...settings, screens: screens.map((one: { id: string }) => (one.id === id ? change(one) : one)) }
  return textOf(next)
}

/** The text of screens.json with one more screen, that has nothing on it yet. */
export const addScreen = (text: string, screen: object) => {
  const { screens = [], ...settings } = inFile(text)
  return textOf({ ...settings, screens: [...screens, { ...screen, dashboard: null }] })
}
export const removeScreen = (text: string, id: string) => {
  const { screens, ...settings } = inFile(text)
  return textOf({ ...settings, screens: screens.filter((one: { id: string }) => one.id !== id) })
}

/** Asking is usual, so only not asking is written down. */
export const changeAsking = (text: string, asks: boolean) => textOf({ ...inFile(text), asksForVersions: asks ? undefined : false })

/** The text of screens.json with other connections, things, or what dashboards get and do. All else stays. */
export const changeHome = (text: string, change: (settings: { connections: Json, things: Json, dashboards: Json, messages: Json, links: Json, mayChange?: unknown }) => object) => {
  const settings = inFile(text)
  const { connections = {}, things = {}, dashboards = {}, messages = {}, links = {}, mayChange } = settings
  return textOf({ ...settings, ...change({ connections, things, dashboards, messages, links, mayChange }) })
}

/** The same settings without some things, also where dashboards use them. */
export const withoutThings = ({ things, dashboards }: { things: Json, dashboards: Json }, isGone: (name: string) => boolean) => ({
  things: Object.fromEntries(Object.entries(things).filter(([name]) => !isGone(name))),
  dashboards: Object.fromEntries(Object.entries(dashboards).map(([name, needs]) => [name, Object.fromEntries(Object.entries(needs as Json).filter(([, { thing }]) => !isGone(thing)))])),
})
