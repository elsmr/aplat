import * as v from 'valibot'
import { LOOSELY, read, readJson } from '../../contract.ts'
import { signInOf, tokenFrom } from './sign-in.ts'
import type { Wants } from './sign-in.ts'
import { MOST_FOR_PICTURE, PICTURES, bytesOf, typeOf } from '../../things/kinds.ts'
import type { SecretFile } from '../../things/kinds.ts'

/** An app at an address. `send` says how it wants the key: "Authorization: Bearer {key}", or "?appid={key}" behind every address. After a sign-in `key` is the newest token, and `token` gives it, or another one than was refused. */
export type Door = { url: string, key: string, send: string, token?: (refused?: string) => Promise<string> }

export const USUAL_SEND = 'Authorization: Bearer {key}'
const SEND = /^(?:([\w-]+): |\?([\w.-]+)=)([\x20-\x7e]*\{key\}[\x20-\x7e]*)$/
const MOST_FOR_ANSWER = 25_000

const HOW_SEND = `"send" says how the app wants the key, like "${USUAL_SEND}", "X-Api-Key: {key}" or "?key={key}".`
const [HOW_URL, HOW_KEY] = ['The address must start with http:// or https://.', 'The key has a character that cannot be in a key.']
const SECRET = v.pipe(LOOSELY, v.object({
  url: v.pipe(v.string(HOW_URL), v.regex(/^https?:/, HOW_URL), v.url(HOW_URL)),
  key: v.nullish(v.string(HOW_KEY), ''),
  send: v.optional(v.pipe(v.string(HOW_SEND), v.regex(SEND, HOW_SEND)), USUAL_SEND),
  /** Not in the file itself: it is that file, to write a newer token in it. */
  file: v.optional(v.custom<SecretFile>((one) => typeof one === 'object')),
}))

/** A problem with it never shows what is in it: the address can be a secret too. */
export const doorOf = (secret: unknown): Door => {
  const { url, key: given, send, file } = read(SECRET, secret)
  const signIn = signInOf(secret)
  const key = given || (signIn?.access ?? '')
  if (!/^[\x21-\x7e]*$/.test(key)) throw new Error(HOW_KEY)
  return { url, key, send, ...(signIn && file && { token: (refused?: string) => tokenFrom(file, refused) }) }
}

/** The app wants a key, another key, or that someone signs in. `wants` is there when we came without a key. */
export class Refused extends Error {
  wants: Wants | null
  constructor(message: string, wants: Wants | null = null) {
    super(message)
    this.wants = wants
  }
}

/** An app can repeat the key in its answer, and a page must never see it. */
export const withoutKey = ({ key }: Door, text: string) => (key.length < 6 ? text : text.replaceAll(key, '(key)'))

/** Asks the app itself and nobody else: it follows no redirect, because the key would go along. */
export const ask = async (door: Door, address: URL, how: { method?: string, body?: unknown, headers?: Record<string, string>, signal?: AbortSignal } = {}, refused?: string): Promise<Response> => {
  if (door.token) door.key = await door.token(refused)
  const { url, key, send } = door
  const { method = 'GET', body, headers = {}, signal } = how
  if (address.origin !== new URL(url).origin) throw new Error('This is not the address of the app.')
  const [, header, name, pattern] = send.match(SEND)!
  const value = pattern.replace('{key}', () => key)
  const to = new URL(address)
  if (key && name) to.searchParams.set(name, value)
  const tooLate = AbortSignal.timeout(MOST_FOR_ANSWER)
  const answer = await fetch(to, {
    method, redirect: 'manual', signal: signal ? AbortSignal.any([signal, tooLate]) : tooLate, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...headers, ...(key && header && { [header]: value }) },
  }).catch(() => { throw new Error(tooLate.aborted ? 'The app does not answer.' : 'There is no connection to the app.') })
  if (answer.status !== 401 && answer.status !== 403) return answer
  await answer.body?.cancel()
  if (door.token && answer.status === 401 && refused === undefined) return ask(door, address, how, key)
  if (door.token) throw new Refused(answer.status === 403 ? 'You did not allow this when you signed in to this app.' : 'The app does not accept the sign-in.')
  if (key) throw new Refused(answer.status === 403 ? 'The app does not allow this with this key.' : 'The app does not accept the key.')
  const challenge = answer.headers.get('www-authenticate') ?? ''
  throw new Refused(/resource_metadata/i.test(challenge) ? 'The app wants you to sign in.' : 'The app wants a key.', { url, challenge })
}

export const pictureText = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString('base64')}`

const parsed = (text: string): unknown => {
  try {
    return readJson(v.unknown(), text)
  } catch {
    return text
  }
}

/** What is in an answer: JSON, a picture as the address for an `img`, or else text. Null when there is nothing. */
export const contentOf = async (door: Door, answer: Response): Promise<unknown> => {
  const bytes = await bytesOf(answer)
  const type = typeOf(answer)
  if (PICTURES.includes(type) && bytes.length <= MOST_FOR_PICTURE) return pictureText(type, bytes)
  return bytes.length ? parsed(withoutKey(door, bytes.toString())) : null
}
export const readText = (door: Door, text: string) => parsed(withoutKey(door, text))
