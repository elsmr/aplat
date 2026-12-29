import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import { isIPv4 } from 'node:net'
import { isAtHome } from './connections/app/sign-in.ts'
import { oneAtATime } from './dashboards/store.ts'

const MINUTE = 60_000
/** Nobody takes one for another, and they make no words. */
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'
const LENGTH = 8
const CODE_LASTS = 10 * MINUTE
/** For everybody together. At this pace one of the 25 billion codes is never guessed in time. */
const MOST_TRIES = 10
const COOKIE = 'aplat'
/** The longest that browsers keep one. */
const COOKIE_LASTS = 400 * 24 * 3600

/** An `agent` gets no further than `/mcp`. */
export type Device = { id: string, name: string, kind: 'browser' | 'agent', since: string }
type Known = Device & { hash: string }
/** `from` is the address of who asks. */
type Wish = { method: string, path: string, headers: IncomingHttpHeaders, body: string, from: string }
type Answer = { code: number, type: string, body: string, more?: Record<string, string> }

export class TooManyTries extends Error {}

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex')
const newKey = () => randomBytes(32).toString('base64url')
const newCode = () => Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('')
const plain = (code: string) => code.toUpperCase().replace(/[^A-Z]/g, '')
const readable = (code: string) => `${code.slice(0, LENGTH / 2)}-${code.slice(LENGTH / 2)}`

