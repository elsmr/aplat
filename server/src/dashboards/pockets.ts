import { setTimeout as wait } from 'node:timers/promises'
import { NAMED, eachInEach } from '@elsmr/aplat-core'

/** What a page keeps for itself, also when the server starts again. */
export type Pocket = {
  /** Null when there is nothing. */
  kept: (name: string) => unknown
  /** Ends when it is written. Null forgets it. */
  keep: (name: string, value: unknown) => Promise<void>
}
type Kept = Readonly<Record<string, unknown>>
/** By screen, then by dashboard. */
type All = Readonly<Record<string, Readonly<Record<string, Kept>>>>

/** Letters of JSON, for all that one dashboard keeps on one screen. */
export const MOST = 20_000
/** Between two writes, whatever the pages do. */
const EVERY = 1000

/** Names come from pages, and `constructor` is in every object. */
const within = <T>(all: Readonly<Record<string, T>>, name: string): T | undefined => (Object.hasOwn(all, name) ? all[name] : undefined)

const pocketOf = (read: () => Kept, write: (next: Kept) => Promise<void>): Pocket => ({
  kept: (name) => within(read(), name) ?? null,
  keep: async (name, value) => {
    const { [name]: _, ...others } = read()
    const next = value === null ? others : { ...read(), [name]: value }
    if (JSON.stringify(next).length > MOST) throw new Error(`This is too much to keep: at most ${MOST} letters of JSON for a dashboard on a screen.`)
    await write(next)
  },
})

/** For a page that is only tried. What it keeps is gone with it. */
export const openTrial = (start: Kept = {}): Pocket => {
  let own = start
  return pocketOf(() => own, async (next) => { own = next })
}

/** One for each dashboard on each screen. It is not of a version: a dashboard that goes back, or is deleted and put back, still has it. */
export const openPockets = (start: unknown, write: (all: All) => Promise<void>, every = EVERY) => {
  let all: All = eachInEach(NAMED, start)
  let written = all
  let next: Promise<void> | null = null
  let last = -Infinity
  const save = () => next ??= (async () => {
    await wait(Math.max(0, last + every - performance.now()))
    next = null
    last = performance.now()
    const now = all
    await write(now)
    written = now
  })()
  const change = async (changed: All) => {
    if (JSON.stringify(changed) !== JSON.stringify(all)) all = changed
    if (all !== written) await save()
  }
  const of = (screen: string, dashboard: string): Kept => within(within(all, screen) ?? {}, dashboard) ?? {}

  return {
    of: (screen: string, dashboard: string) => pocketOf(() => of(screen, dashboard), (next) => change({ ...all, [screen]: { ...within(all, screen), [dashboard]: next } })),
    /** What is there now, for a page that may change nothing. */
    copy: (screen: string, dashboard: string) => openTrial(of(screen, dashboard)),
    /** Another screen can get its id. */
    forget: (screen: string) => {
      const { [screen]: _, ...others } = all
      return change(others)
    },
  }
}
