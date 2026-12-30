import { createHash, randomBytes } from 'node:crypto'
import { hostname } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import * as v from 'valibot'
import { maybe, read, readOr } from '@elsmr/aplat-core'
import { forgetOwn, readOwn, writeOwn } from './user.ts'

/** The Aplat that this computer may use. `key` opens it, so it is only in a file of the user, never in the folder of a dashboard. */
const LOGIN = v.object({ address: v.string(), key: v.string() })
export type Login = v.InferOutput<typeof LOGIN>

const PORT = 4180
const LOOK_AGAIN = 1500
const FILE = 'login.json'

export const readLogin = (): Login | null => {
  const own = readOwn(FILE)
  return v.is(LOGIN, own) ? own : null
}

/** As someone types it, like 192.168.0.5. Without a port it is that of Aplat. */
export const readAddress = (typed: string): string => {
  const text = typed.trim()
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `http://${text}`)
  if (!url?.hostname || url.username || url.password || !text) throw new Error('Give the address at which you open Aplat, like 192.168.0.5:4180.')
  const hasPort = url.port !== '' || url.protocol === 'https:' || /:80\/?$/.test(text)
  return `${url.protocol}//${url.hostname}${hasPort ? (url.port && `:${url.port}`) : `:${PORT}`}`
}

const PROBLEM = v.object({ problem: maybe(v.string()) })
const ASKED = v.object({ id: v.string(), sign: v.string() })
const STATE = v.object({ state: v.string() })
const STRANGE = 'This does not answer like an Aplat. Is the address right?'

/** It was taken out in the app. */
class Removed extends Error {}
/** Asks this Aplat. The key goes nowhere else, also when it sends us on. Fails in words. */
export const askAplat = async ({ address, key }: Omit<Login, 'key'> & { key?: string }, path: string, options: { method?: string, body?: string | Uint8Array<ArrayBuffer>, headers?: Record<string, string> } = {}): Promise<Response> => {
  const answer = await fetch(`${address}${path}`, { ...options, redirect: 'error', headers: { ...options.headers, ...(key && { authorization: `Bearer ${key}` }) } })
    .catch(() => { throw new Error(`There is no Aplat that answers at ${address}.`) })
  if (answer.ok) return answer
  const { problem } = readOr(PROBLEM, await answer.text(), { problem: null })
  if (answer.status === 401) throw new Removed(`This computer may not use ${address} any more. Ask again with: npx @elsmr/aplat login`)
  throw new Error(problem ?? `${address} does not understand this. Is it an Aplat, and as new as this command?`)
}

/** Asks to come in, and waits until somebody says yes or no in the app. */
export const login = async (typed: string, { say, open }: { say: (text: string) => void, open: (address: string) => void }) => {
  const mine = { address: readAddress(typed), key: randomBytes(32).toString('base64url') }
  const name = `aplat on ${hostname().replace(/\.local$/, '')}`.replace(/[^\p{L}\p{N}\p{P} ]/gu, '').slice(0, 60)
  // Only the hash, because the first request comes before anybody knows who answers there.
  const asked = await askAplat({ address: mine.address }, '/door/computers', { method: 'POST', body: JSON.stringify({ name, hash: createHash('sha256').update(mine.key).digest('hex') }) })
  const { id, sign } = read(ASKED, await asked.json(), STRANGE)
  const page = `${mine.address}/settings/access`
  say(`Say yes to ${sign} in Aplat: ${page}`)
  open(page)
  for (;;) {
    await wait(LOOK_AGAIN)
    const { state } = read(STATE, await (await askAplat(mine, `/door/computers/${id}`)).json(), STRANGE)
    if (state === 'no') throw new Error('Somebody said no in Aplat.')
    if (state === 'yes') break
  }
  writeOwn(FILE, `${JSON.stringify(mine)}\n`)
  return { address: mine.address }
}

/** Aplat forgets this computer, and this computer the key. */
export const logout = async () => {
  const known = readLogin()
  if (!known) return { address: null, isTold: false }
  const isTold = await askAplat(known, '/computer', { method: 'DELETE' }).then(() => true, (error) => error instanceof Removed)
  forgetOwn(FILE)
  return { address: known.address, isTold }
}
