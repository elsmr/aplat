import { NotConnected } from './actions.ts'
import type { Live, News } from './actions.ts'

/** Example answers of a dashboard, by connection and action. `at` is the moment that they belong to. */
export type Samples = Readonly<Record<string, unknown>>
export type Uses = Readonly<Record<string, readonly string[]>>
/** What one page may use. With `onlySamples` no app is ever asked. With `pretend` nothing is ever changed. */
export type Grant = { uses: Uses, samples: Samples, actions: Live, pretend: boolean, onlySamples: boolean }
export type Told = { answer: unknown, problem: string | null, at: string | null, isSample: boolean }

const MOST_FOLLOWED = 100

/** Reads the text of sample.json. */
export const readSamples = (text: string): Samples => {
  try {
    const samples = JSON.parse(text)
    if (typeof samples === 'object' && samples !== null && !Array.isArray(samples)) return samples
  } catch {}
  throw new Error('sample.json must be a list like { "norish": { "list_groceries": [] } }.')
}

/** The example that fits: "request /api/memories" is for an input with "/api/memories" in it, "request" for all others. Of more that fit the longest. Undefined when there is none. */
export const sampleFor = (samples: Samples, connection: string, action: string, input: unknown): unknown => {
  const all = Object.hasOwn(samples, connection) ? Object(samples[connection]) : {}
  const text = JSON.stringify(input) ?? ''
  const [special] = Object.keys(all).filter((key) => key.startsWith(`${action} `) && text.includes(key.slice(action.length + 1))).toSorted((a, b) => b.length - a.length)
  return special ? all[special] : Object.hasOwn(all, action) ? all[action] : undefined
}

/** What one page follows and calls. It reaches only what its dashboard.json lists. */
export const openVisit = ({ uses, samples, actions, pretend, onlySamples }: Grant, tell: (number: number, told: Told) => void) => {
  const at = typeof samples.at === 'string' ? samples.at : null
  /** What ends each one, and whether it has told something. */
  const following = new Map<number, { end: () => void, hasTold: boolean }>()
  const check = (connection: unknown, action: unknown) => {
    if (typeof connection !== 'string' || typeof action !== 'string' || !Object.hasOwn(uses, connection) || !uses[connection].includes(action)) {
      throw new Error(`This page may not use "${action}" of "${connection}". List it in "uses" in dashboard.json.`)
    }
    return [connection, action, sampleFor.bind(null, samples, connection, action)] as const
  }
  const missing = (action: string) => `There is no example answer for "${action}" in sample.json.`

  const toldFrom = ({ answer, problem, at: when, isConnected, isPretended }: News, sample: unknown, action: string): Told => {
    if (isConnected && !isPretended) return { answer, problem, at: when, isSample: false }
    if (sample !== undefined) return { answer: sample, problem: null, at, isSample: true }
    return { answer: null, problem: problem ?? `"${action}" may change something, so it is not asked now. ${missing(action)}`, at: null, isSample: false }
  }
  const stop = (number: number) => {
    following.get(number)?.end()
    following.delete(number)
  }

  return {
    follow: (number: number, connection: unknown, action: unknown, input: unknown, every: unknown) => {
      stop(number)
      const one = { end: () => {}, hasTold: false }
      const say = (told: Told) => {
        if (following.get(number) !== one) return
        one.hasTold = true
        tell(number, told)
      }
      following.set(number, one)
      try {
        if (following.size > MOST_FOLLOWED) throw new Error('This page follows too much.')
        const [id, name, sampleOf] = check(connection, action)
        const sample = sampleOf(input)
        if (onlySamples) say(sample === undefined ? { answer: null, problem: missing(name), at: null, isSample: false } : { answer: sample, problem: null, at, isSample: true })
        else one.end = actions.follow(id, name, input, { every, pretend }, (news) => say(toldFrom(news, sample, name)))
      } catch (error) {
        say({ answer: null, problem: (error as Error).message, at: null, isSample: false })
      }
    },
    end: stop,
    /** Fails with a reason for people. */
    call: async (connection: unknown, action: unknown, input: unknown): Promise<unknown> => {
      const [id, name, sampleOf] = check(connection, action)
      const sample = sampleOf(input)
      if (onlySamples) return sample ?? null
      try {
        const { answer, isPretended } = await actions.ask(id, name, input, pretend)
        return isPretended ? sample ?? null : answer
      } catch (error) {
        if (error instanceof NotConnected && sample !== undefined) return sample
        throw error
      }
    },
    /** Whether everything that it follows has told something. */
    isWhole: () => [...following.values()].every(({ hasTold }) => hasTold),
    close: () => { for (const number of [...following.keys()]) stop(number) },
  }
}
