import { openHouse } from '@elsmr/aplat-kit/demo/house'
import { APPS } from '@elsmr/aplat-kit/demo/apps'
import { MayChange, NotConnected, cannotFollow, effectOf } from '../actions/actions.ts'
import type { Asking, Live, News } from '../actions/actions.ts'
import type { KnownAction } from '../things/connection.ts'
import { reasonOf } from '../things/things.ts'
import { make } from './make.ts'
import { fromSchema } from './shape.ts'
import type { Shape } from './shape.ts'
import type { Way } from '@elsmr/aplat-api/ways'

/** A call that was not done. */
export type Pretended = { connection: string, action: string, input: unknown, at: string }
/** The same as the real thing for whoever uses it. */
export type Trial = Asking & {
  /** What would have happened, the newest last. */
  pretended: () => readonly Pretended[]
  /** The questions whose last answer is not real, like "norish list_groceries". */
  madeUp: () => readonly string[]
}
/** Demo is not here: it is in the page itself, and asks nobody. See `packages/aplat-kit/demo`. */
export type How = { way: Exclude<Way, 'made-up'> }
/** What earlier answers looked like, or null. */
export type ShapeFor = (connection: string, action: string, input: unknown, known: KnownAction | null) => Shape | null
type Ask = (input: unknown, now: Date) => unknown

const MOST_REMEMBERED = 200

/** An answer in the form that is known of it. Undefined when nobody knows one. */
export const formOf = (connection: string, action: string, input: unknown, known: KnownAction | null, shapeFor: ShapeFor): unknown => {
  const shape = shapeFor(connection, action, input, known) ?? (known?.output ? fromSchema(known.output) : null)
  return shape ? make(shape, { input, now: Date.now(), seed: '1', topic: `${connection} ${action}` }) : undefined
}

/**
 * All actions for one page, or for one try. Live they are the real ones. Who only looks gets real answers too, but a change never reaches an
 * app: `live.looking` refuses it. What is pretended is seen in later answers where the app says what its changes do, until this is thrown
 * away. An app that is not connected then answers from the home of Demo.
 */
export const rehearse = (live: Live, shapeFor: ShapeFor, { way }: How): Trial => {
  if (way === 'live') return { list: live.list, call: live.call, follow: live.follow, pretended: () => [], madeUp: () => [] }
  const house = openHouse(() => new Date())
  const inDemo = (connection: string, action: string): Ask | null => {
    const app = { ...APPS, ...house.apps } as unknown as Readonly<Record<string, Readonly<Record<string, Ask>>>>
    return Object.hasOwn(app, connection) && Object.hasOwn(app[connection], action) ? app[connection][action] : null
  }
  const madeUp = new Map<string, string>()
  const keyOf = (connection: string, action: string, input: unknown) => JSON.stringify([connection, action, input])
  const isReal = (connection: string, action: string, input: unknown) => { madeUp.delete(keyOf(connection, action, input)) }
  const again = new Set<{ connection: string, tell: () => void }>()
  let done: readonly (Pretended & { shows?: KnownAction['shows'] })[] = []

  const withChanges = (connection: string, action: string, input: unknown, answer: unknown) =>
    done.reduce((now, one) => (one.connection === connection && one.shows ? one.shows(one.input, { action, input, answer: now }) : now), answer)

  /** Fails with what to do when there is nothing to make it from. */
  const made = (connection: string, action: string, input: unknown, known: KnownAction | null) => {
    const answer = inDemo(connection, action)?.(input, new Date()) ?? formOf(connection, action, input, known, shapeFor)
    if (answer === undefined) throw new Error(`Nobody saw an answer of "${action}" of "${connection}" yet, so none can be made up. Connect the app and ask it once.`)
    madeUp.set(keyOf(connection, action, input), `${connection} ${action}`)
    return answer
  }
  const pretend = (connection: string, action: string, input: unknown, known: KnownAction | null, isThere: boolean) => {
    const answer = isThere ? undefined : inDemo(connection, action)?.(input, new Date())
    done = [...done, { connection, action, input, at: new Date().toISOString(), shows: isThere ? known?.shows : undefined }].slice(-MOST_REMEMBERED)
    for (const one of again) if (one.connection === connection) one.tell()
    return answer ?? (known?.output ? make(fromSchema(known.output), { input, now: Date.now(), seed: '1', topic: `${connection} ${action}` }) : null)
  }
  /** Of an app that nobody can ask now, what was seen before is a question. */
  const isQuestion = (connection: string, action: string, input: unknown, known: KnownAction | null) =>
    (known ? effectOf(known, input) === 'looks' : inDemo(connection, action) !== null || shapeFor(connection, action, input, null) !== null)

  const call: Asking['call'] = async (connection, action, input = {}) => {
    const isThere = await live.looking.call(connection, action, input).then((answer) => ({ answer }), (error) => {
      if (error instanceof NotConnected) return false
      if (error instanceof MayChange) return true
      throw error
    })
    if (typeof isThere === 'object') {
      isReal(connection, action, input)
      return withChanges(connection, action, input, isThere.answer)
    }
    const known = await live.known(connection, action)
    return isQuestion(connection, action, input, known) ? made(connection, action, input, known) : pretend(connection, action, input, known, isThere)
  }

  /** What stands in for the news of an app that was not asked. */
  const newsFor = async (connection: string, action: string, input: unknown, news: News): Promise<News> => {
    const known = await live.known(connection, action)
    try {
      if (known && effectOf(known, input) === 'changes') throw new Error(cannotFollow(action))
      return { answer: made(connection, action, input, known), problem: null, at: new Date().toISOString(), isSample: true, isAsked: false }
    } catch (error) {
      return { answer: null, problem: [news.problem, reasonOf(error)].filter(Boolean).join(' '), at: null, isSample: false, isAsked: false }
    }
  }
  const follow: Asking['follow'] = (connection, action, input = {}, how, hear) => {
    let [last, newest]: (News | null)[] = [null, null]
    let turn = 0
    let isOver = false
    const take = async (news: News) => {
      const mine = ++turn
      last = news
      const next = news.isAsked ? news : await newsFor(connection, action, input, news)
      if (mine !== turn || isOver) return
      if (next.isAsked) isReal(connection, action, input)
      newest = next
      hear({ ...next, answer: next.isSample ? next.answer : withChanges(connection, action, input, next.answer) })
    }
    const one = { connection, tell: () => { if (newest && last) void take(last) } }
    again.add(one)
    const end = live.looking.follow(connection, action, input, how, take)
    return () => {
      isOver = true
      again.delete(one)
      end()
    }
  }

  return { list: live.list, call, follow, pretended: () => done.map(({ shows, ...one }) => one), madeUp: () => [...new Set(madeUp.values())] }
}
