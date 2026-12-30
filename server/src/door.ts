import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import { isIPv4 } from 'node:net'
import * as v from 'valibot'
import type { Answers, Wish } from './api.ts'
import { listOf, readJson } from '@elsmr/aplat-core'
import { oneAtATime } from './dashboards/store.ts'
import { asked } from './requests.ts'
import { isNameOfAplat } from './names.ts'
import { isHomeNumber } from './reach.ts'
import { isApp } from './supervisor.ts'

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

/** How long a computer waits for a yes, and how many can at once. One that does not ask any more is gone. */
const WISH_LASTS = 10 * MINUTE
const ASKS_AGAIN = 15_000
const MOST_WISHES = 5
const MOST_FROM_ONE = 2
const SIGN_LENGTH = 4

/** An `agent` gets no further than `/mcp`, and a `computer`, that has the command aplat, no further than `/computer`. */
const KNOWN = v.object({ id: v.string(), name: v.string(), kind: v.picklist(['browser', 'agent', 'computer']), since: v.string(), hash: v.string() })
export type Known = v.InferOutput<typeof KNOWN>
export type Device = Omit<Known, 'hash'>
/** Those in the file of the devices. */
export const devicesIn = (kept: unknown) => listOf(KNOWN, kept)
const HOW_WISH = 'A computer asks with its "name" and the "hash" of its key.'
const WISH = v.object({ name: v.pipe(v.string(HOW_WISH), v.regex(/^[\p{L}\p{N}\p{P} ]{1,60}$/u, HOW_WISH)), hash: v.pipe(v.string(HOW_WISH), v.regex(/^[0-9a-f]{64}$/, HOW_WISH)) })
/** `from` is the address of who asks. */
type Request = { method: string, path: string, headers: IncomingHttpHeaders, body: string, from: string }
/** A computer that asks. `hash` is of the key that the computer made for itself, and that nobody else ever has. */
type Waiting = Wish & { hash: string, from: string, until: number, seen: number, state: 'waits' | 'saves' | 'yes' | 'no' }
type Answer = { code: number, type: string, body: string, more?: Record<string, string> }

export class TooManyTries extends Error {}

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex')
const newKey = () => randomBytes(32).toString('base64url')
const newCode = (length = LENGTH) => Array.from({ length }, () => LETTERS[randomInt(LETTERS.length)]).join('')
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
  return [forwarded, passedOn, real].every((one) => one === undefined) && isHomeNumber(from) && (isIPv4(name) ? isHomeNumber(name) : HOME_NAME.test(name))
}

