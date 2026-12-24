import { randomBytes } from 'node:crypto'
import { homeAssistant } from './connections/home-assistant/source.ts'
import { norish } from './connections/norish/source.ts'
import { openMeteo } from './connections/open-meteo/source.ts'
import { isDashboard } from './dashboards/dashboard.ts'
import { panels } from './panels/panel.ts'
import type { Panel } from './panels/panel.ts'
import { readAllowed } from './things/allowed.ts'
import type { Allowed } from './things/allowed.ts'
import type { ThingsSettings } from './things/things.ts'

/** Shows its dashboard, or the page at `url` when that is null. `home` is only about that page. */
export type Screen = { id: string, name: string, key: Buffer, dashboard: string | null, url: string | null, home: boolean, model: string, panel: Panel }
/** For each dashboard the thing that the owner chose for each of its needs. */
export type Rights = ReadonlyMap<string, ReadonlyMap<string, string>>
export type Settings = { port: number, screens: readonly Screen[], pretend: Screen | null, things: ThingsSettings | null, rights: Rights }

const SOURCES = [homeAssistant, norish, openMeteo]
const PRETEND = 'pretend'
const USUAL = 'reterminal-e1003'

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

const isWebPage = (url: unknown) =>
  typeof url === 'string' && URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol)

const panelOf = (model: unknown): Panel => {
  need(typeof model === 'string' && Object.hasOwn(panels, model), `A "model" of a screen must be one of: ${Object.keys(panels).join(', ')}.`)
  return panels[model as keyof typeof panels]
}

const readPage = (who: string, { dashboard, url, home = false, model = USUAL }: Record<string, unknown>) => {
  need(dashboard !== undefined || url !== undefined, `${who} needs a "dashboard" or a "url".`)
  need(dashboard === undefined || isDashboard(dashboard), `"dashboard" of ${who} must be the name of a folder with a dashboard, in small letters, digits and dashes.`)
  need(url === undefined || isWebPage(url), `"url" of ${who} must start with http:// or https://.`)
  need(typeof home === 'boolean', `"home" of ${who} must be true or false.`)
  const panel = panelOf(model)
  return { dashboard: (dashboard ?? null) as string | null, url: (url ?? null) as string | null, home: home as boolean, model: model as string, panel }
}

const readScreen = ({ id, name, key, ...page }: Record<string, unknown>, i: number): Screen => {
  need(typeof id === 'string' && /^[a-z0-9-]{1,32}$/.test(id), `Screen ${i + 1} needs an "id" of small letters, digits and dashes.`)
  need(id !== PRETEND, `The id "${PRETEND}" is taken by the pretend screen.`)
  need(typeof name === 'string' && name, `Screen "${id}" needs a "name".`)
  need(typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key), `Screen "${id}" needs a "key" of 64 hex digits. Make one with: openssl rand -hex 32`)
  return { id: id as string, name: name as string, key: Buffer.from(key as string, 'hex'), ...readPage(`Screen "${id}"`, page) }
}

const readConnection = (name: string, settings: Record<string, unknown>) => {
  need(/^[a-z0-9-]{1,32}$/.test(name), `The connection "${name}" may only have small letters, digits and dashes in its name.`)
  const source = SOURCES.find(({ kind }) => kind === settings.kind)
  if (!source) throw new Error(`The connection "${name}" needs a "kind": ${SOURCES.map(({ kind }) => kind).join(' or ')}.`)
  try {
    return { source, settings: source.read(settings), access: typeof settings.access === 'string' ? settings.access : null }
  } catch (error) {
    throw new Error(`Look at the connection "${name}": ${(error as Error).message}`)
  }
}

const readThings = ({ connections = {}, things, mayChange = false }: Record<string, unknown>): ThingsSettings => {
  need(typeof mayChange === 'boolean', '"mayChange" must be true or false.')
  const known = new Map(Object.entries(Object(connections)).map(([name, one]) => [name, readConnection(name, Object(one))]))
  return { connections: known, allowed: readAllowed(things, known), mayChange: mayChange as boolean }
}

/** The pretend screen is only the url of its page, or { "dashboard": "clock", "model": "trmnl" }, or { "url": "...", "home": true }. */
const readPretend = (pretend: unknown): Screen | null => {
  if (pretend === undefined) return null
  return { id: PRETEND, name: 'Pretend screen', key: randomBytes(32), ...readPage('The pretend screen', typeof pretend === 'string' ? { url: pretend } : Object(pretend)) }
}

const readRights = (dashboards: unknown, allowed: Allowed): Rights => new Map(Object.entries(Object(dashboards)).map(([name, needs]) => {
  need(isDashboard(name), `"${name}" in "dashboards" is not the name of a dashboard.`)
  return [name, new Map(Object.entries(Object(needs)).map(([one, thing]) => {
    need(typeof thing === 'string' && allowed.has(thing), `"${one}" of the dashboard "${name}" must be connected to one of the "things".`)
    return [one, thing as string]
  }))]
}))

/** Reads the text of screens.json. Errors say what to change and never show a key. */
export const readSettings = (text: string): Settings => {
  const { port, screens, ...more } = parse(text)
  need(Number.isInteger(port) && port > 0 && port < 65536, '"port" must be a number, like 4180.')
  need(Array.isArray(screens), '"screens" must be a list. It may be empty.')
  const list = screens.map((screen: unknown, i: number) => readScreen(Object(screen), i))
  need(new Set(list.map(({ id }: Screen) => id)).size === list.length, 'Two screens have the same id.')
  const pretend = readPretend(more.pretend)
  const things = more.things === undefined ? null : readThings(more)
  need(things || ![...list, pretend].some((one) => one?.home), 'A screen has "home": true, but there are no "things" that it may see.')
  return { port, screens: list, pretend, things, rights: readRights(more.dashboards, things?.allowed ?? new Map()) }
}

/** The text of screens.json with another name or dashboard for one screen. Without a dashboard it shows its url again. */
export const changeScreen = (text: string, id: string, { name, dashboard }: { name?: string, dashboard?: string | null }) => {
  const settings = parse(text)
  const change = (one: object) => ({ ...one, ...(name === undefined ? {} : { name }), ...(dashboard === undefined ? {} : { dashboard: dashboard ?? undefined }) })
  const { screens, pretend } = settings
  const isPretend = id === PRETEND && pretend !== undefined
  need(isPretend || (Array.isArray(screens) && screens.some((one) => Object(one).id === id)), `There is no screen "${id}" in the settings.`)
  need(!isPretend || name === undefined, 'The pretend screen keeps its name.')
  const next = isPretend
    ? { ...settings, pretend: change(typeof pretend === 'string' ? { url: pretend } : pretend) }
    : { ...settings, screens: screens.map((one: { id: string }) => (one.id === id ? change(one) : one)) }
  return `${JSON.stringify(next, null, 2)}\n`
}
