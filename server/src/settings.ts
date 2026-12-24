import { randomBytes } from 'node:crypto'
import { homeAssistant } from './connections/home-assistant/source.ts'
import { norish } from './connections/norish/source.ts'
import { openMeteo } from './connections/open-meteo/source.ts'
import { panels } from './panels/panel.ts'
import type { Panel } from './panels/panel.ts'
import type { Turn } from './screens/picture.ts'
import { readAllowed } from './things/allowed.ts'
import type { ThingsSettings } from './things/things.ts'

export type Screen = {
  id: string, name: string, key: Buffer, url: string, home: boolean
  /** As the page sees it: turned like the screen. */
  panel: Panel
  /** Only for screens that fetch a picture: every so many minutes, turned clockwise, and the address of a TRMNL device. */
  every: number, turn: Turn, mac: string | null
}
export type Settings = { port: number, screens: readonly Screen[], pretend: Screen | null, things: ThingsSettings | null }

const SOURCES = [homeAssistant, norish, openMeteo]
const PRETEND = 'pretend'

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

const panelOf = (model: unknown = 'reterminal-e1003'): Panel => {
  need(typeof model === 'string' && Object.hasOwn(panels, model), `A "model" of a screen must be one of: ${Object.keys(panels).join(', ')}.`)
  return panels[model as keyof typeof panels]
}

const readFetching = (id: string, panel: Panel, { every, turn, mac }: Record<string, unknown>) => {
  need(panel.listens === 'sometimes' || [every, turn, mac].every((one) => one === undefined), `Screen "${id}" shows changes at once. Leave out "every", "turn" and "mac".`)
  need(every === undefined || (Number.isInteger(every) && Number(every) >= 1 && Number(every) <= 1440), `"every" of screen "${id}" must be a number of minutes, from 1 to 1440.`)
  need([undefined, 0, 90, 180, 270].includes(turn as number | undefined), `"turn" of screen "${id}" must be 0, 90, 180 or 270.`)
  need(mac === undefined || (typeof mac === 'string' && /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac)), `"mac" of screen "${id}" must look like 94:A9:90:00:00:01.`)
  return {
    every: (every ?? 15) as number,
    turn: (turn ?? 0) as Turn,
    mac: (mac as string | undefined)?.toUpperCase() ?? null,
    panel: turn === 90 || turn === 270 ? { ...panel, width: panel.height, height: panel.width } : panel,
  }
}

const readScreen = ({ id, name, key, url, home = false, model, ...more }: Record<string, unknown>, i: number): Screen => {
  need(typeof id === 'string' && /^[a-z0-9-]{1,32}$/.test(id), `Screen ${i + 1} needs an "id" of small letters, digits and dashes.`)
  need(id !== PRETEND, `The id "${PRETEND}" is taken by the pretend screen.`)
  need(typeof name === 'string' && name, `Screen "${id}" needs a "name".`)
  need(typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key), `Screen "${id}" needs a "key" of 64 hex digits. Make one with: openssl rand -hex 32`)
  need(isWebPage(url), `Screen "${id}" needs a "url" that starts with http:// or https://.`)
  need(typeof home === 'boolean', `"home" of screen "${id}" must be true or false.`)
  return { id: id as string, name: name as string, key: Buffer.from(key as string, 'hex'), url: url as string, home: home as boolean, ...readFetching(id as string, panelOf(model), more) }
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

/** The pretend screen is only the url of its page, or { "url": "...", "home": true, "model": "trmnl" }. */
const readPretend = (pretend: unknown): Screen | null => {
  if (pretend === undefined) return null
  const { url, home = false, model } = typeof pretend === 'string' ? { url: pretend } : Object(pretend)
  need(isWebPage(url) && typeof home === 'boolean', '"pretend" must be a url that starts with http:// or https://. Leave it out if you do not need a pretend screen.')
  return { id: PRETEND, name: 'Pretend screen', key: randomBytes(32), url, home, ...readFetching(PRETEND, panelOf(model), {}) }
}

/** Reads the text of screens.json. Errors say what to change and never show a key. */
export const readSettings = (text: string): Settings => {
  const { port, screens, ...more } = parse(text)
  need(Number.isInteger(port) && port > 0 && port < 65536, '"port" must be a number, like 4180.')
  need(Array.isArray(screens), '"screens" must be a list. It may be empty.')
  const list = screens.map((screen: unknown, i: number) => readScreen(Object(screen), i))
  need(new Set(list.map(({ id }: Screen) => id)).size === list.length, 'Two screens have the same id.')
  need(new Set(list.map(({ key }: Screen) => key.toString('hex'))).size === list.length, 'Two screens have the same key.')
  const macs = list.flatMap(({ mac }: Screen) => mac ?? [])
  need(new Set(macs).size === macs.length, 'Two screens have the same "mac".')
  const pretend = readPretend(more.pretend)
  const things = more.things === undefined ? null : readThings(more)
  need(things || ![...list, pretend].some((one) => one?.home), 'A screen has "home": true, but there are no "things" that it may see.')
  return { port, screens: list, pretend, things }
}
