/**
 * What a page can ask for: `window.home` and `window.aplat`. On a screen `server/src/preload.cjs` gives them, with made-up data `kit/demo/demo.js`.
 * `cli/test/contract.test.ts` holds both to this. Every moment is ISO text. What fails says why, in words for a person.
 */

/** Calls `fn` now and at every change. Gives a function that ends it. */
type Listen<News> = (fn: (news: News) => void) => () => void
type Battery = { power: string, percent: number | null }
/** With a problem, `answer` is the last right one, from the moment `at`. `isSample` when it is made up. */
export type News = { answer: any, problem: string | null, at: string | null, isSample: boolean }

export type Home = {
  version: 1
  /** All things of the page, by the names in `things` of its package.json. With `many` a name is like `lights/ha/light.desk`. */
  listen: Listen<{ things: Record<string, any> }>
  /** `act('kitchen.counter', 'dim', 40)`. Ends when it is done. */
  act: (name: string, what: string, value: unknown) => Promise<void>
  /** `ask('dinners', 'recipe', meal.recipe)`. */
  ask: (name: string, question: string, value: unknown) => Promise<any>
  /** An address for an image. Only for a `picture` that this page got from the same thing. */
  picture: (name: string, id: string) => Promise<string>
  /** Asks again now, because someone looks at it. `listen` tells what is new. */
  fresh: (name: string) => void
  battery: { listen: Listen<Battery> }
  /** Until `isRoom` it is the air of the device, never call it that of the room. */
  air: { listen: Listen<{ celsius: number, humidity: number, isRoom: boolean }> }
  messages: {
    /** The newest first. */
    listen: Listen<{ id: string, title: string, text: string, at: string, hasMore: boolean }[]>
    /** Closes it on all screens. */
    seen: (id: string) => void
    /** Shows it over the whole screen, with its picture and buttons. */
    open: (id: string) => void
  }
}

export type Aplat = {
  screen: { name: string, width: number, height: number, dpi: number, shades: number, touch: boolean, isLive: boolean }
  /** Asks an action of a connection, and again at least every `every` seconds, usually 300. Only those in `connections` of package.json. */
  follow: (connection: string, action: string, input: object, fn: (news: News) => void, how?: { every?: number }) => () => void
  /** Does it once. */
  call: (connection: string, action: string, input?: object) => Promise<any>
  status: { listen: Listen<{ since: string | null, wifi: { bars: number, name: string | null } | null, apps: readonly { name: string, isAway: boolean, awaySince: string | null, things: readonly string[] }[] }> }
  /** The whole screen flashes once, against traces. */
  clean: () => void
  /** This page has `count` pages of its own and shows the one at `at`, from 0. The buttons and a swipe call `turn` with another. While `at` is null they come to the page itself. */
  pages: (count: number, at: number | null, turn: (to: number) => void) => void
  /** What this dashboard kept on this screen, null when that is nothing. */
  kept: (name: string) => Promise<any>
  /** Keeps something small that can be JSON, null forgets it. */
  keep: (name: string, value: unknown) => Promise<void>
  /** The screen rings at each of these moments, in milliseconds. Always give all that still count. */
  ring: (ends: readonly number[]) => Promise<void>
  /** At most 30 days, the oldest first. */
  history: () => Promise<{
    since: string | null, battery: readonly (Battery & { at: string })[], away: readonly { from: string, to: string | null, isServer: boolean }[], wifi: readonly { at: string, bars: number }[]
  }>
}

declare global {
  interface Window { home: Home, aplat: Aplat }
}
