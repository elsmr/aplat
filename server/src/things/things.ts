import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { questionFor, viewOf, wishFor } from './allowed.ts'
import type { Allowed, View, Wish } from './allowed.ts'
import { MOST_FOR_PICTURE, PICTURES } from './kinds.ts'
import type { Connection, News, Source } from './kinds.ts'

/** `access` is the name of the file with the secret of a source that needs one. */
type Configured = { source: Source, settings: unknown, access: string | null }
export type ThingsSettings = { connections: ReadonlyMap<string, Configured>, allowed: Allowed, mayChange: boolean }

/** At most 5 changes a second for each thing. */
const BETWEEN_CHANGES = 200
/** A source that says nothing would hold up everything after it. */
const MOST_FOR_CHANGE = 10_000
const MOST_WAITING = 20
const MOST_PICTURES_WAITING = 100
/** What changes together goes to the pages together. */
const TOGETHER = 50

type Waiting = Pick<Wish, 'action' | 'value'> & { end: PromiseWithResolvers<void> }

const inTime = async <T>(work: Promise<T>, most = MOST_FOR_CHANGE): Promise<T> => {
  const stop = new AbortController()
  const tooLate = wait(most, null, { signal: stop.signal }).then(() => { throw new Error('There is no answer.') })
  tooLate.catch(() => {})
  return Promise.race([work, tooLate]).finally(() => stop.abort())
}

/** Carries out wishes for one thing one by one. One that can be skipped takes the place of the same one before it, and both end together. */
export const oneByOne = (carryOut: (action: string, value: Wish['value']) => Promise<void>, pause = BETWEEN_CHANGES, most = MOST_FOR_CHANGE) => {
  let waiting: readonly Waiting[] = []
  let isBusy = false

  const run = async () => {
    isBusy = true
    while (waiting.length) {
      const [{ action, value, end }, ...rest] = waiting
      waiting = rest
      const rested = wait(pause)
      await inTime(carryOut(action, value), most).then(end.resolve, end.reject)
      await rested
    }
    isBusy = false
  }

  return ({ action, value, canSkip }: Pick<Wish, 'action' | 'value' | 'canSkip'>): Promise<void> => {
    const last = waiting.at(-1)
    if (canSkip && last?.action === action) {
      waiting = [...waiting.slice(0, -1), { ...last, value }]
      return last.end.promise
    }
    if (waiting.length >= MOST_WAITING) return Promise.reject(new Error('Too much at once.'))
    const end = Promise.withResolvers<void>()
    waiting = [...waiting, { action, value, end }]
    if (!isBusy) run()
    return end.promise
  }
}

/** The error of JSON.parse shows a part of the text, and that is a secret. */
const secretIn = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error(`${file} is not there or is not valid JSON.`)
  }
}

const reasonOf = (error: unknown) => String(Object(error).message ?? error)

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

export type Things = ReturnType<typeof openThings>
export type Home = Pick<Things, 'visit' | 'act'>

/** All things for all pages: what they may see, and what they may change. */
export const openThings = ({ connections, allowed, mayChange }: ThingsSettings, say: (who: string, text: string) => void) => {
  const listeners = new Set<() => void>()
  let news: ReadonlyMap<string, News> = new Map()
  let soon: NodeJS.Timeout | undefined

  const tell = () => {
    soon = undefined
    for (const listener of listeners) listener()
  }

  const open = (name: string, { source, settings, access }: Configured): Connection | null => {
    const wanted = [...new Set([...allowed.values()].filter(({ from }) => from === name).map(({ id }) => id))]
    try {
      return source.open(settings, access && secretIn(access), wanted, (newest) => {
        news = new Map([...news, [name, newest]])
        soon ??= setTimeout(tell, TOGETHER)
      }, (text) => say(name, text))
    } catch (error) {
      say(name, `This connection does not work: ${reasonOf(error)}`)
      return null
    }
  }
  const opened = new Map([...connections].map(([name, one]) => [name, open(name, one)]))

  const queues = new Map([...allowed.values()].map(({ from, id }) =>
    [`${from} ${id}`, oneByOne(async (action, value) => opened.get(from)?.act(id, action, value))]))

  const connectionOf = (name: unknown, from: string): Connection => {
    const connection = opened.get(from)
    if (!connection || (news.get(from)?.isAway ?? true)) throw new Error(`"${name}" is away.`)
    return connection
  }
  const tellListening = (isListening: boolean) => opened.forEach((connection) => connection?.listening?.(isListening))

  const pagesWith = (allowed: Allowed) => ({
    now: () => viewOf(allowed, news, mayChange),
    /** For one page. It can load only the pictures that something it got has named. */
    visit: () => {
      const named = new Set<string>()
      const remember = (name: string, value: unknown) => { for (const id of picturesIn(value)) named.add(`${name} ${id}`) }
      let pictures: Promise<unknown> = Promise.resolve()
      let waiting = 0

      return {
        /** Calls the listener now and at every change. Returns a function that ends it. */
        listen: (listener: (view: View) => void) => {
          let last = ''
          const hear = () => {
            const newest = viewOf(allowed, news, mayChange)
            const text = JSON.stringify(newest)
            if (text === last) return
            last = text
            for (const [name, thing] of Object.entries(newest.things)) remember(name, thing)
            listener(newest)
          }
          listeners.add(hear)
          if (listeners.size === 1) tellListening(true)
          hear()
          return () => { if (listeners.delete(hear) && !listeners.size) tellListening(false) }
        },
        ask: (name: unknown, question: unknown, value: unknown) => answered(async () => {
          const { from, id, ...wish } = questionFor(allowed, name, question, value)
          const { ask } = connectionOf(name, from)
          if (!ask) throw new Error(`"${name}" has no answers.`)
          const answer = await inTime(ask(id, wish.question, wish.value))
          remember(name as string, answer)
          return answer
        }),
        /** The picture as the address for an `img`. One at a time, because they are big. */
        picture: (name: unknown, id: unknown) => answered(async () => {
          const thing = typeof name === 'string' ? allowed.get(name) : undefined
          if (!thing || typeof id !== 'string' || !named.has(`${name} ${id}`)) throw new Error('This page does not have this picture.')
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
        const wish = wishFor(allowed, name, action, value)
        if (!mayChange) return 'Changing things is switched off in the settings.'
        connectionOf(name, wish.from)
        await queues.get(`${wish.from} ${wish.id}`)!(wish)
        return null
      } catch (error) {
        return reasonOf(error)
      }
    },
  })
  return { ...pagesWith(allowed), /** The same for pages that may see and change other things, or less. */ only: pagesWith }
}
