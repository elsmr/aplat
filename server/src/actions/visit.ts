import type { Asking } from './actions.ts'

/** Example answers of a dashboard, by connection and action. `at` is the moment that they belong to. */
export type Samples = Readonly<Record<string, unknown>>
export type Uses = Readonly<Record<string, readonly string[]>>
/** What one page may use. `actions` decide what is real, the page does not notice it. */
export type Grant = { uses: Uses, actions: Asking }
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
export const openVisit = ({ uses, actions }: Grant, tell: (number: number, told: Told) => void) => {
  /** What ends each one, and whether it has told something. */
  const following = new Map<number, { end: () => void, hasTold: boolean }>()
  const check = (connection: unknown, action: unknown) => {
    if (typeof connection !== 'string' || typeof action !== 'string' || !Object.hasOwn(uses, connection) || !uses[connection].includes(action)) {
      throw new Error(`This page may not use "${action}" of "${connection}". List it in "uses" in dashboard.json.`)
    }
    return [connection, action] as const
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
        one.end = actions.follow(...check(connection, action), input, { every }, ({ answer, problem, at, isSample }) => say({ answer, problem, at, isSample }))
      } catch (error) {
        say({ answer: null, problem: (error as Error).message, at: null, isSample: false })
      }
    },
    end: stop,
    /** Fails with a reason for people. */
    call: async (connection: unknown, action: unknown, input: unknown): Promise<unknown> => actions.call(...check(connection, action), input),
    /** Whether everything that it follows has told something. */
    isWhole: () => [...following.values()].every(({ hasTold }) => hasTold),
    close: () => { for (const number of [...following.keys()]) stop(number) },
  }
}
