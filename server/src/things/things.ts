import { readFileSync } from 'node:fs'
import { realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import * as v from 'valibot'
import { readJson } from '@elsmr/aplat-core'
import { foundIn, questionFor, viewOf, wishFor } from './allowed.ts'
import type { Allowed, View, Wish } from './allowed.ts'
import { MOST_FOR_PICTURE, PICTURES } from './connection.ts'
import type { Connection, News, Offered, Screens, SecretFile, Source } from './connection.ts'
import type { Kind, ManyKind } from '@elsmr/aplat-kit'

/** `access` is the name of the file with the secret of a source that needs one. */
export type Configured = { source: Source, settings: unknown, access: string | null }
export type ThingsSettings = { connections: ReadonlyMap<string, Configured>, allowed: Allowed, mayChange: boolean }

/** At most 5 changes a second for each thing. */
const BETWEEN_CHANGES = 200
/** A source that says nothing would hold up everything after it. */
const MOST_FOR_CHANGE = 10_000
const MOST_WAITING = 20
const MOST_PICTURES_WAITING = 100
/** What changes together goes to the pages together. */
const TOGETHER = 50
/** After a connection is opened again, pages keep what they had until all of it had the time to arrive. */
const SETTLING = 3000
/** A home does not tell when it has something new. */
const BETWEEN_LOOKS = 3_600_000
const LOOK_AGAIN = 30_000
/** A page that starts again wants the same, so nothing stops at once. */
const LINGERS = 30_000
/** For signing in and one answer, with a person who waits for it. */
const MOST_FOR_TRYING = 15_000

/** What a page wants. It can wait for a while, so `mayStill` is asked again when it is its turn. */
type Wanted = Pick<Wish, 'action' | 'value' | 'canSkip'> & { mayStill?: () => boolean }
type Waiting = Pick<Wanted, 'action' | 'value' | 'mayStill'> & { end: PromiseWithResolvers<void> }

export const inTime = async <T>(work: Promise<T>, most = MOST_FOR_CHANGE): Promise<T> => {
  const stop = new AbortController()
  const tooLate = wait(most, null, { signal: stop.signal }).then(() => { throw new Error('There is no answer.') })
  tooLate.catch(() => {})
  return Promise.race([work, tooLate]).finally(() => stop.abort())
}

/** Carries out wishes for one thing one by one. One that can be skipped takes the place of the same one before it, and both end together. */
export const oneByOne = (carryOut: (action: string, value: Wish['value'], mayStill?: () => boolean) => Promise<void>, pause = BETWEEN_CHANGES, most = MOST_FOR_CHANGE) => {
  let waiting: readonly Waiting[] = []
  let isBusy = false

  const run = async () => {
    isBusy = true
    while (waiting.length) {
      const [{ action, value, mayStill, end }, ...rest] = waiting
      waiting = rest
      const rested = wait(pause)
      await inTime(carryOut(action, value, mayStill), most).then(end.resolve, end.reject)
      await rested
    }
    isBusy = false
  }

  return ({ action, value, canSkip, mayStill }: Wanted): Promise<void> => {
    const last = waiting.at(-1)
    if (canSkip && last?.action === action) {
      waiting = [...waiting.slice(0, -1), { ...last, value, mayStill }]
      return last.end.promise
    }
    if (waiting.length >= MOST_WAITING) return Promise.reject(new Error('Too much at once.'))
    const end = Promise.withResolvers<void>()
    waiting = [...waiting, { action, value, mayStill, end }]
    if (!isBusy) void run()
    return end.promise
  }
}

/** Its message has a path in it, so it is for the log only. */
class Unreadable extends Error {}
/** The error of JSON.parse shows a part of the text, and that is a secret. */
export const secretIn = (file: string): unknown => {
  try {
    return readJson(v.unknown(), readFileSync(file, 'utf8'))
  } catch {
    throw new Unreadable(`${file} is not there or is not valid JSON.`)
  }
}

/** Whoever reads the file sees the old text or the new one, never a part. A new file needs a `mode`. */
export const replace = async (file: string, text: string, mode?: number) => {
  const real = await realpath(file).catch(() => file)
  await rm(`${real}.new`, { force: true })
  await writeFile(`${real}.new`, text, { mode: mode ?? (await stat(real)).mode, flush: true })
  await rename(`${real}.new`, real)
}

const accessIn = (name: string | null) => {
  if (!name) return null
  const file: SecretFile = { name, read: () => secretIn(name), write: (secret) => replace(name, JSON.stringify(secret), 0o600) }
  return { ...Object(secretIn(name)), file }
}

export const reasonOf = (error: unknown) => String(Object(error).message ?? Object(Object(error).error).message ?? error)

/** Every text in a field `picture`, however deep. */
const picturesIn = (value: unknown): string[] => (typeof value !== 'object' || value === null ? []
  : Object.entries(value).flatMap(([field, one]) => (field === 'picture' && typeof one === 'string' ? [one] : picturesIn(one))))

type Answer<T> = { answer: T } | { problem: string }
const answered = async <T>(work: () => Promise<T>): Promise<Answer<T>> => {
  try {
    return { answer: await work() }
  } catch (error) {
    return { problem: reasonOf(error) }
  }
}

/** Whether a connection works, before it is saved. Fails with the reason. */
export const tryOut = async ({ source, settings }: Pick<Configured, 'source' | 'settings'>, secret: unknown) => {
  const [one] = await inTime(source.list(settings, secret), MOST_FOR_TRYING)
  if (!one) return
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  let said = 'It does not work.'
  const connection = source.open(settings, secret, [one.id], ({ isAway }) => (isAway ? reject(new Error(said)) : resolve()), (text) => { said = text })
  await inTime(promise, MOST_FOR_TRYING).finally(connection.close)
}

/** `latest` is what it said last, which pages may not have yet. `said` is the last text for the log. */
type Opened = { like: string, wanted: readonly string[], connection: Connection | null, latest: News | null, said: string | null, isClosed: boolean }

export type Things = ReturnType<typeof openThings>
export type Home = Pick<Things, 'visit' | 'act'>

/** All things for all pages: what they may see, and what they may change. `screensFor` is what a connection may do for the screens. */
export const openThings = (first: ThingsSettings, say: (who: string, text: string) => void, screensFor: (name: string) => Screens = () => ({})) => {
  /** With the kinds that each wants all of. */
  const listeners = new Map<() => void, readonly ManyKind[]>()
  let current = first
  let opened: ReadonlyMap<string, Opened> = new Map()
  let news: ReadonlyMap<string, News> = new Map()
  let soon: NodeJS.Timeout | undefined
  /** What each connection has, as it said last, and the kinds of which some page that is open wants all. */
  let offered: ReadonlyMap<string, readonly Offered[]> = new Map()
  let sought: ReadonlySet<ManyKind> = new Set()
  let found = foundIn(offered, sought)
  /** Those that are asked now, or did not answer just now. */
  const looking = new Set<string>()

  const tell = () => {
    soon = undefined
    for (const listener of listeners.keys()) listener()
  }
  const tellSoon = () => { soon ??= setTimeout(tell, TOGETHER) }

  const open = (name: string, { source, settings, access }: Configured, like: string, wanted: readonly string[]): Opened => {
    const self: Opened = { like, wanted, connection: null, latest: null, said: null, isClosed: false }
    const before = news.get(name)
    let isSettling = before !== undefined
    const publish = () => {
      if (self.isClosed || isSettling || !self.latest) return
      news = new Map([...news, [name, self.latest]])
      tellSoon()
    }
    if (isSettling) setTimeout(() => { isSettling = false; publish() }, SETTLING)
    const hear = (newest: News) => {
      const isBack = self.latest?.isAway && !newest.isAway
      self.latest = newest
      publish()
      if (isBack && !self.isClosed) void lookIn([name])
    }
    const tellLog = (text: string) => {
      if (self.isClosed) return
      self.said = text
      say(name, text)
    }
    try {
      self.connection = source.open(settings, accessIn(access), wanted, hear, tellLog, screensFor(name))
      if (listeners.size) self.connection.listening?.(true)
    } catch (error) {
      tellLog(`This connection does not work: ${reasonOf(error)}`)
      if (error instanceof Unreadable) self.said = 'Its address or key cannot be read. Fill it in again.'
      hear({ at: null, things: {}, ...before, isAway: true })
    }
    return self
  }
  const close = (one: Opened) => {
    one.isClosed = true
    one.connection?.close()
  }

  /** Takes other settings. Only connections that are different are opened again, and the one that is `changed`, because its secret is not in the settings. */
  const become = (next: ThingsSettings, changed?: string) => {
    const before = opened
    current = next
    offered = new Map([...offered].filter(([name]) => next.connections.has(name) && name !== changed))
    found = foundIn(offered, sought)
    if (changed) looking.delete(changed)
    opened = new Map([...next.connections].map(([name, one]) => {
      const like = JSON.stringify([one.source.kind, one.settings, one.access])
      const wanted = [...new Set([...next.allowed.values(), ...found].filter(({ from }) => from === name).map(({ id }) => id))]
      const old = before.get(name)
      const isSame = old?.like === like && name !== changed
      if (old && isSame && wanted.length === old.wanted.length && wanted.every((id) => old.wanted.includes(id))) return [name, old]
      if (old?.connection?.want && isSame && wanted.length && old.wanted.length) {
        old.wanted = wanted
        old.connection.want(wanted)
        return [name, old]
      }
      if (old) close(old)
      return [name, open(name, one, like, wanted)]
    }))
    for (const [name, old] of before) if (!opened.has(name)) close(old)
    news = new Map([...news].filter(([name]) => opened.get(name)?.wanted.length))
    tellSoon()
    const unseen = [...next.connections.keys()].filter((name) => !offered.has(name))
    if (unseen.length) void lookIn(unseen)
  }

  /** Whether a connection works. One that nothing is chosen from is not followed, so nobody knows. */
  const stateOf = (name: string): { state: 'works' | 'away' | 'starting' | 'unused', awaySince: Date | null, problem: string | null } => {
    const { connection, wanted, latest, said } = opened.get(name)!
    const state = connection && !wanted.length ? 'unused' : connection && !latest ? 'starting' : !latest || latest.isAway ? 'away' : 'works'
    return { state, awaySince: state === 'away' ? latest?.at ?? null : null, problem: state === 'away' ? said : null }
  }
  /** The connections that have actions. */
  const offers = () => [...current.connections].filter(([, { source }]) => source.offers).map(([name, one]) =>
    ({ name, ...one, offer: opened.get(name)?.connection?.offer ?? null, problem: opened.get(name)?.connection ? null : opened.get(name)?.said ?? null }))
  /** What there is to choose from in one connection. */
  const offer = async (name: string) => {
    const { source, settings, access } = current.connections.get(name)!
    return inTime(source.list(settings, accessIn(access)), MOST_FOR_TRYING)
  }
  /** Asks what is there, when some page wants all of a kind, and follows what is new. One that does not answer is asked again, and what it had stays. */
  const lookIn = async (names: readonly string[], isAnyway = false) => {
    if (!sought.size && !isAnyway) return
    const free = names.filter((name) => !looking.has(name) && current.connections.get(name)?.source.kinds.length)
    free.forEach((name) => looking.add(name))
    const all = await Promise.all(free.map(async (name) => [name, await offer(name).catch(() => null)] as const))
    all.filter(([, those]) => those).forEach(([name]) => looking.delete(name))
    const answers = all.flatMap(([name, those]) => (those && current.connections.has(name) ? [[name, those.filter(({ isHidden }) => !isHidden)] as const] : []))
    offered = new Map([...offered, ...answers])
    if (!isDeepStrictEqual(foundIn(offered, sought), found)) become(current)
    const silent = all.filter(([, those]) => !those).map(([name]) => name)
    if (silent.length) setTimeout(() => { silent.forEach((name) => looking.delete(name)); void lookIn(silent) }, LOOK_AGAIN).unref()
  }
  /** Follows all of the kinds that open pages want, and nothing that nobody looks at. */
  const seek = () => {
    const next = new Set([...listeners.values()].flat())
    const isMore = [...next].some((kind) => !sought.has(kind))
    if (!isMore && next.size === sought.size) return
    sought = next
    become(current)
    if (isMore) void lookIn([...current.connections.keys()])
  }
  /** How many things of each kind there are now, null while some connection never said what it has. */
  const count = async (): Promise<Readonly<Partial<Record<Kind, number>>> | null> => {
    await lookIn([...current.connections.keys()], true)
    if ([...current.connections].some(([name, { source }]) => source.kinds.length && !offered.has(name))) return null
    return Object.fromEntries(Object.entries(Object.groupBy([...offered.values()].flat(), ({ kind }) => kind)).map(([kind, all = []]) => [kind, all.length]))
  }
  setInterval(() => lookIn([...current.connections.keys()]), BETWEEN_LOOKS).unref()
  become(first)

  const connectionOf = (name: unknown, from: string): Connection => {
    const { connection, latest } = opened.get(from) ?? {}
    if (!connection || (latest?.isAway ?? true)) throw new Error(`"${name}" is offline.`)
    return connection
  }
  const tellListening = (isListening: boolean) => opened.forEach(({ connection }) => connection?.listening?.(isListening))

  const queues = new Map<string, ReturnType<typeof oneByOne>>()
  const queueOf = (from: string, id: string) => {
    const known = queues.get(`${from} ${id}`) ?? oneByOne(async (action, value, mayStill) => {
      if (!mayStill?.()) throw new Error('This may not be changed any more.')
      await connectionOf(id, from).act(id, action, value)
    })
    queues.set(`${from} ${id}`, known)
    return known
  }

  /** `allowedNow` is asked every time, because the owner can change it while a page is open. Of the kinds in `many` it wants all, for as long as it listens. */
  const pagesWith = (allowedNow: () => Allowed, many: readonly ManyKind[] = []) => ({
    now: () => viewOf(allowedNow(), news, current.mayChange),
    /** For one page. It can load only the pictures that something it got has named. */
    visit: () => {
      const named = new Set<string>()
      const remember = (name: string, from: string, value: unknown) => { for (const id of picturesIn(value)) named.add(`${name} ${from} ${id}`) }
      let pictures: Promise<unknown> = Promise.resolve()
      let waiting = 0

      return {
        /** Calls the listener now and at every change. Returns a function that ends it. */
        listen: (listener: (view: View) => void) => {
          let last = ''
          const hear = () => {
            const allowed = allowedNow()
            const newest = viewOf(allowed, news, current.mayChange)
            const text = JSON.stringify(newest)
            if (text === last) return
            last = text
            for (const [name, thing] of Object.entries(newest.things)) remember(name, allowed.get(name)!.from, thing)
            listener(newest)
          }
          listeners.set(hear, many)
          if (listeners.size === 1) tellListening(true)
          seek()
          hear()
          return () => {
            if (!listeners.delete(hear)) return
            if (!listeners.size) tellListening(false)
            if (many.length) setTimeout(seek, LINGERS).unref()
          }
        },
        /** Someone looks at it now. */
        fresh: (name: unknown) => {
          const thing = typeof name === 'string' ? allowedNow().get(name) : undefined
          if (thing) opened.get(thing.from)?.connection?.fresh?.(thing.id)
        },
        ask: (name: unknown, question: unknown, value: unknown) => answered(async () => {
          const { from, id, ...wish } = questionFor(allowedNow(), name, question, value)
          const { ask } = connectionOf(name, from)
          if (!ask) throw new Error(`"${name}" has no answers.`)
          const answer = await inTime(ask(id, wish.question, wish.value))
          remember(name as string, from, answer)
          return answer
        }),
        /** The picture as the address for an `img`. One at a time, because they are big. */
        picture: (name: unknown, id: unknown) => answered(async () => {
          const thing = typeof name === 'string' ? allowedNow().get(name) : undefined
          if (!thing || typeof id !== 'string' || !named.has(`${name} ${thing.from} ${id}`)) throw new Error('This page does not have this picture.')
          if (waiting >= MOST_PICTURES_WAITING) throw new Error('Too much at once.')
          waiting++
          const loading = pictures.then(async () => {
            const { picture } = connectionOf(name, thing.from)
            if (!picture) throw new Error(`"${name}" has no pictures.`)
            const { type, bytes } = await inTime(picture(id))
            if (!PICTURES.includes(type)) throw new Error('This is not a picture that a page can show.')
            if (bytes.length > MOST_FOR_PICTURE) throw new Error('This picture is too big.')
            return `data:${type};base64,${bytes.toString('base64')}`
          }).finally(() => { waiting-- })
          pictures = loading.catch(() => {})
          return loading
        }),
      }
    },
    /** Ends when the source has done it. Resolves with the reason when it is refused or fails. */
    act: async (name: unknown, action: unknown, value: unknown): Promise<string | null> => {
      try {
        const wish = wishFor(allowedNow(), name, action, value)
        if (!current.mayChange) return 'Changing things is switched off in the settings.'
        connectionOf(name, wish.from)
        const mayStill = () => {
          const { from, id, can } = allowedNow().get(name as string) ?? {}
          return current.mayChange && from === wish.from && id === wish.id && !!can?.includes(wish.action)
        }
        await queueOf(wish.from, wish.id)({ ...wish, mayStill })
        return null
      } catch (error) {
        return reasonOf(error)
      }
    },
  })
  return { ...pagesWith(() => current.allowed), /** The same for pages that may see and change other things, or less. */ only: pagesWith, become, stateOf, offer, offers, count,
    /** What there is of the kinds that open pages want all of. */
    found: () => found }
}
