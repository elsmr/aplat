import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { api, mcp } from './connections/app/source.ts'
import { homeAssistant } from './connections/home-assistant/source.ts'
import { norish } from './connections/norish/source.ts'
import { openMeteo } from './connections/open-meteo/source.ts'
import { isDashboard } from './dashboards/dashboard.ts'
import { MAIL } from './messages/messages.ts'
import { panels } from './panels/panel.ts'
import type { Panel } from './panels/panel.ts'
import type { Turn } from './screens/picture.ts'
import { readAllowed } from './things/allowed.ts'
import type { Allowed, Right } from './things/allowed.ts'
import type { Source } from './things/kinds.ts'
import type { ThingsSettings } from './things/things.ts'

/** Shows its dashboard, or the page at `url` when that is null. With neither there is nothing on it yet. `home` is only about that page. */
export type Screen = {
  id: string, name: string, key: Buffer, dashboard: string | null, url: string | null, home: boolean, model: string
  /** Only for live screens: may the whole page flash once a night, against traces? */
  deepClean: boolean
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
export type Owned = { things: ThingsSettings, rights: Rights, mail: ReadonlyMap<string, readonly string[]> }
/** Who may send messages: these connections, and other apps, each with a key. `answer` is the address that hears what was seen. */
export type Senders = { from: readonly string[], apps: readonly { name: string, key: Buffer, answer: string | null }[] }
export type Settings = { port: number, screens: readonly Screen[], pretend: Screen | null, messages: Senders } & Owned

export const SOURCES: readonly Source[] = [homeAssistant, norish, openMeteo]
/** Any app at an address. They have actions, but no things. */
export const APPS: readonly Source[] = [mcp, api]
const PRETEND = 'pretend'
const USUAL = 'reterminal-e1003'
/** Any screen with a browser. Its settings say the `size`. */
const OTHER = 'other'

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}

const parse = (text: string) => {
  try {
    return Object(JSON.parse(text))
  } catch {
    throw new Error('This is not valid JSON.')
  }
}

export const isWebPage = (url: unknown) =>
  typeof url === 'string' && URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol)

/** Rows of pixels are whole bytes, also when it is turned. */
const whole = (side: number) => side - side % 8
const readSize = (size: unknown): Panel => {
  const { width, height, inches, shades = 16 } = Object(size)
  need([width, height].every((side) => Number.isInteger(side) && side >= 200 && side <= 4000), 'The "size" of a screen needs a "width" and a "height" in pixels, each from 200 to 4000.')
  need(inches >= 2 && inches <= 60, 'The "size" of a screen needs "inches" from corner to corner, from 2 to 60.')
  need([2, 4, 16].includes(shades), '"shades" in the "size" of a screen must be 2, 4 or 16.')
  return { ...panels['kindle-paperwhite-3'], width: whole(width), height: whole(height), dpi: Math.round(Math.hypot(width, height) / inches), shades }
}

const panelOf = (model: unknown, size: unknown): Panel => {
  if (model === OTHER) return readSize(size)
  need(typeof model === 'string' && Object.hasOwn(panels, model), `A "model" of a screen must be one of: ${[...Object.keys(panels), OTHER].join(', ')}.`)
  return panels[model as keyof typeof panels]
}

const readKind = (who: string, panel: Panel, { every, turn, mac, touch }: Record<string, unknown>) => {
  need(panel.listens === 'sometimes' || [every, mac].every((one) => one === undefined), `Leave out "every" and "mac" of ${who}, because it shows changes at once.`)
  need(touch === undefined || (typeof touch === 'boolean' && panel.touch !== 'none'), `"touch" of ${who} must be true or false, and only for a screen that hears a touch.`)
  need(every === undefined || (Number.isInteger(every) && Number(every) >= 1 && Number(every) <= 1440), `"every" of ${who} must be a number of minutes, from 1 to 1440.`)
  need([undefined, 0, 90, 180, 270].includes(turn as number | undefined), `"turn" of ${who} must be 0, 90, 180 or 270.`)
  need(mac === undefined || (typeof mac === 'string' && /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac)), `"mac" of ${who} must look like 94:A9:90:00:00:01.`)
  return {
    every: (every ?? 15) as number,
    turn: (turn ?? 0) as Turn,
    mac: (mac as string | undefined)?.toUpperCase() ?? null,
    panel: { ...panel, ...(turn === 90 || turn === 270 ? { width: panel.height, height: panel.width } : {}), ...(touch === false ? { touch: 'none' as const } : {}) },
  }
}

