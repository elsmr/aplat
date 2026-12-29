import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

/** The Aplat that this computer may use. `key` opens it, so it is only in a file of the user, never in the folder of a dashboard. */
export type Login = { address: string, key: string }

const PORT = 4180
const LOOK_AGAIN = 1500
const { env } = process
const FOLDER = join(process.platform === 'win32' && env.APPDATA ? env.APPDATA : env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'aplat')
const FILE = join(FOLDER, 'login.json')

export const readLogin = (): Login | null => {
  try {
    const { address, key } = JSON.parse(readFileSync(FILE, 'utf8'))
    return typeof address === 'string' && typeof key === 'string' ? { address, key } : null
  } catch {
    return null
  }
}
const writeLogin = (login: Login) => {
  mkdirSync(FOLDER, { recursive: true, mode: 0o700 })
  const next = `${FILE}.new`
  rmSync(next, { force: true })
  writeFileSync(next, `${JSON.stringify(login)}\n`, { mode: 0o600, flag: 'wx' })
  chmodSync(next, 0o600)
  renameSync(next, FILE)
}

/** As someone types it, like 192.168.0.5. Without a port it is that of Aplat. */
export const readAddress = (typed: string): string => {
  const text = typed.trim()
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `http://${text}`)
  if (!url?.hostname || url.username || url.password || !text) throw new Error('Give the address at which you open Aplat, like 192.168.0.5:4180.')
  const hasPort = url.port !== '' || url.protocol === 'https:' || /:80\/?$/.test(text)
  return `${url.protocol}//${url.hostname}${hasPort ? (url.port && `:${url.port}`) : `:${PORT}`}`
}

/** Asks this Aplat. The key goes nowhere else, also when it sends us on. Fails in words. */
export const askAplat = async ({ address, key }: Omit<Login, 'key'> & { key?: string }, path: string, options: { method?: string, body?: string | Uint8Array<ArrayBuffer>, headers?: Record<string, string> } = {}): Promise<Response> => {
  const answer = await fetch(`${address}${path}`, { ...options, redirect: 'error', headers: { ...options.headers, ...(key && { authorization: `Bearer ${key}` }) } })
    .catch(() => { throw new Error(`There is no Aplat that answers at ${address}.`) })
  if (answer.ok) return answer
  const { problem } = await answer.json().catch(() => ({})) as { problem?: string }
  if (answer.status === 401) throw new Error(`This computer may not use ${address} any more. Ask again with: aplat login`)
  throw new Error(problem ?? `${address} does not understand this. Is it an Aplat, and as new as this command?`)
}

/** Asks to come in, and waits until somebody says yes or no in the app. */
export const login = async (typed: string, { say, open }: { say: (text: string) => void, open: (address: string) => void }) => {
  const mine = { address: readAddress(typed), key: randomBytes(32).toString('base64url') }
  const name = `aplat on ${hostname().replace(/\.local$/, '')}`.replace(/[^\p{L}\p{N}\p{P} ]/gu, '').slice(0, 60)
  // Only the hash, because the first request comes before anybody knows who answers there.
  const asked = await askAplat({ address: mine.address }, '/door/computers', { method: 'POST', body: JSON.stringify({ name, hash: createHash('sha256').update(mine.key).digest('hex') }) })
  const { id, sign } = await asked.json() as { id: string, sign: string }
  const page = `${mine.address}/settings/access`
  say(`Say yes to ${sign} in Aplat: ${page}`)
  open(page)
  for (;;) {
    await wait(LOOK_AGAIN)
    const { state } = await (await askAplat(mine, `/door/computers/${id}`)).json() as { state: string }
    if (state === 'no') throw new Error('Somebody said no in Aplat.')
    if (state === 'yes') break
  }
  writeLogin(mine)
  return `This computer can use ${mine.address} now. "aplat dev" has Live beside the made-up data.`
}

/** Aplat forgets this computer, and this computer the key. */
export const logout = async () => {
  const known = readLogin()
  if (!known) return 'This computer is not connected to an Aplat.'
  const isTold = await askAplat(known, '/computer', { method: 'DELETE' }).then(() => true, () => false)
  rmSync(FILE, { force: true })
  return isTold ? `This computer cannot use ${known.address} any more.` : `The key is gone from this computer. ${known.address} does not answer, so remove this computer there too, under Settings, Access.`
}
