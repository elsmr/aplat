import { isDeepStrictEqual } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { oneAtATime } from '../dashboards/store.ts'
import type { Action, Effect, KnownAction, Offer } from '../things/kinds.ts'

export type { Action, Offer }
export type Listed = { id: string, name: string, isConnected: boolean, actions: Action[], problem: string | null }
export type Actions = {
  /** What is connected first, then the rest of the catalog. */
  list(): Promise<Listed[]>
  /** With `pretend`, an action that may change something does nothing and answers null. */
  call(connection: string, action: string, input: unknown, how?: { pretend?: boolean }): Promise<unknown>
}

/** `at` is the last moment at which the answer was right. With a problem, `answer` is the last right one. */
export type News = { answer: unknown, problem: string | null, at: string | null, isConnected: boolean, isPretended: boolean }
type Follow = { every?: unknown, pretend?: boolean }
export type Live = Actions & {
  ask(connection: string, action: string, input: unknown, pretend?: boolean): Promise<{ answer: unknown, isPretended: boolean }>
  /** Calls `hear` with the first answer, and when the answer or the problem is another one. Returns a function that ends it. */
  follow(connection: string, action: string, input: unknown, how: Follow, hear: (news: News) => void): () => void
  /** Asks everything again, because other apps are connected now. */
  refresh(): void
}

/** `offer` is null when it does not work. `problem` says why. */
export type Connected = { id: string, name: string, offer: Offer | null, problem: string | null }
type Parts = {
  connected: () => readonly Connected[]
  /** What else could be connected, with the actions that are known before. */
  others?: () => readonly { id: string, name: string, actions: readonly Action[] }[]
  /** False when the owner wrote that nothing may change. */
  mayChange?: () => boolean
}

/** What is on its way to one connection. */
type Lane = { busy: number, waiting: number, queue: (() => void)[], turns: Map<string, ReturnType<typeof oneAtATime>> }

export class NotConnected extends Error {}

const SECOND = 1000
/** No action is asked more often with the same input. */
const LEAST = 5 * SECOND
const USUAL = 300
const LONGEST = 24 * 3600
const MOST_FOR_ANSWER = 30 * SECOND
const MOST_FOR_LIST = 8 * SECOND
const LONGEST_PAUSE = 60 * SECOND
const AT_ONCE = 6
const MOST_WAITING = 200
/** What changes together is told together. */
const TOGETHER = 200
/** An app can get other actions while it is connected. */
const KEEP_ACTIONS = 60 * SECOND

const reasonOf = (error: unknown) => String(Object(error).message ?? error)
const effectOf = ({ changes, effect }: KnownAction, input: unknown): Effect => effect?.(input) ?? (changes ? 'changes' : 'looks')

const inTime = async <T>(work: Promise<T>, most = MOST_FOR_ANSWER): Promise<T> => {
  const stop = new AbortController()
  const tooLate = wait(most, null, { signal: stop.signal }).then(() => { throw new Error('There is no answer.') })
  tooLate.catch(() => {})
  return Promise.race([work, tooLate]).finally(() => stop.abort())
}

/** The same for { a, b } and { b, a }. */
const textOf = (value: unknown): string => JSON.stringify(value, (_, one) =>
  (typeof one === 'object' && one !== null && !Array.isArray(one) ? Object.fromEntries(Object.entries(one).toSorted(([a], [b]) => (a < b ? -1 : 1))) : one))

/** Remembers what `work` gives for a while, so that everybody who asks for it shares one answer. */
const shared = <T>(most: number) => {
  const known = new Map<string, Promise<T>>()
  return {
    get: (key: string, work: () => Promise<T>): Promise<T> => {
      const before = known.get(key)
      if (before) return before
      const asked = work()
      known.set(key, asked)
      Promise.allSettled([asked, wait(most, null, { ref: false })]).then(() => { if (known.get(key) === asked) known.delete(key) })
      return asked
    },
    forget: (start = '') => { for (const key of known.keys()) if (key.startsWith(start)) known.delete(key) },
  }
}