const readPage = (who: string, { dashboard, url, home = false, deepClean = true, model = USUAL, size, ...more }: Record<string, unknown>) => {
  need(dashboard !== undefined || url !== undefined, `Give ${who} a "dashboard" or a "url".`)
  need(dashboard === undefined || (dashboard === null && url === undefined) || isDashboard(dashboard), `"dashboard" of ${who} must be the name of a folder with a dashboard, in small letters, digits and dashes.`)
  need(url === undefined || isWebPage(url), `"url" of ${who} must start with http:// or https://.`)
  need(typeof home === 'boolean', `"home" of ${who} must be true or false.`)
  need(typeof deepClean === 'boolean', `"deepClean" of ${who} must be true or false.`)
  return { dashboard: (dashboard ?? null) as string | null, url: (url ?? null) as string | null, home: home as boolean, deepClean: deepClean as boolean, model: model as string, ...readKind(who, panelOf(model, size), more) }
}

const readScreen = ({ id, name, key, ...page }: Record<string, unknown>, i: number): Screen => {
  need(typeof id === 'string' && /^(?!xn--)[a-z0-9-]{1,32}$/.test(id), `Screen ${i + 1} needs an "id" of small letters, digits and dashes.`)
  need(id !== PRETEND, `The id "${PRETEND}" is taken by the pretend screen.`)
  need(typeof name === 'string' && name, `Screen "${id}" needs a "name".`)
  need(typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key), `Screen "${id}" needs a "key" of 64 hex digits. Make one with: openssl rand -hex 32`)
  return { id: id as string, name: name as string, key: Buffer.from(key as string, 'hex'), ...readPage(`screen "${id}"`, page) }
}

const readConnection = (name: string, settings: Record<string, unknown>, folder: string) => {
  need(/^[a-z0-9-]{1,32}$/.test(name), `The connection "${name}" may only have small letters, digits and dashes in its name.`)
  const source = [...SOURCES, ...APPS].find(({ kind }) => kind === settings.kind)
  if (!source) throw new Error(`The connection "${name}" needs a "kind": ${[...SOURCES, ...APPS].map(({ kind }) => kind).join(' or ')}.`)
  try {
    return { source, settings: source.read(settings), access: typeof settings.access === 'string' ? resolve(folder, settings.access) : null }
  } catch (error) {
    throw new Error(`Look at the connection "${name}": ${(error as Error).message}`)
  }
}

const readThings = ({ connections = {}, things = {}, mayChange = false }: Record<string, unknown>, folder: string): ThingsSettings => {
  need(typeof mayChange === 'boolean', '"mayChange" must be true or false.')
  const known = new Map(Object.entries(Object(connections)).map(([name, one]) => [name, readConnection(name, Object(one), folder)]))
  return { connections: known, allowed: readAllowed(things, known), mayChange: mayChange as boolean }
}

/** The pretend screen is only the url of its page, or { "dashboard": "clock", "model": "trmnl" }, or { "url": "...", "home": true }. */
const readPretend = (pretend: unknown): Screen | null => {
  if (pretend === undefined) return null
  return { id: PRETEND, name: 'Pretend screen', key: randomBytes(32), ...readPage('the pretend screen', typeof pretend === 'string' ? { url: pretend } : Object(pretend)) }
}

const readRights = (dashboards: unknown, allowed: Allowed): Rights => new Map(Object.entries(Object(dashboards)).map(([name, needs]) => {
  need(isDashboard(name), `"${name}" in "dashboards" is not the name of a dashboard.`)
  return [name, new Map(Object.entries(Object(needs)).map(([one, right]) => {
    const { thing, can = [] } = Object(right)
    need(typeof thing === 'string' && allowed.has(thing), `"${one}" of the dashboard "${name}" must have a "thing": one of the "things".`)
    need(Array.isArray(can) && can.every((what) => typeof what === 'string'), `"can" of "${one}" of the dashboard "${name}" must be a list.`)
    return [one, { thing, can }]
  }))]
}))

