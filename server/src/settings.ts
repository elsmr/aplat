import { randomBytes } from 'node:crypto'

export type Screen = { id: string, name: string, key: Buffer, url: string }
export type Settings = { port: number, screens: readonly Screen[], pretend: Screen | null }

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

const readScreen = ({ id, name, key, url }: Record<string, unknown>, i: number): Screen => {
  need(typeof id === 'string' && /^[a-z0-9-]{1,32}$/.test(id), `Screen ${i + 1} needs an "id" of small letters, digits and dashes.`)
  need(id !== PRETEND, `The id "${PRETEND}" is taken by the pretend screen.`)
  need(typeof name === 'string' && name, `Screen "${id}" needs a "name".`)
  need(typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key), `Screen "${id}" needs a "key" of 64 hex digits. Make one with: openssl rand -hex 32`)
  need(isWebPage(url), `Screen "${id}" needs a "url" that starts with http:// or https://.`)
  return { id: id as string, name: name as string, key: Buffer.from(key as string, 'hex'), url: url as string }
}

/** Reads the text of screens.json. Errors say what to change and never show a key. */
export const readSettings = (text: string): Settings => {
  const { port, screens, pretend } = parse(text)
  need(Number.isInteger(port) && port > 0 && port < 65536, '"port" must be a number, like 4180.')
  need(Array.isArray(screens), '"screens" must be a list. It may be empty.')
  need(pretend === undefined || isWebPage(pretend), '"pretend" must be a url that starts with http:// or https://. Leave it out if you do not need a pretend screen.')
  const list = screens.map((screen: unknown, i: number) => readScreen(Object(screen), i))
  need(new Set(list.map(({ id }: Screen) => id)).size === list.length, 'Two screens have the same id.')
  return { port, screens: list, pretend: pretend ? { id: PRETEND, name: 'Pretend screen', key: randomBytes(32), url: pretend } : null }
}
