import { MayChange, NotConnected, cannotFollow, effectOf } from '../actions/actions.ts'
import type { Asking, Live, News } from '../actions/actions.ts'
import { sampleFor } from '../actions/visit.ts'
import type { Samples } from '../actions/visit.ts'
import type { KnownAction } from '../things/kinds.ts'
import { reasonOf } from '../things/things.ts'
import { make, vary } from './make.ts'
import { fromSchema } from './shape.ts'
import type { Shape } from './shape.ts'
import type { State, Way } from './ways.ts'

/** A call that was not done. */
export type Pretended = { connection: string, action: string, input: unknown, at: string }
/** The same as the real thing for whoever uses it. */
export type Trial = Asking & {
  /** What would have happened, the newest last. */
  pretended: () => readonly Pretended[]
  /** The questions whose last answer is not real, like "norish list_groceries". */
  madeUp: () => readonly string[]
}
/** `state` is only for made-up data. The same `seed` gives the same data. */
export type How = { way: Way, samples?: Samples, state?: State, seed?: string }
/** What earlier answers looked like, or null. */
export type ShapeFor = (connection: string, action: string, input: unknown, known: KnownAction | null) => Shape | null

const MOST_REMEMBERED = 200

/**
 * All actions for one page, or for one try. Live, only the examples stand in for an app that is not connected. In the other two
 * ways a change never reaches an app: `live.looking` refuses it, and with made-up data nothing is asked at all. What is pretended
 * is seen in later answers where the app says what its changes do, until this is thrown away.
 */
export const rehearse = (live: Live, shapeFor: ShapeFor, { way, samples = {}, state = 'usual', seed = '1' }: How): Trial => {
  const asks = { live, look: live.looking, 'made-up': null }[way]
  const at = typeof samples.at === 'string' ? samples.at : null
  /** Made-up answers belong to the moment of the examples when both are on one page, else a page would mix two days. */
  const now = (way === 'made-up' && at && Date.parse(at)) || Date.now()
  const madeUp = new Map<string, string>()
  const keyOf = (connection: string, action: string, input: unknown) => JSON.stringify([connection, action, input])
  const isMadeUp = <T>(connection: string, action: string, input: unknown, answer: T): T => {
    madeUp.set(keyOf(connection, action, input), `${connection} ${action}`)
    return answer
  }
  const isReal = (connection: string, action: string, input: unknown) => { madeUp.delete(keyOf(connection, action, input)) }
  const again = new Set<{ connection: string, tell: () => void }>()
  let done: readonly (Pretended & { shows?: KnownAction['shows'] })[] = []

  const withChanges = (connection: string, action: string, input: unknown, answer: unknown) =>
    done.reduce((now, one) => (one.connection === connection && one.shows ? one.shows(one.input, { action, input, answer: now }) : now), answer)

  /** Fails with what to do when there is nothing to make it from. */
  const made = (connection: string, action: string, input: unknown, known: KnownAction | null) => {
    if (state === 'away') throw new Error(`"${connection}" does not answer.`)
    const sample = sampleFor(samples, connection, action, input)
    if (way === 'live') return sample === undefined ? sample : isMadeUp(connection, action, input, sample)
    const shape = shapeFor(connection, action, input, known) ?? (known?.output ? fromSchema(known.output) : null)
    if (sample === undefined && !shape) throw new Error(`Nobody saw an answer of "${action}" of "${connection}" yet, so none can be made up. Put an example in sample.json, or connect the app and ask it once.`)
    const answer = isMadeUp(connection, action, input, sample ?? make(shape!, { input, now, seed, topic: `${connection} ${action}`, state }))
    return state === 'usual' ? answer : vary(answer, { input, seed, state }, shape)
  }
  const pretend = (connection: string, action: string, input: unknown, known: KnownAction | null) => {
    if (state === 'away') throw new Error(`"${connection}" does not answer.`)
    done = [...done, { connection, action, input, at: new Date().toISOString(), shows: known?.shows }].slice(-MOST_REMEMBERED)
    for (const one of again) if (one.connection === connection) one.tell()
    const sample = sampleFor(samples, connection, action, input)
    return sample ?? (known?.output ? make(fromSchema(known.output), { input, now, seed, topic: `${connection} ${action}`, state: 'usual' }) : null)
  }
  /** Of an app that nobody can ask now, what has an example or was seen before is a question. */
  const isQuestion = (connection: string, action: string, input: unknown, known: KnownAction | null) =>
    (known ? effectOf(known, input) === 'looks' : sampleFor(samples, connection, action, input) !== undefined || shapeFor(connection, action, input, null) !== null)

  const call: Asking['call'] = async (connection, action, input = {}) => {
    if (asks) {
      try {
        const answer = await asks.call(connection, action, input)
        isReal(connection, action, input)
        return withChanges(connection, action, input, answer)
      } catch (error) {
        const sample = sampleFor(samples, connection, action, input)
        if (way === 'live' && error instanceof NotConnected && sample !== undefined) return isMadeUp(connection, action, input, sample)
        if (way === 'live' || !(error instanceof NotConnected || error instanceof MayChange)) throw error
      }
    }
    const known = await live.known(connection, action)
    if (!isQuestion(connection, action, input, known)) return pretend(connection, action, input, known)
    return withChanges(connection, action, input, made(connection, action, input, known))
  }

  /** What stands in for the news of an app that was not asked. */
  const newsFor = async (connection: string, action: string, input: unknown, news: News | null): Promise<News> => {
    const known = await live.known(connection, action)
    try {
      if (known && effectOf(known, input) === 'changes') throw new Error(cannotFollow(action))
      const answer = made(connection, action, input, known)
      if (answer !== undefined) return { answer, problem: null, at: at ?? new Date(now).toISOString(), isSample: true, isAsked: false }
    } catch (error) {
      return { answer: null, problem: [news?.problem, reasonOf(error)].filter(Boolean).join(' '), at: null, isSample: false, isAsked: false }
    }
    return news!
  }
  const follow: Asking['follow'] = (connection, action, input = {}, how, hear) => {
    let newest: News | null = null
    let turn = 0
    let isOver = false
    const one = { connection, tell: () => { if (newest && !isOver) hear({ ...newest, answer: withChanges(connection, action, input, newest.answer) }) } }
    const take = async (news: News | null) => {
      const mine = ++turn
      const next = news?.isAsked ? news : await newsFor(connection, action, input, news)
      if (mine !== turn) return
      if (next.isAsked) isReal(connection, action, input)
      newest = next
      one.tell()
    }
    again.add(one)
    const end = asks ? asks.follow(connection, action, input, how, take) : () => {}
    if (!asks) void take(null)
    return () => {
      isOver = true
      again.delete(one)
      end()
    }
  }

  return { list: live.list, call, follow, pretended: () => done.map(({ shows, ...one }) => one), madeUp: () => [...new Set(madeUp.values())] }
}
