import { MOST_FOR_PICTURE, PICTURES, bytesOf, typeOf } from '../../things/kinds.ts'

/** An app at an address. `send` says how it wants the key: "Authorization: Bearer {key}", or "?appid={key}" behind every address. */
export type Door = { url: string, key: string, send: string }

export const USUAL_SEND = 'Authorization: Bearer {key}'
const SEND = /^(?:([\w-]+): |\?([\w.-]+)=)([\x20-\x7e]*\{key\}[\x20-\x7e]*)$/
const MOST_FOR_ANSWER = 25_000

/** A problem with it never shows what is in it: the address can be a secret too. */
export const doorOf = (secret: unknown): Door => {
  const { url, key = '', send = USUAL_SEND } = Object(secret)
  if (typeof url !== 'string' || !/^https?:/.test(url) || !URL.canParse(url)) throw new Error('The address must start with http:// or https://.')
  if (typeof key !== 'string' || !/^[\x21-\x7e]*$/.test(key)) throw new Error('The key has a character that cannot be in a key.')
  if (typeof send !== 'string' || !SEND.test(send)) throw new Error(`"send" says how the app wants the key, like "${USUAL_SEND}", "X-Api-Key: {key}" or "?key={key}".`)
  return { url, key, send }
}

/** The app wants a key, another key, or that someone signs in. */
export class Refused extends Error {}

/** An app can repeat the key in its answer, and a page must never see it. */
export const withoutKey = ({ key }: Door, text: string) => (key.length < 6 ? text : text.replaceAll(key, '(key)'))

/** Asks the app itself and nobody else: it follows no redirect, because the key would go along. */
export const ask = async ({ url, key, send }: Door, address: URL, { method = 'GET', body, headers = {}, signal }: { method?: string, body?: unknown, headers?: Record<string, string>, signal?: AbortSignal } = {}) => {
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
  const wantsSignIn = /resource_metadata/i.test(answer.headers.get('www-authenticate') ?? '')
  throw new Refused(key ? (answer.status === 403 ? 'The app does not allow this with this key.' : 'The app does not accept the key.') : wantsSignIn ? 'The app wants you to sign in, and that does not work here yet. Some of these apps also take a key.' : 'The app wants a key.')
}

export const pictureText = (type: string, bytes: Buffer) => `data:${type};base64,${bytes.toString('base64')}`

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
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