/** All actions of all connections, for everybody in the server who uses them. */
export const openActions = ({ connected, others = () => [], mayChange = () => true }: Parts): Live => {
  const answers = shared<unknown>(LEAST)
  const known = shared<readonly KnownAction[]>(KEEP_ACTIONS)
  const lanes = new Map<string, Lane>()
  const follows = new Map<string, ReturnType<typeof openFollow>>()

  const find = (id: string) => {
    const found = connected().find((one) => one.id === id)
    if (!found) throw new NotConnected(`"${others().find((one) => one.id === id)?.name ?? id}" is not connected.`)
    if (!found.offer) throw new Error(found.problem ?? `"${found.name}" does not work.`)
    return found.offer
  }
  const actionsOf = (id: string, offer: Offer) => known.get(id, () => inTime(offer.actions())).catch((error) => {
    known.forget(id)
    throw error
  })

  const laneOf = (id: string) => {
    const lane: Lane = lanes.get(id) ?? { busy: 0, waiting: 0, queue: [], turns: new Map() }
    lanes.set(id, lane)
    return lane
  }
  /** Some at once for each connection, the others wait. With an `order`, those with the same one go one by one. */
  const limited = async <T>(id: string, work: () => Promise<T>, order?: string): Promise<T> => {
    const lane = laneOf(id)
    if (lane.waiting >= MOST_WAITING) throw new Error('Too much at once.')
    const run = async () => {
      if (lane.busy < AT_ONCE) lane.busy++
      else await new Promise<void>((resolve) => { lane.queue.push(resolve) })
      try {
        return await inTime(work())
      } finally {
        const next = lane.queue.shift()
        if (next) next()
        else lane.busy--
      }
    }
    const turn = order === undefined ? undefined : lane.turns.get(order) ?? oneAtATime()
    if (order !== undefined && turn) lane.turns.set(order, turn)
    lane.waiting++
    try {
      return await (turn ? turn(run) : run())
    } finally {
      lane.waiting--
    }
  }

  const keyOf = (id: string, action: string, input: unknown) => `${id} ${action} ${textOf(input)}`
  const carryOut = async (id: string, action: string, input: unknown, pretend: boolean, isFollowed: boolean) => {
    const offer = find(id)
    const found = (await actionsOf(id, offer)).find(({ name }) => name === action)
    if (!found) throw new Error(`"${id}" has no action "${action}".`)
    const effect = effectOf(found, input)
    if (effect === 'looks') {
      const work = () => limited(id, () => offer.call(action, input))
      const key = keyOf(id, action, input)
      const isAtHand = [key, `${key} pretend`].some((one) => follows.get(one)?.isWatched())
      return { answer: await (isAtHand ? work() : answers.get(key, work)), isPretended: false }
    }
    if (pretend) return { answer: null, isPretended: true }
    if (!mayChange()) throw new Error('Changing things is switched off in the settings.')
    const answer = await limited(id, () => offer.call(action, input), action)
    if (!isFollowed) askAgain(id)
    return { answer, isPretended: false }
  }

  /** After a change, nobody should see an answer from before it. */
  const askAgain = (id: string) => {
    answers.forget(`${id} `)
    for (const one of follows.values()) if (one.id === id) one.soon()
  }

  /** One action with one input, for all who follow it. */
  const openFollow = (id: string, action: string, input: unknown, pretend: boolean) => {
    const listeners = new Set<{ hear: (news: News) => void, every: number }>()
    let news: News | null = null
    let failures = 0
    let isAsking = false
    let isAgain = false
    let timer: NodeJS.Timeout | undefined
    let stopWatching: (() => void) | null = null

    const newest = async (): Promise<News> => {
      try {
        const offer = find(id)
        const found = (await actionsOf(id, offer)).find(({ name }) => name === action)
        if (found && effectOf(found, input) === 'changes') throw new Error(`"${action}" changes something, so a page cannot follow it. Use call.`)
        if (listeners.size) stopWatching ??= offer.watch?.(action, soon) ?? null
        return { ...await carryOut(id, action, input, pretend, true), problem: null, at: new Date().toISOString(), isConnected: true }
      } catch (error) {
        return { answer: news?.answer ?? null, at: news?.at ?? null, problem: reasonOf(error), isConnected: !(error instanceof NotConnected), isPretended: false }
      }
    }
    const next = (pause: number) => {
      clearTimeout(timer)
      if (listeners.size) timer = setTimeout(run, pause)
    }
    const soon = () => { if (isAsking) isAgain = true; else next(TOGETHER) }
    const run = async () => {
      isAsking = true
      const before = news
      const now = await newest()
      isAsking = false
      news = now
      failures = now.problem ? failures + 1 : 0
      const every = Math.min(...[...listeners].map((one) => one.every)) * SECOND
      next(isAgain ? TOGETHER : failures ? Math.min(LEAST * 2 ** (failures - 1), LONGEST_PAUSE, every) : every)
      isAgain = false
      if (before && before.problem === now.problem && before.isPretended === now.isPretended && isDeepStrictEqual(before.answer, now.answer)) return
      for (const { hear } of listeners) hear(now)
    }
    return {
      id,
      soon,
      isWatched: () => stopWatching !== null,
      stopWatching: () => {
        stopWatching?.()
        stopWatching = null
      },
      add: (hear: (news: News) => void, every: number) => {
        const listener = { hear, every }
        const isFaster = [...listeners].every((one) => every < one.every)
        listeners.add(listener)
        if (news) queueMicrotask(() => { if (listeners.has(listener) && news) hear(news) })
        if (isFaster && !isAsking) next(0)
        return () => {
          listeners.delete(listener)
          return listeners.size === 0
        }
      },
      close: () => {
        clearTimeout(timer)
        stopWatching?.()
      },
    }
  }

  const ask: Live['ask'] = (id, action, input = {}, pretend = false) => carryOut(id, action, input, pretend, false)
  const plain = ({ name, what, input, changes }: Action): Action => ({ name, what, input, changes })
  return {
    ask,
    call: async (id, action, input, { pretend = false } = {}) => (await ask(id, action, input, pretend)).answer,
    follow: (id, action, input = {}, { every, pretend = false }, hear) => {
      const key = `${keyOf(id, action, input)}${pretend ? ' pretend' : ''}`
      const one = follows.get(key) ?? openFollow(id, action, input, pretend)
      follows.set(key, one)
      const seconds = typeof every === 'number' && every > 0 ? Math.min(Math.max(every, LEAST / SECOND), LONGEST) : USUAL
      const end = one.add(hear, seconds)
      return () => {
        if (!end() || follows.get(key) !== one) return
        follows.delete(key)
        one.close()
      }
    },
    refresh: () => {
      answers.forget()
      known.forget()
      for (const one of follows.values()) {
        one.stopWatching()
        one.soon()
      }
    },
    list: async () => {
      const all = connected()
      const working = await Promise.all(all.map(async ({ id, name, offer, problem }): Promise<Listed> => {
        try {
          return { id, name, isConnected: true, actions: offer ? (await inTime(actionsOf(id, offer), MOST_FOR_LIST)).map(plain) : [], problem }
        } catch (error) {
          return { id, name, isConnected: true, actions: [], problem: reasonOf(error) }
        }
      }))
      const rest = others().filter(({ id }) => !all.some((one) => one.id === id))
      return [...working, ...rest.map(({ id, name, actions }) => ({ id, name, isConnected: false, actions: actions.map(plain), problem: null }))]
    },
  }
}
