/**
 * The views, each with a file of its own. Each is a function that gets `app` and gives, all optional except `pages`:
 * - `pages`: by name, `{ title, back, hasDock, hasTimers, isThere, opened, aside, keepsAside, draw, drawn }`. Only `draw` must be there. `aside` stands at the right in the head and gives way to a message, unless it `keepsAside`. All get what comes after the name: "12" for `Recipe:12`.
 * - `state`: what it remembers at the start. Later it is `app.my`, and `app.set({ … })` changes a part of it and draws.
 * - `does`: what its buttons do, by the name in `on`. When one fails, its reason stands at the finger. `typed`, `entered` and `focused`: the same for the letters, the black key and the cursor of a `field`.
 * - `fails`: what the page says when what was entered in a field fails, `{ groceries: (text) => `${text} is not on the list` }`.
 * - `asks`: `{ week: ['norish', 'get_planned_recipes', { from, to }, 600] }`, what to follow now. `app.answer('week')` has it. False follows nothing. A fifth value `true` keeps the answer and asks no more until it is that old.
 * - `apps`: `[['Food', 'utensils']]`, its pages for the grid of apps. `finds(text)`: `[{ sign, picture, title, about, act }]` for the search there.
 * - `says`: what other views may know of it, with `app.says('food')`.
 * - `everySecond`: for what ends by itself.
 * - `thing`: a name in `needs` that it is about, to say which app does not answer.
 */
import type { Aplat, Home as Source, Message, News, Thing } from '/kit/aplat.d.ts'
import { apps } from './apps.ts'
import { climate } from './climate.ts'
import { energy } from './energy.ts'
import { food } from './food.ts'
import { home } from './home.ts'
import { lights } from './lights.ts'
import { quick } from './quick.ts'
import { screen } from './screen.ts'
import { time } from './time.ts'
import { weather } from './weather.ts'
import type { Html, Part, Timer } from './parts.ts'
import type { Condition, Home, Speaker, Zone } from './things.ts'

/** Something of an app to follow, see `asks` above. */
export type Ask = readonly [connection: string, action: string, input: object, every?: number, stays?: boolean]
export type Answer = Pick<News, 'answer' | 'problem' | 'at'>
/** What comes after the name of a page: "12" for `Recipe:12`, nothing for one without. */
export type Page = {
  title?(about: string): string, back?: readonly [sign: string, label: string], hasDock?: boolean, hasTimers?: boolean, isThere?(about: string): boolean, opened?(about: string): void
  aside?(about: string): Part, keepsAside?: boolean, draw(about: string): Part, drawn?(page: Element, about: string): void
}
export type Hit = { sign: string, picture?: string | null, title: string, about: string, act: Html }
/** What the views say of themselves to others. */
export type Says = {
  time: { font: Html }, screen: { isQuiet: boolean }, climate: { zone: Zone | null, speaker: Speaker | null, air: string | null }, energy: { sign: string, title: string, about: string } | null
  food: { dinner: { title: string, recipe: string | null, people: number | null, minutes: number | null, picture: string | null } | null, isCooking: boolean, toBuy: readonly string[] }
}
export type View<State extends object = object, Said = unknown> = {
  pages: Readonly<Record<string, Page>>, state?: State, does?: Readonly<Record<string, (arg: string) => unknown>>, thing?: string
  typed?: Readonly<Record<string, (text: string) => void>>, entered?: Readonly<Record<string, (text: string) => unknown>>, focused?: Readonly<Record<string, () => void>>, fails?: Readonly<Record<string, (text: string) => string>>
  asks?(): Readonly<Record<string, Ask | false | null | undefined>> | readonly (Ask | false | null | undefined | '')[], apps?(): readonly (readonly [page: string, sign: string])[], finds?(text: string): readonly Hit[]
  says?(): Said, everySecond?(): void
}
/** What someone chose for this page. Nothing of it needs to be there. */
export type Choices = { dinner?: string, calendars?: readonly Chosen[], energyFrom?: readonly Chosen[], energySun?: readonly Chosen[], energyTo?: readonly Chosen[] }
export type Chosen = { id: string, name: string }
export type Leaving = { end: number, before: Readonly<Record<string, number>> | null } | null
/** What a view gets. `my` is its own state. */
export type App<State extends object = object> = {
  readonly home: Home, readonly page: { name: string, about: string | undefined }, readonly timers: readonly Timer[], readonly leaving: Leaving, readonly mail: readonly Message[], readonly condition: Condition, readonly my: State
  source: Source | undefined, aplat: Aplat | undefined, choices: Choices
  newest(name: string): Thing | undefined
  act(name: string, what: string, value: unknown): Promise<unknown>
  /** `settle` is how long it may take until the home has it, in ms. */
  wish(key: string, value: unknown, ask: () => unknown, settle?: number): Promise<unknown>
  /** What this screen kept, null when that is nothing or not `isRight`. */
  kept(name: string, isRight?: (value: any) => boolean): any
  keep(name: string, value: unknown): Promise<void> | undefined
  timerChips(): readonly Html[], timerText(timer: Timer): Part, addTimer(minutes: number | string, name?: string): unknown
  open(address: string, below?: readonly string[]): void, back(): void, isTyping(field: string): boolean
  set(change: Partial<State>): void
  answer(key: string | Ask): Answer
  says<V extends keyof Says>(view: V): Says[V]
  do(does: string, arg?: string): unknown
  apps(): readonly (readonly [page: string, sign: string])[], finds(text: string): readonly Hit[], letter(): Part
}