const cookieIn = (headers: IncomingHttpHeaders) => headers.cookie?.split(/; */).find((one) => one.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
const keyIn = (headers: IncomingHttpHeaders) => headers.authorization?.match(/^Bearer (\S+)$/)?.[1]

const nameOf = (agent = '') => {
  const browser = [['Edg', 'Edge'], ['Firefox', 'Firefox'], ['Chrome', 'Chrome'], ['Safari', 'Safari']].find(([sign]) => agent.includes(sign))?.[1] ?? 'A browser'
  const system = [['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['Macintosh', 'Mac'], ['Windows', 'Windows'], ['Linux', 'Linux']].find(([sign]) => agent.includes(sign))?.[1]
  return system ? `${browser} on ${system}` : browser
}

/** Nobody can buy a name with one of these ends, so none of them leads here from a page of the internet. */
const HOME_NAME = /^([a-z0-9-]+|[a-z0-9.-]+\.(local|lan|home|internal|localdomain|home\.arpa))$/i
/**
 * Whether this comes straight from somebody at home, who opened Aplat by its number or by a name that only exists there. A page
 * of somebody else can let its own name lead to a number at home, and then its requests look like ours. Behind a proxy nobody can tell.
 */
const isFromHome = ({ host = '', forwarded, 'x-forwarded-for': passedOn, 'x-real-ip': real }: IncomingHttpHeaders, from: string) => {
  const name = host.replace(/:\d+$/, '')
  return [forwarded, passedOn, real].every((one) => one === undefined) && isAtHome(from) && (isIPv4(name) ? isAtHome(name) : HOME_NAME.test(name))
}

const HTML = 'text/html; charset=utf-8'
const POLICY = { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" }
const CODE = `<form method="post" action="/door"><label>Code <input name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false"></label> <button>Open</button></form>
<form method="post" action="/door/code"><button>Show me a code</button></form>`
const FIRST = '<form method="post" action="/door/first"><button>Start</button></form>'
const page = (title: string, said: string, forms: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Aplat</title>
<style>
  :root { color-scheme: light dark }
  body { margin: 0; min-height: 100vh; display: grid; place-content: center; padding: 24px; box-sizing: border-box; font: 17px/1.5 system-ui, sans-serif }
  main { max-width: 26em } h1 { font-size: 1.6em; line-height: 1.2; margin: 0 } form { margin: 20px 0 0 }
  input, button { font: inherit; height: 48px; box-sizing: border-box; border: 1px solid; border-radius: 10px; padding: 0 16px; background: none; color: inherit }
  input { width: 10em; letter-spacing: .1em; text-transform: uppercase }
</style>
<main><h1>${title}</h1><p role="status">${said}</p>
${forms}</main>`

/** Lets in who is not at the computer of the server: with a code that only somebody at home can see, and then with a key that stays in their browser. `tell` shows a code, or takes it away with null.
 * The first browser of an Aplat that `isNew` needs no code. `begun` writes down that it is not new any more. */
export const openDoor = ({ kept, keep, tell, isNew, begun }: { kept: unknown, keep: (all: readonly Known[]) => Promise<void>, tell: (code: string | null) => void, isNew: boolean, begun: () => Promise<void> }) => {
  let known: readonly Known[] = Array.isArray(kept) ? kept : []
  let code: { text: string, until: number, toldAt: number } | null = null
  let tries: readonly number[] = []
  let isFree = isNew
  const inTurn = oneAtATime()

  const become = (change: (all: readonly Known[]) => readonly Known[]) => inTurn(async () => {
    const next = change(known)
    await keep(next)
    known = next
  })
  /** True for one only, and never again: it is written down before anybody gets in. */
  const begin = async () => {
    if (!isFree) return false
    isFree = false
    try {
      await begun()
    } catch (error) {
      isFree = true
      throw error
    }
    return true
  }
  const add = async (name: string, kind: Device['kind']) => {
    const key = newKey()
    const device: Device = { id: randomUUID(), name, kind, since: new Date().toISOString() }
    await become((all) => [...all, { ...device, hash: hashOf(key) }])
    return { key, device }
  }
  const who = (headers: IncomingHttpHeaders): Device['kind'] | null => {
    const isKnown = (key: string | undefined, kind: Device['kind']) => key !== undefined && known.some((one) => one.kind === kind && one.hash === hashOf(key))
    if (isKnown(cookieIn(headers), 'browser')) return 'browser'
    return isKnown(keyIn(headers), 'agent') ? 'agent' : null
  }

  const ask = () => {
    const now = Date.now()
    if (!code || code.until < now) code = { text: newCode(), until: now + CODE_LASTS, toldAt: -Infinity }
    if (now - code.toldAt < MINUTE) return
    code = { ...code, toldAt: now }
    tell(readable(code.text))
  }
  /** Returns the key of a new device. A code opens only once. */
  const enter = async (given: string, name: string) => {
    const now = Date.now()
    tries = tries.filter((moment) => now - moment < MINUTE)
    if (tries.length >= MOST_TRIES) throw new TooManyTries('Too many codes in this minute. Wait a moment.')
    tries = [...tries, now]
    if (!code || code.until < now || plain(given) !== code.text) throw new Error('That is not the code. It works for ten minutes, and only once.')
    code = null
    tell(null)
    await begin()
    return (await add(name, 'browser')).key
  }

  const problem = (status: number, text: string): Answer => ({ code: status, type: 'application/json', body: JSON.stringify({ problem: text }) })
  const show = (status: number, said: string): Answer => ({ code: status, type: HTML, body: page('Is this your Aplat?', said, CODE), more: POLICY })
  const letIn = (key: string): Answer => ({ code: 303, type: HTML, body: '', more: { location: '/', 'set-cookie': `${COOKIE}=${key}; Path=/; Max-Age=${COOKIE_LASTS}; HttpOnly; SameSite=Lax` } })

  return {
    who,
    /** Somebody uses it without this door, on its own computer. Then it is theirs, and nobody else is the first. */
    begin,
    /** For everybody who is not let in. */
    answer: async ({ method, path, headers, body, from }: Wish): Promise<Answer> => {
      const route = `${method} ${path}`
      if (path === '/mcp') return problem(401, 'This needs the key of an agent, as "Authorization: Bearer <key>". Aplat makes one for you.')
      if (route === 'POST /door/first') {
        const isAllowed = headers.origin === `http://${headers.host}` && isFromHome(headers, from) && await begin()
        return isAllowed ? letIn((await add(nameOf(headers['user-agent']), 'browser')).key) : show(401, 'Somebody opened this Aplat before, so this browser needs a code.')
      }
      if (route === 'POST /door/code') {
        ask()
        return show(200, 'The code is on your screens for a minute, and in the log of Aplat.')
      }
      if (route === 'POST /door') {
        try {
          const key = await enter(new URLSearchParams(body).get('code') ?? '', nameOf(headers['user-agent']))
          return letIn(key)
        } catch (error) {
          return show(error instanceof TooManyTries ? 429 : 401, (error as Error).message)
        }
      }
      if (method === 'GET' && headers.accept?.includes('text/html') && isFree) {
        if (isFromHome(headers, from)) return { code: 200, type: HTML, body: page('This Aplat is new', 'It is yours when you start it here. This browser can then open it, and every other one needs a code.', FIRST), more: POLICY }
        return show(401, 'This Aplat is new. Open it by its number, like http://192.168.0.5:4180, and you need no code.')
      }
      if (method === 'GET' && headers.accept?.includes('text/html')) return show(401, 'Then type its code once. After that this browser can open it.')
      return problem(401, 'Open Aplat in this browser and type the code first.')
    },
    /** The commands under `/api/devices`, for who is in. Null for any other. */
    manage: async (method: string, path: string, body: string): Promise<{ code: number, body: object } | null> => {
      const place = path.match(/^\/api\/devices(?:\/([0-9a-f-]{36}))?$/)
      if (!place) return null
      const id = place[1]
      if (method === 'GET' && !id) return { code: 200, body: known.map(({ hash, ...device }) => device) }
      if (method === 'POST' && !id) {
        const { name } = Object(JSON.parse(body || '{}'))
        if (typeof name !== 'string' || !name.trim() || name.length > 60) return { code: 400, body: { problem: 'Give the agent a "name" of at most 60 letters.' } }
        const { key, device } = await add(name.trim(), 'agent')
        return { code: 200, body: { ...device, key } }
      }
      if (method === 'DELETE' && known.some((one) => one.id === id)) {
        await become((all) => all.filter((one) => one.id !== id))
        return { code: 200, body: {} }
      }
      return null
    },
  }
}
