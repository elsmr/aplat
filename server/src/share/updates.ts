import type { Origin, Release } from '../api.ts'

const HOUR = 3_600_000
/** Between two looks, and after one where a repository did not answer. */
const [BETWEEN, AFTER_NOTHING] = [24 * HOUR, HOUR]

type Parts = {
  /** Those from a repository, by their name here. */
  installed: () => Promise<ReadonlyMap<string, Origin>>
  newer: (origin: Origin) => Promise<Release | null>
  /** Whether this Aplat may ask anybody. */
  mayAsk: () => boolean
  now?: () => number
}
/** Looks for newer versions only while somebody has the list open, and at most once a day. Nobody waits for it, and it installs nothing. */
export const openUpdates = ({ installed, newer, mayAsk, now = Date.now }: Parts) => {
  let found: ReadonlyMap<string, { commit: string, release: Release | null }> = new Map()
  let next = -Infinity
  let looking: Promise<void> | null = null
  const look = async () => {
    let isAll = true
    for (const [id, origin] of await installed()) {
      const release = await newer(origin).catch(() => { isAll = false; return undefined })
      if (release !== undefined) found = new Map([...found, [id, { commit: origin.commit, release }]])
    }
    next = now() + (isAll ? BETWEEN : AFTER_NOTHING)
  }
  return {
    /** Starts a look when it is time. Ends when that is over. */
    look: async () => {
      if (mayAsk() && now() >= next) await (looking ??= look().finally(() => { looking = null }))
    },
    /** As of the last look, and only as long as it is still at that commit. */
    of: (id: string, commit: string): Release | null => { const one = found.get(id); return one?.commit === commit ? one.release : null },
  }
}