export const VIEWS = { home, apps, time, lights, climate, quick, screen, food, energy, weather }

/** Of an answer that is not there yet. */
const NONE: Answer = { answer: null, problem: null, at: null }
/** An answer stays for when someone comes back to it, so that a page is there at once. */
const MOST_KEPT = 60

/** Follows what is asked now and nothing else. `heard` is called after every answer. Examples of an app that is not connected are nothing here: a made-up kWh would look real. */
export const answersOf = (aplat: Pick<Aplat, 'follow'> | undefined, heard: () => void) => {
  let following: Readonly<Record<string, () => void>> = {}
  let answers: Readonly<Record<string, Answer>> = {}
  /** The keys of all that is asked now: their answers are never dropped. */
  let asked: ReadonlySet<string> = new Set()
  const keyOf = (ask: Ask) => JSON.stringify(ask)
  const isKept = ([, , , every = 300, stays = false]: Ask, { answer, at }: Answer = NONE) => stays && answer !== null && Date.now() - new Date(at ?? 0).getTime() < every * 1000
  const learn = (key: string, news: Answer) => {
    const { [key]: _, ...before } = answers
    const known = [...Object.entries(before), [key, news] as const]
    const spare = known.filter(([other]) => !asked.has(other)).slice(0, -MOST_KEPT).map(([other]) => other)
    answers = Object.fromEntries(known.filter(([other]) => !spare.includes(other)))
    heard()
  }
  return {
    ask: (asks: readonly (Ask | false | null | undefined | '')[]) => {
      const all = asks.flatMap((ask) => (ask ? [[keyOf(ask), ask] as const] : []))
      asked = new Set(all.map(([key]) => key))
      const wanted = Object.fromEntries(all.filter(([key, ask]) => !isKept(ask, answers[key])))
      Object.entries(following).filter(([key]) => !(key in wanted)).forEach(([, stop]) => stop())
      following = Object.fromEntries(Object.entries(wanted).map(([key, [connection, action, input, every = 300]]) => [key, following[key] ?? aplat?.follow(connection, action, input, (news) => learn(key, news.isSample ? NONE : news), { every }) ?? (() => {})]))
    },
    answerTo: (ask: Ask | false | null | undefined | ''): Answer => (ask && answers[keyOf(ask)]) || NONE,
  }
}
