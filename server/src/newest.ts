/** Whether there is a newer Aplat. It never installs one. */
import type { Answers } from './api.ts'

const OURS = 'https://github.com/elsmr/aplat/releases'
const HOUR = 3_600_000
/** Between two questions, and after one that got no answer. */
const [BETWEEN, AFTER_NOTHING] = [24 * HOUR, HOUR]
const MOST_FOR_ANSWER = 5000

const numbersIn = (version: string | null | undefined) => version?.match(/^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/)?.slice(1).map(Number) ?? null
/** The version of this Aplat, null for one that somebody built. */
export const ownVersion = (given = process.env.APLAT_VERSION) => (numbersIn(given) ? given! : null)
/** Only numbers like 1.4.0 count. A version that somebody built has none, and is never older. */
export const isNewer = (one: string | null, than: string | null) => {
  const [a, b] = [numbersIn(one), numbersIn(than)]
  const at = a && b ? a.findIndex((number, i) => number !== b[i]) : -1
  return at >= 0 && a![at] > b![at]
}

/** The address of the newest release leads to one with its number in it. Nothing of this home or this Aplat goes along, and nothing else is read. */
const look = async (): Promise<string | null> => {
  const { headers, body } = await fetch(`${OURS}/latest`, { method: 'HEAD', redirect: 'manual', headers: { 'user-agent': 'Aplat' }, signal: AbortSignal.timeout(MOST_FOR_ANSWER) })
  await body?.cancel()
  const [start, version] = headers.get('location')?.split('/tag/') ?? []
  return start === OURS && numbersIn(version) ? version.replace(/^v/, '') : null
}

type Parts = {
  /** Null for one that somebody built. */
  own: string | null
  asks: boolean
  /** Before that it asks nobody anything. */
  isOwned: () => boolean
  look?: () => Promise<string | null>
  now?: () => number
}
/** Asks only while somebody looks, and at most once a day. */
export const openNewest = ({ own, asks: first, isOwned, look: ask = look, now = Date.now }: Parts) => {
  let asks = first
  let found: string | null = null
  let next = -Infinity
  let asking: Promise<void> | null = null
  const askOnce = () => asking ??= ask().catch(() => null).then((version) => {
    found = version ?? found
    next = now() + (version ? BETWEEN : AFTER_NOTHING)
  }).finally(() => { asking = null })

  return {
    /** With `isNow` a person wants to know it now. */
    tell: async (isNow = false): Promise<Answers['GET newest']> => {
      const canAsk = asks && numbersIn(own) !== null && isOwned()
      if (canAsk && (isNow || now() >= next)) await askOnce()
      const isOld = canAsk && isNewer(found, own)
      return { own, asks, newest: isOld ? found : null, isNewest: canAsk && found !== null && !isOld }
    },
    choose: (yes: boolean) => { asks = yes },
    /** Whether it may ask anybody anything, also about something else. */
    mayAsk: () => asks && isOwned(),
  }
}
export type Newest = ReturnType<typeof openNewest>
