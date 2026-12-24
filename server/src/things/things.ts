import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { viewOf, wishFor } from './allowed.ts'
import type { Allowed, View, Wish } from './allowed.ts'
import type { Connection, News, Source } from './kinds.ts'

/** `access` is the name of the file with the secret of a source that needs one. */
type Configured = { source: Source, settings: unknown, access: string | null }
export type ThingsSettings = { connections: ReadonlyMap<string, Configured>, allowed: Allowed, mayChange: boolean }

/** At most 5 changes a second for each thing. */
const BETWEEN_CHANGES = 200
/** A source that says nothing would hold up everything after it. */
const MOST_FOR_CHANGE = 10_000
const MOST_WAITING = 20
/** What changes together goes to the pages together. */
const TOGETHER = 50

type Waiting = Pick<Wish, 'action' | 'value'> & { end: PromiseWithResolvers<void> }

/** Carries out wishes for one thing one by one. One that can be skipped takes the place of the same one before it, and both end together. */
export const oneByOne = (carryOut: (action: string, value: Wish['value']) => Promise<void>, pause = BETWEEN_CHANGES, most = MOST_FOR_CHANGE) => {
  let waiting: readonly Waiting[] = []
  let isBusy = false

  const inTime = async (work: Promise<void>) => {
    const stop = new AbortController()
    const tooLate = wait(most, null, { signal: stop.signal }).then(() => { throw new Error('There is no answer.') })
    tooLate.catch(() => {})
    return Promise.race([work, tooLate]).finally(() => stop.abort())
  }
  const run = async () => {
    isBusy = true
    while (waiting.length) {
      const [{ action, value, end }, ...rest] = waiting
      waiting = rest
      const rested = wait(pause)
      await inTime(carryOut(action, value)).then(end.resolve, end.reject)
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

export type Things = ReturnType<typeof openThings>

/** All things for all pages: what they may see, and what they may change. */
export const openThings = ({ connections, allowed, mayChange }: ThingsSettings, say: (who: string, text: string) => void) => {
  const listeners = new Set<(view: View) => void>()
  let news: ReadonlyMap<string, News> = new Map()
  let view = viewOf(allowed, news)
  let soon: NodeJS.Timeout | undefined

  const tell = () => {
    soon = undefined
    const next = viewOf(allowed, news)
    if (JSON.stringify(next) === JSON.stringify(view)) return
    view = next
    for (const listener of listeners) listener(view)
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

  return {
    now: () => view,
    listen: (listener: (view: View) => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** Ends when the source has done it. Resolves with the reason when it is refused or fails. */
    act: async (name: unknown, action: unknown, value: unknown): Promise<string | null> => {
      try {
        const wish = wishFor(allowed, name, action, value)
        if (!mayChange) return 'Changing things is switched off in the settings.'
        if (news.get(wish.from)?.isAway ?? true) return `"${name}" is away.`
        await queues.get(`${wish.from} ${wish.id}`)!(wish)
        return null
      } catch (error) {
        return reasonOf(error)
      }
    },
  }
}