const readMessages = (messages: unknown): Senders => {
  const { from = [], apps = {} } = Object(messages)
  need(Array.isArray(from) && from.every((name) => typeof name === 'string'), '"from" of "messages" must be a list of names of "connections".')
  const known = Object.entries(Object(apps)).map(([name, app]) => {
    const { key, answer = null } = Object(app)
    need(/^[a-z0-9-]{1,32}$/.test(name), `The app "${name}" in "messages" may only have small letters, digits and dashes in its name.`)
    need(typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key), `The app "${name}" in "messages" needs a "key" of 64 hex digits. Make one with: openssl rand -hex 32`)
    need(answer === null || isWebPage(answer), `"answer" of the app "${name}" in "messages" must start with http:// or https://.`)
    return { name, key: Buffer.from(key, 'hex'), answer }
  })
  return { from, apps: known }
}

const readMail = (messages: unknown): Owned['mail'] => new Map(Object.entries(Object(Object(messages).dashboards)).map(([name, can]) => {
  need(isDashboard(name) && Array.isArray(can) && can.every((what) => MAIL.includes(what)), `"${name}" in "dashboards" of "messages" must be the name of a dashboard, with a list of: ${MAIL.join(', ')}.`)
  return [name, can as string[]]
}))

/** Reads the text of screens.json, with the files that it names in `folder`. Errors say what to change and never show a key. */
export const readSettings = (text: string, folder = '.'): Settings => {
  const { port, screens, ...more } = parse(text)
  need(Number.isInteger(port) && port > 0 && port < 65536, '"port" must be a number, like 4180.')
  need(Array.isArray(screens), '"screens" must be a list. It may be empty.')
  const list = screens.map((screen: unknown, i: number) => readScreen(Object(screen), i))
  need(new Set(list.map(({ id }: Screen) => id)).size === list.length, 'Two screens have the same id.')
  need(new Set(list.map(({ key }: Screen) => key.toString('hex'))).size === list.length, 'Two screens have the same key.')
  const macs = list.flatMap(({ mac }: Screen) => mac ?? [])
  const messages = readMessages(more.messages)
  const keys = [...list, ...messages.apps].map(({ key }: { key: Buffer }) => key.toString('hex'))
  need(new Set(keys).size === keys.length, 'An app in "messages" has the same key as another app or a screen.')
  need(new Set(macs).size === macs.length, 'Two screens have the same "mac".')
  const pretend = readPretend(more.pretend)
  const things = readThings(more, folder)
  need(more.things !== undefined || more.connections !== undefined || ![...list, pretend].some((one) => one?.home), 'A screen has "home": true, but there are no "things" that it may see.')
  return { port, screens: list, pretend, messages, things, rights: readRights(more.dashboards, things.allowed), mail: readMail(more.messages) }
}

const textOf = (settings: object) => `${JSON.stringify(settings, null, 2)}\n`

type Change = { name?: string, dashboard?: string | null, turn?: Turn, touch?: boolean, mac?: string }
/** The text of screens.json with other settings for one screen. Without a dashboard it shows its url again. */
export const changeScreen = (text: string, id: string, { dashboard, ...more }: Change) => {
  const settings = parse(text)
  const given = Object.fromEntries(Object.entries(more).filter(([, value]) => value !== undefined))
  const change = (one: object) => ({ ...one, ...given, ...(dashboard === undefined ? {} : { dashboard: dashboard ?? undefined }) })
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
  const { screens = [], ...settings } = parse(text)
  return textOf({ ...settings, screens: [...screens, { ...screen, dashboard: null }] })
}
export const removeScreen = (text: string, id: string) => {
  const { screens, ...settings } = parse(text)
  return textOf({ ...settings, screens: screens.filter((one: { id: string }) => one.id !== id) })
}

type Json = Readonly<Record<string, any>>
/** The text of screens.json with other connections, things, or what dashboards get and do. All else stays. */
export const changeHome = (text: string, change: (settings: { connections: Json, things: Json, dashboards: Json, messages: Json }) => object) => {
  const settings = parse(text)
  const { connections = {}, things = {}, dashboards = {}, messages = {} } = settings
  return textOf({ ...settings, ...change({ connections, things, dashboards, messages }) })
}

/** The same settings without some things, also where dashboards use them. */
export const withoutThings = ({ things, dashboards }: { things: Json, dashboards: Json }, isGone: (name: string) => boolean) => ({
  things: Object.fromEntries(Object.entries(things).filter(([name]) => !isGone(name))),
  dashboards: Object.fromEntries(Object.entries(dashboards).map(([name, needs]) => [name, Object.fromEntries(Object.entries(needs as Json).filter(([, { thing }]) => !isGone(thing)))])),
})
