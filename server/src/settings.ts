import { randomBytes } from 'node:crypto'
import { readAllowed } from './allowed.ts'
import type { Allowed } from './allowed.ts'
import { panels } from './panels/panel.ts'
import type { Panel } from './panels/panel.ts'

export type Screen = { id: string, name: string, key: Buffer, url: string, home: boolean, panel: Panel }
export type Settings = { port: number, screens: readonly Screen[], pretend: Screen | null, home: HomeSettings | null }
/** `access` is the name of the file with the address and the token. */
export type HomeSettings = { access: string, mayChange: boolean, allowed: Allowed }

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

const readScreen = ({ id, name, key, url, home = false, model }: Record<string, unknown>, i: number): Screen => {
  need(typeof id === 'string' && /^[a-z0-9-]{1,32}$/.test(id), `Screen ${i + 1} needs an "id" of small letters, digits and dashes.`)
  need(id !== PRETEND, `The id "${PRETEND}" is taken by the pretend screen.`)
  need(typeof name === 'string' && name, `Screen "${id}" needs a "name".`)
  need(typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key), `Screen "${id}" needs a "key" of 64 hex digits. Make one with: openssl rand -hex 32`)
  need(isWebPage(url), `Screen "${id}" needs a "url" that starts with http:// or https://.`)
  need(typeof home === 'boolean', `"home" of screen "${id}" must be true or false.`)
  return { id: id as string, name: name as string, key: Buffer.from(key as string, 'hex'), url: url as string, home: home as boolean, panel: panelOf(model) }
}

const readHome = ({ access, mayChange = false, allowed }: Record<string, unknown>): HomeSettings => {
  need(typeof access === 'string' && access, '"home" needs "access": the file with the address and token of Home Assistant.')
  need(typeof mayChange === 'boolean', '"mayChange" must be true or false.')
  return { access: access as string, mayChange: mayChange as boolean, allowed: readAllowed(allowed) }
}

/** The pretend screen is only the url of its page, or { "url": "...", "home": true, "model": "trmnl" }. */
const readPretend = (pretend: unknown): Screen | null => {
  if (pretend === undefined) return null
  const { url, home = false, model } = typeof pretend === 'string' ? { url: pretend } : Object(pretend)
  need(isWebPage(url) && typeof home === 'boolean', '"pretend" must be a url that starts with http:// or https://. Leave it out if you do not need a pretend screen.')
  return { id: PRETEND, name: 'Pretend screen', key: randomBytes(32), url, home, panel: panelOf(model) }
}

/** Reads the text of screens.json. Errors say what to change and never show a key. */
export const readSettings = (text: string): Settings => {
  const { port, screens, ...more } = parse(text)
  need(Number.isInteger(port) && port > 0 && port < 65536, '"port" must be a number, like 4180.')
  need(Array.isArray(screens), '"screens" must be a list. It may be empty.')
  const list = screens.map((screen: unknown, i: number) => readScreen(Object(screen), i))
  need(new Set(list.map(({ id }: Screen) => id)).size === list.length, 'Two screens have the same id.')
  const pretend = readPretend(more.pretend)
  const home = more.home === undefined ? null : readHome(Object(more.home))
  need(home || ![...list, pretend].some((one) => one?.home), 'A screen has "home": true, but there is no "home" with what it may see.')
  return { port, screens: list, pretend, home }
}