const HTML = 'text/html; charset=utf-8'
export const POLICY = { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" }
const CODE = `<form method="post" action="/door"><label>Code <input name="code" required autofocus autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="BCDF-GHJK"></label> <button class="first">Open</button></form>
<p>Why? Aplat can switch things in your home, so not everyone on your Wi-Fi may open it. You do this once on each device.</p>
<form method="post" action="/door/code"><button>Show the code again</button></form>`
/** Without a screen it is only in the log, and people find that only when they know how Aplat runs. */
const IN_LOG = isApp ? 'In Home Assistant you open Aplat without a code, in the menu at the side. For this address the code is in the log: in Home Assistant, Settings, Apps, Aplat, Log.'
  : 'The code is in the log of Aplat. With Docker you see it with <code>docker compose logs --tail 50</code>, on the computer that Aplat runs on, in the folder <code>aplat</code>.'
const escaped = (text: string) => text.replace(/[&<>"]/g, (one) => `&#${one.charCodeAt(0)};`)
/** What to look for. It is no real code. */
const GLASS = '<div class="glass" aria-hidden="true">Code for a new device<b>BCDF-GHJK</b></div>'
/** Where somebody finds the code. `screens` are the names of those that can show it. */
const whereFor = (screens: readonly string[]) => {
  const [first, ...others] = screens.map(escaped)
  if (!first) return { glass: '', title: 'Aplat needs a code', said: `${IN_LOG} Type it here to use Aplat on this device.` }
  const names = others.length ? `${[first, ...others.slice(0, -1)].join(', ')} and ${others.at(-1)}` : first
  return { glass: GLASS, title: others.length ? 'Look at one of your screens' : `Look at your screen ${first}`, said: `${others.length ? `${names} show` : 'It shows'} a code for a minute. Type it here to use Aplat on this device.` }
}
const FIRST = '<form method="post" action="/door/first"><button>Start</button></form>'
/** A page of Aplat without the app. */
export const plainPage = (title: string, said: string, forms = '', beside = '') => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Aplat</title>
<style>
  :root { color-scheme: light dark; --ground: light-dark(#eee, #222); --text: light-dark(#000, #fff) }
  body { margin: 0; min-height: 100vh; display: grid; place-content: center; padding: 24px; box-sizing: border-box; font: 17px/1.5 system-ui, sans-serif; background: var(--ground); color: var(--text) }
  main { max-width: 28em } h1 { font-size: 1.6em; line-height: 1.2; margin: 0 } form { margin: 20px 0 0 }
  input, button { font: inherit; height: 48px; box-sizing: border-box; border: 1px solid; border-radius: 6px; padding: 0 16px; background: none; color: inherit }
  .first { background: var(--text); color: var(--ground); font-weight: 650 } main > p { max-width: 28em }
  .glass { background: #dfe0d9; color: #414141; border: 14px solid light-dark(#dcdcdc, #4a4a4a); border-radius: 6px; aspect-ratio: 4 / 3; width: min(22em, 100%); box-sizing: border-box; display: grid; place-content: center; text-align: center } .glass b { font-size: 1.8em; letter-spacing: .04em }
  @media (min-width: 900px) { body:has(.glass) { grid-template-columns: 28em 22em; gap: 56px; align-items: center } }
  input { width: 11em; letter-spacing: .1em; text-transform: uppercase }
</style>
<main><h1>${title}</h1><p role="status">${said}</p>
${forms}</main>${beside}`

/** Lets in who is not at the computer of the server: with a code that only somebody at home can see, and then with a key that stays in their browser. `tell` shows a code, or takes it away with null, and `screens` are the names of those that can show one now.
 * The first browser of an Aplat that `isNew` needs no code. `begun` writes down that it is not new any more, and `owned` hears who it is. `removed` hears of each that may not come in any more. */
export const openDoor = ({ kept, keep, tell, screens, isNew, begun, owned, removed = () => {} }: { kept: unknown, keep: (all: readonly Known[]) => Promise<void>, tell: (code: string | null) => void, screens: () => readonly string[], isNew: boolean, begun: () => Promise<void>, owned: (name: string) => void, removed?: (id: string) => void }) => {
  let known = devicesIn(kept)
  let code: { text: string, until: number, toldAt: number } | null = null
  let tries: readonly number[] = []
  /** Once there was a list of who may come in, it is not new, whatever the settings say. */
  let isFree = isNew && !Array.isArray(kept)
  /** The browser that is becoming the owner. */
  let owner: { key: string, isIn: Promise<Answer> } | null = null
  const inTurn = oneAtATime()

  const become = (change: (all: readonly Known[]) => readonly Known[]) => inTurn(async () => {
    const next = change(known)
    await keep(next)
    known = next
  })
  /** Somebody has it from now on, before that is written down. */
  const take = async <T>(work: () => Promise<T>) => {
    isFree = false
    try {
      return await work()
    } catch (error) {
      isFree = true
      throw error
    }
  }
  const begin = async () => { if (isFree) await take(begun) }
  const put = async (name: string, kind: Device['kind'], hash: string) => {
    const device: Device = { id: randomUUID(), name, kind, since: new Date().toISOString() }
    await become((all) => [...all, { ...device, hash }])
    return device
  }
  const add = async (name: string, kind: Device['kind'], key = newKey()) => ({ key, device: await put(name, kind, hashOf(key)) })
  /** A browser has its key in a cookie, all others say it. */
  const deviceOf = (headers: IncomingHttpHeaders): Known | null => {
    const find = (key: string | undefined, isRight: (kind: Device['kind']) => boolean) => (key === undefined ? undefined : known.find((one) => isRight(one.kind) && one.hash === hashOf(key)))
    return find(cookieIn(headers), (kind) => kind === 'browser') ?? find(keyIn(headers), (kind) => kind !== 'browser') ?? null
  }
  const who = (headers: IncomingHttpHeaders): Device['kind'] | null => deviceOf(headers)?.kind ?? null

  const forget = async (id: string) => {
    await become((all) => all.filter((one) => one.id !== id))
    removed(id)
  }

  let wishes: readonly Waiting[] = []
  const open = () => { wishes = wishes.filter(({ until, seen }) => until >= Date.now() && seen >= Date.now() - ASKS_AGAIN); return wishes }
  const wish = (body: string, from: string): Waiting => {
    const { name, hash } = readJson(WISH, body)
    if (isNameOfAplat(name)) throw new Error('This is the name of Aplat itself. Take another one.')
    const waiting = open().filter(({ state }) => state === 'waits')
    if (waiting.filter((one) => one.from === from).length >= MOST_FROM_ONE || waiting.length >= MOST_WISHES) throw new TooManyTries('Too many computers ask at once. Say yes or no to them in Aplat first.')
    const next: Waiting = { id: randomUUID(), name, sign: newCode(SIGN_LENGTH), since: new Date().toISOString(), hash, from, until: Date.now() + WISH_LASTS, seen: Date.now(), state: 'waits' }
    wishes = [...wishes, next]
    return next
  }
  const decide = async (id: string, isYes: boolean) => {
    const one = open().find((other) => other.id === id && other.state === 'waits')
    if (!one) return false
    const turn = (state: Waiting['state']) => { wishes = wishes.map((other) => (other.id === id ? { ...other, state } : other)) }
    // Before it is written down, so that a second click finds nothing.
    turn(isYes ? 'saves' : 'no')
    if (!isYes) return true
    await put(one.name, 'computer', one.hash).catch((error) => { turn('waits'); throw error })
    turn('yes')
    return true
  }

  const isAsked = () => code !== null && code.until >= Date.now()
  const ask = () => {
    const now = Date.now()
    if (!code || !isAsked()) code = { text: newCode(), until: now + CODE_LASTS, toldAt: -Infinity }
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
  /** With the code on the screens already, so nobody has to ask for it. `problem` is what was wrong with what somebody did before. */
  const show = (status: number, problem = '', name?: string): Answer => {
    // Once for each code, or a page that somebody left open would light up the screens all day.
    if (!isAsked()) ask()
    const { title, said, glass } = whereFor(screens())
    return { code: status, type: HTML, body: plainPage(name ?? title, problem ? `<strong>${problem}</strong> ${said}` : said, CODE, glass), more: POLICY }
  }
  const cookieFor = (key: string) => ({ 'set-cookie': `${COOKIE}=${key}; Path=/; Max-Age=${COOKIE_LASTS}; HttpOnly; SameSite=Lax` })
  const letIn = (key: string): Answer => ({ code: 303, type: HTML, body: '', more: { location: '/', ...cookieFor(key) } })

  /** The key comes with the page and opens nothing yet. So a second click, or one whose answer got lost, comes from the owner and not from somebody else. */
  const secret = randomBytes(32)
  const signed = (key: string) => `${key}.${createHmac('sha256', secret).update(key).digest('base64url')}`
  const isOffered = (key: string) => key.includes('.') && signed(key.split('.')[0]) === key
  const offer = (said: string): Answer => ({ code: 200, type: HTML, body: plainPage('This Aplat is new', said, FIRST), more: { ...POLICY, ...cookieFor(signed(newKey())) } })
  const own = (key: string, name: string) => {
    const isIn = take(() => add(name, 'browser', key)).then(() => {
      owned(name)
      // When this fails, the list of who may come in says it too.
      return begun().catch(() => {})
    }).then(() => letIn(key))
    owner = { key, isIn }
    isIn.catch(() => { owner = null })
    return isIn
  }

  return {
    who, deviceOf, forget,
    /** `/door/computers`, for a computer that asks and then waits. Null for any other address. Pages have no business here. */
    askedBy: (method: string, path: string, headers: IncomingHttpHeaders, body: string, from: string): Answer | null => {
      const [, id] = path.match(/^\/door\/computers(?:\/([0-9a-f-]{36}))?$/) ?? [null]
      if (id === undefined && path !== '/door/computers') return null
      if (headers.origin !== undefined || headers['sec-fetch-site'] !== undefined) return problem(403, 'This is only for the command aplat.')
      const say = (told: object): Answer => ({ code: 200, type: 'application/json', body: JSON.stringify(told) })
      if (method === 'GET' && id) {
        const mine = open().find((one) => one.id === id && one.hash === hashOf(keyIn(headers) ?? ''))
        if (mine) wishes = wishes.map((one) => (one === mine ? { ...one, seen: Date.now() } : one))
        return mine ? say({ state: mine.state === 'saves' ? 'waits' : mine.state }) : problem(404, 'Nobody said yes in time. Ask again.')
      }
      if (method !== 'POST' || id) return problem(405, 'Ask with POST.')
      try {
        const { id, sign } = wish(body, from)
        return say({ id, sign })
      } catch (error) {
        return problem(error instanceof TooManyTries ? 429 : 400, (error as Error).message)
      }
    },
    /** The browser that asks, as it is kept. Null for one that needs no key. */
    knownAs: (headers: IncomingHttpHeaders): Known | null => { const one = deviceOf(headers); return one?.kind === 'browser' ? one : null },
    /** Somebody uses it without this door, on its own computer. Then it is theirs, and nobody else is the first. */
    begin,
    isFree: () => isFree,
    /** For everybody who is not let in. */
    answer: async ({ method, path, headers, body, from }: Request): Promise<Answer> => {
      const route = `${method} ${path}`
      if (path === '/mcp') return problem(401, 'This needs the key of an agent, as "Authorization: Bearer <key>". Aplat makes one for you.')
      if (route === 'POST /door/first') {
        const key = cookieIn(headers) ?? ''
        if (headers.origin !== `http://${headers.host}` || !isFromHome(headers, from)) return show(401, 'This browser needs a code.')
        if (owner?.key === key) return owner.isIn
        if (!isFree) return show(401, 'Somebody opened this Aplat before, so this browser needs a code.')
        return isOffered(key) ? own(key, nameOf(headers['user-agent'])) : offer('Press Start once more. When that does not help, this browser has to allow cookies here.')
      }
      if (route === 'POST /door/code') {
        ask()
        return show(200)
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
        if (isFromHome(headers, from)) return offer('It is yours when you start it here. This browser can then open it, and every other one needs a code.')
        return show(401, 'Open it by its number, like http://192.168.0.5:4180, and you need no code.', 'This Aplat is new')
      }
      // A browser that only loads it ahead has nobody who looks at a screen.
      if (method === 'GET' && headers.accept?.includes('text/html') && !headers['sec-purpose']) return show(401)
      return problem(401, 'Open Aplat in this browser and type the code first.')
    },
    /** The commands under `/api/devices` and `/api/wishes`, for who is in. Null for any other. `isThis` is the browser that asks. */
    manage: async (method: string, path: string, body: string, headers: IncomingHttpHeaders = {}): Promise<{ code: number, body: object } | null> => {
      const [, wished] = path.match(/^\/api\/wishes(?:\/([0-9a-f-]{36}))?$/) ?? [null]
      if (method === 'GET' && path === '/api/wishes') return { code: 200, body: open().filter(({ state }) => state === 'waits').map(({ id, name, sign, since }) => ({ id, name, sign, since })) satisfies Answers['GET wishes'] }
      if (wished && ['POST', 'DELETE'].includes(method)) return await decide(wished, method === 'POST') ? { code: 200, body: {} } : { code: 404, body: { problem: 'It does not ask any more.' } }
      const place = path.match(/^\/api\/devices(?:\/([0-9a-f-]{36}))?$/)
      if (!place) return null
      const id = place[1]
      if (method === 'GET' && !id) return { code: 200, body: known.map(({ hash, ...device }) => ({ ...device, isThis: device.kind === 'browser' && hash === hashOf(cookieIn(headers) ?? '') })) satisfies Answers['GET devices'] }
      if (method === 'POST' && !id) {
        try {
          const { name } = asked('POST devices', body || '{}')
          if (isNameOfAplat(name)) throw new Error('This is the name of Aplat itself. Take another one.')
          const { key, device } = await add(name, 'agent')
          return { code: 200, body: { ...device, key } satisfies Answers['POST devices'] }
        } catch (error) {
          return { code: 400, body: { problem: (error as Error).message } }
        }
      }
      if (method === 'DELETE' && known.some((one) => one.id === id)) {
        await forget(id!)
        return { code: 200, body: {} }
      }
      return null
    },
  }
}
