/**
 * What a page can ask for: `window.home` and `window.aplat`. On a screen `server/src/preload.cjs` gives them, with made-up data `kit/demo/demo.js`.
 * `cli/test/contract.test.ts` holds both to this. Every moment is ISO text. What fails says why, in words for a person.
 */

/** Calls `fn` now and at every change. Gives a function that ends it. */
type Listen<News> = (fn: (news: News) => void) => () => void
export type Battery = { power: string, percent: number | null }
/** With a problem, `answer` is the last right one, from the moment `at`. `isSample` when it is made up. */
export type News = { answer: any, problem: string | null, at: string | null, isSample: boolean }

/** What `state` and `mode` can be. Null when the source says something else. */
type Sky = 'sunny' | 'clear-night' | 'partlycloudy' | 'cloudy' | 'fog' | 'windy' | 'windy-variant' | 'rainy' | 'pouring' | 'snowy' | 'snowy-rainy' | 'hail' | 'lightning' | 'lightning-rainy' | 'exceptional'
type HeatingMode = 'auto' | 'comfort' | 'eco'
type FanMode = 'auto' | 'low' | 'medium' | 'high' | 'away'
/** Of an hour or a day, that starts at `datetime`. In °C, mm and km/h. `temperature` of a day is the highest, `templow` the lowest. */
export type Forecast = {
  datetime: string, condition: Sky | null, temperature: number | null, templow: number | null, precipitation: number | null, precipitation_probability: number | null
  wind_speed: number | null, wind_bearing: number | null, humidity: number | null
}
/** A whole day has dates without a time, and ends on the day after. */
export type Event = { title: string, start: string, end: string, place: string }
export type Item = { id: string, text: string, group: string | null, done: boolean }
/** `day` like 2026-12-25. `recipe` is for the question "recipe", `picture` for `home.picture`. */
export type Meal = { day: string, moment: 'breakfast' | 'lunch' | 'dinner' | 'snack' | null, title: string, people: number | null, recipe: string | null, picture: string | null }
/** What each kind of thing has. Levels, positions and volumes go from 0 to 100. */
export type Fields = {
  /** `members` has the names of what is in a group, null for one lamp. `others` is how many more there are that this page does not have. */
  light: { isOn: boolean, level: number, isDimmable: boolean, members: readonly string[] | null, others: number }
  cover: { state: 'open' | 'opening' | 'closed' | 'closing' | null, position: number | null }
  climate: { state: 'off' | 'heat' | 'cool' | 'heat_cool' | 'auto' | 'dry' | 'fan_only' | null, target: number | null, current: number | null, mode: HeatingMode | null, modes: readonly HeatingMode[] }
  /** `speeds` are those to choose from, the slowest first. */
  fan: { isOn: boolean, mode: FanMode | null, modes: readonly FanMode[], speed: number | null, speeds: readonly number[] }
  /** `does` is what it can do itself, left out when the source does not say. */
  media: { state: 'off' | 'on' | 'standby' | 'idle' | 'buffering' | 'paused' | 'playing' | null, title: string | null, volume: number | null, isTv?: boolean, does?: readonly string[] }
  sensor: { state: number | string | null, unit: string | null }
  weather: { state: Sky | null, temperature: number | null, unit: '°C', daily: readonly Forecast[], hourly: readonly Forecast[] }
  calendar: { events: readonly Event[] }
  scene: { startedAt: string | null }
  list: { items: readonly Item[] }
  meals: { meals: readonly Meal[] }
}
export type Kind = keyof Fields
/** `can` is what works now. `oldSince` is null when it is right, else when it last was. `level` of a floor is 0 on the ground. */
type Common = { label: string, area: string | null, floor: { name: string, level: number | null } | null, isThere: boolean, can: readonly string[], oldSince: string | null }
export type Thing<K extends Kind = Kind> = { [Each in K]: { kind: Each } & Common & Fields[Each] }[K]

/** `hasMore` when it has a picture or buttons. */
export type Message = { id: string, title: string, text: string, at: string, hasMore: boolean }
export type Status = { since: string | null, wifi: { bars: number, name: string | null } | null, apps: readonly { name: string, isAway: boolean, awaySince: string | null, things: readonly string[] }[] }
/** At most 30 days, the oldest first. */
export type History = {
  since: string | null, battery: readonly (Battery & { at: string })[], away: readonly { from: string, to: string | null, isServer: boolean }[], wifi: readonly { at: string, bars: number }[]
}

export type Home = {
  version: 1
  /** All things of the page, by the names in `things` of its package.json. With `many` a name is like `lights/ha/light.desk`. */
  listen: Listen<{ things: Readonly<Record<string, Thing>> }>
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
    listen: Listen<readonly Message[]>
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
  status: { listen: Listen<Status> }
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
  history: () => Promise<History>
}

/** Of two or three fingers, once their direction is sure. `edge` is where they came from, null when that was the middle. */
export type Gesture = { direction: 'left' | 'right' | 'up' | 'down', edge: 'left' | 'right' | 'top' | 'bottom' | null, fingers: number }

declare global {
  interface Window { home: Home, aplat: Aplat }
  interface WindowEventMap { gesture: CustomEvent<Gesture>, fingers: CustomEvent<{ phase: string }> }
  /** What `data-hold` of the thing under the finger says. */
  interface DocumentEventMap { hold: CustomEvent<string> }
}
