/** What a page can show and change, whatever it comes from. A connection translates its source to this. */

/** The words that `state` can be, `mode` of heating and of a fan, and `moment` of a meal. A source that says something else gives null. */
export const WORDS = {
  cover: ['open', 'opening', 'closed', 'closing'],
  climate: ['off', 'heat', 'cool', 'heat_cool', 'auto', 'dry', 'fan_only'],
  heating: ['auto', 'comfort', 'eco'],
  fan: ['auto', 'low', 'medium', 'high', 'away'],
  media: ['off', 'on', 'standby', 'idle', 'buffering', 'paused', 'playing'],
  weather: ['sunny', 'clear-night', 'partlycloudy', 'cloudy', 'fog', 'windy', 'windy-variant', 'rainy', 'pouring', 'snowy', 'snowy-rainy',
    'hail', 'lightning', 'lightning-rainy', 'exceptional'],
  meals: ['breakfast', 'lunch', 'dinner', 'snack'],
} as const
type Word<K extends keyof typeof WORDS> = typeof WORDS[K][number] | null

/** Temperatures in °C, precipitation in mm, wind in km/h and in degrees that it comes from, humidity and probability from 0 to 100. */
export type Forecast = {
  /** The start of the hour or day, like 2026-12-25T00:00:00Z. */
  datetime: string
  condition: Word<'weather'>
  /** Of a day the highest, with the lowest in `templow`. An hour has no `templow`. */
  temperature: number | null
  templow: number | null
  precipitation: number | null
  precipitation_probability: number | null
  wind_speed: number | null
  wind_bearing: number | null
  humidity: number | null
}
/** A whole day has dates without a time, and ends on the day after. */
export type Event = { title: string, start: string, end: string, place: string }
/** `id` is for "tick". `text` has the amount in it. `group` is where it belongs, like a shop. */
export type Item = { id: string, text: string, group: string | null, done: boolean }
/** `day` like 2026-12-25. `recipe` is for the question "recipe", `picture` for `home.picture`. */
export type Meal = { day: string, moment: Word<'meals'>, title: string, people: number | null, recipe: string | null, picture: string | null }
/** The answer to the question "recipe". Ingredients have their amount in the text, for as many people as the meal says. */
export type Recipe = { title: string, ingredients: readonly string[], steps: readonly string[], minutes: number | null, picture: string | null }

/** `level` is 0 on the ground floor, and null when nobody filled it in. */
export type Floor = { name: string, level: number | null }

type Fields = {
  /**
   * `level` from 0 to 100, 0 when it is off. One that is not `isDimmable` can only be 0 or 100.
   * `members` is null for one lamp. For a group it has what is in it: the ids of the source, and for a page the names of those that the page has. `others` is how many more there are.
   */
  light: { isOn: boolean, level: number, isDimmable: boolean, members: readonly string[] | null, others: number }
  /** `position` from 0, closed, to 100, open. */
  cover: { state: Word<'cover'>, position: number | null }
  /**
   * Temperatures in the unit of the home. `mode` is `auto` while it follows its own plan, also when that is at comfort or eco now, and null for what
   * is none of these. `modes` are those that it has.
   */
  climate: { state: Word<'climate'>, target: number | null, current: number | null, mode: Word<'heating'>, modes: readonly NonNullable<Word<'heating'>>[] }
  /** `isOn` is whether it turns now: one on `auto` can stand still. `modes` are those that it has. `speed` from 0 to 100, null when it has none, and `speeds` are those to choose from, the slowest first. */
  fan: { isOn: boolean, mode: Word<'fan'>, modes: readonly NonNullable<Word<'fan'>>[], speed: number | null, speeds: readonly number[] }
  /** `volume` from 0 to 100. `does` are the actions that it knows itself, left out when the source does not say. */
  media: { state: Word<'media'>, title: string | null, volume: number | null, isTv?: boolean, does?: readonly string[] }
  /** A number where it is a number. */
  sensor: { state: number | string | null, unit: string | null }
  weather: { state: Word<'weather'>, temperature: number | null, unit: '°C', daily: readonly Forecast[], hourly: readonly Forecast[] }
  calendar: { events: readonly Event[] }
  /** What the home sets in one go, like the lamps for cooking. `startedAt` like 2026-12-25T18:00:00Z, null when it never was. */
  scene: { startedAt: string | null }
  /** In the order of the source, each group together. */
  list: { items: readonly Item[] }
  /** Today and later, in order. */
  meals: { meals: readonly Meal[] }
}
export type Kind = keyof Fields
/** `label` null when the source has no name for it. `area` and `floor` are where it is, null or left out when the source does not say. `oldSince` is null when it is right, else the last moment at which it was, like 2026-12-25T00:00:00.000Z. */
type Common = { label: string | null, isThere: boolean, oldSince: string | null, area?: string | null, floor?: Floor | null }
export type Thing = { [K in Kind]: { kind: K } & Common & Fields[K] }[Kind]

/** Of these a dashboard can have all. Never of scenes, because one can have a lock in it, or of sensors, that say who is where. */
export const MANY = ['light', 'cover', 'climate', 'fan', 'media', 'weather', 'calendar', 'list', 'meals'] as const satisfies readonly Kind[]
export type ManyKind = typeof MANY[number]
export const isMany = (kind: unknown): kind is ManyKind => MANY.some((one) => one === kind)
/** What a dashboard asks for under a name of its own. Without an optional one it is still whole. With `many` it is everything of this kind that the home has, now and later. `ask` says to a person what it is, in a few words. */
export type Need = { can: readonly string[], ask?: string } & ({ kind: Kind, optional: boolean, many?: false } | { kind: ManyKind, optional: true, many: true })
/** What a page calls one of many: the need, the connection and the id there. No name of its own has a slash, so a page knows them apart. */
export type NameOfMany = `${string}/${string}/${string}`
export const nameOfMany = (need: string, { from, id }: { from: string, id: string }): NameOfMany => `${need}/${from}/${id}`
/** Something that a connection has. `isHidden` when the home itself keeps it out of sight. */
export type Offered = { id: string, kind: Kind, label: string, isHidden?: boolean }

export type Value = boolean | number | string | { item: string, done: boolean }
type Change = {
  /** The value for the source, or null when it makes no sense. */
  read: (value: unknown) => Value | null
  /** Only the newest value counts, so older ones that still wait can be left out. */
  canSkip: boolean
}
const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 100
const LEVEL: Change = { read: (value) => (typeof value === 'number' && value >= 0 && value <= 100 ? Math.round(value) : null), canSkip: true }
const GO: Change = { read: (value) => value === true || null, canSkip: false }
const oneOf = (words: readonly string[]): Change => ({ read: (value) => words.find((word) => word === value) ?? null, canSkip: true })

/** Everything a page can ever change. */
export const ACTIONS: Readonly<Record<Kind, Readonly<Record<string, Change>>>> = {
  light: {
    switch: { read: (value) => (typeof value === 'boolean' ? value : null), canSkip: false },
    dim: LEVEL,
  },
  scene: { start: GO },
  /** The source knows how warm it may be, and refuses the rest. */
  climate: { set: { read: (value) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10) / 10 : null), canSkip: true }, mode: oneOf(WORDS.heating) },
  fan: { mode: oneOf(WORDS.fan), speed: LEVEL },
  media: { on: GO, off: GO, play: GO, pause: GO, next: GO, volume: LEVEL, volume_up: GO, volume_down: GO },
  list: {
    tick: {
      read: (value) => {
        const { item, done } = Object(value)
        return isId(item) && typeof done === 'boolean' ? { item, done } : null
      },
      canSkip: false,
    },
  },
  cover: {}, sensor: {}, weather: {}, calendar: {}, meals: {},
}
/** Everything a page can ever ask, with what checks the value, null when it makes no sense. */
export const QUESTIONS: Readonly<Partial<Record<Kind, Readonly<Record<string, (value: unknown) => string | null>>>>> = {
  meals: { recipe: (value) => (isId(value) ? value : null) },
}

/** Every word that can be in "can" for a kind. */
export const rightsOf = (kind: Kind): readonly string[] => [...Object.keys(ACTIONS[kind]), ...Object.keys(QUESTIONS[kind] ?? {})]

/** What Chromium can show. Never an SVG, that can do more than show a picture. */
export const PICTURES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']
export const MOST_FOR_PICTURE = 5_000_000
export const typeOf = ({ headers }: Response) => (headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
/** Stops as soon as it is more than a picture can be, or than `most`. */
export const bytesOf = async ({ body }: Response, most = MOST_FOR_PICTURE) => {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of body ?? []) {
    size += part.length
    if (size > most) throw new Error('This is too much to load.')
    parts.push(part)
  }
  return Buffer.concat(parts)
}

export type Picture = { type: string, bytes: Buffer }
/** What only the sender of a message knows how to do. `button` is null when it was only seen. */
export type Sender = {
  name: string
  /** When one connection sends for several. Each has its own tags. */
  phone?: string
  picture: (address: string) => Promise<Picture>
  seen: (message: { id: string, title: string, tag: string | null }, button: string | null) => Promise<void>
}
/** For a connection that signs in somewhere for every screen. */
export type SignIn = {
  screens: readonly { id: string, name: string }[]
  /** What it remembered with `keep`, also after a restart. Both treat it as a secret. */
  kept: unknown
  keep: (value: unknown) => Promise<void>
}
/** What the buzzer of a screen can play, counted from 1. `Sound` in `protocol/src/sound.rs` has the notes. */
export const SOUNDS = ['bell', 'timer'] as const
export type Sound = typeof SOUNDS[number]
/** What a connection gets that may send messages to screens. `src/messages/messages.ts` has what is in one. */
export type Post = SignIn & {
  /** Fails with the reason when the message is refused. */
  send: (input: unknown, sender: Omit<Sender, 'name'>) => void
  withdraw: (tag: string, phone?: string) => void
}

/** What a screen measures. `air` is that of the device until `isRoom`. It and `percent`, of its battery, are null while nobody knows or when it has none. */
export type Sensed = { isOnline: boolean, air: { celsius: number, humidity: number, isRoom: boolean } | null, percent: number | null }
/** What a connection gets that hears what the screens measure. `read` gives null while nothing is known of a screen. */
export type Senses = SignIn & { read: (screen: string) => Sensed | null }
/** What the owner lets a connection do for the screens. `folder` is where it may keep files of its own. They are private, and go when the connection is deleted. */
export type Screens = { post?: Post, senses?: Senses, folder?: string }

/** Something an app can do or answer. `input` is a JSON Schema. */
export type Action = { name: string, what: string, input: object, changes: boolean }
/** Whether an action only looks can depend on what it gets. Many apps do not tell, then it is unknown. */
export type Effect = 'looks' | 'changes' | 'unknown'
export type KnownAction = Action & {
  effect?: (input: unknown) => Effect
  /** What an answer looks like, as a JSON Schema, when the app says it. */
  output?: object
  /** When its answers are of several sorts, which one this input gets, like the path of an API. */
  sort?: (input: unknown) => string
  /** What the answer to another action of this app is after this change. For tries, where it is only pretended. */
  shows?: (input: unknown, asked: { action: string, input: unknown, answer: unknown }) => unknown
}

/** Why there is no new answer, with the last one that was right. */
export class Old extends Error {
  answer: unknown
  at: Date
  constructor({ message, cause }: Error, answer: unknown, at: Date) {
    super(message, { cause })
    this.answer = answer
    this.at = at
  }
}
/** The actions of one connection. `call` can fail with `Old`. Errors are for people, and never have a key in them. */
export type Offer = {
  actions: () => Promise<readonly KnownAction[]>
  call: (action: string, input: unknown) => Promise<unknown>
  /** Only for an answer that is at hand, so that asking again costs nothing. Calls `changed` when it may be another one. Returns a function that ends it. */
  watch?: (action: string, changed: () => void) => (() => void) | null
}
/** Always everything that is wanted, never a part. `at` is the last moment at which this was right, null before the first time. */
export type News = { isAway: boolean, at: Date | null, things: Readonly<Record<string, Thing>> }

export type Connection = {
  /** Resolves when the source has done it. Fails with a reason a person can read. */
  act: (id: string, action: string, value: unknown) => Promise<void>
  /** For what is too much to follow, like one recipe. */
  ask?: (id: string, question: string, value: unknown) => Promise<unknown>
  /** A picture that a thing or an answer named in a field `picture`. */
  picture?: (id: string) => Promise<Picture>
  /** Whether any page listens, at first none. A source that is asked again and again can be asked less while nobody does. */
  listening?: (isListening: boolean) => void
  /** Someone looks at this now, so a source that is asked now and then is asked again. It sees to it itself that this is not too often. */
  fresh?: (id: string) => void
  /** Follows these from now on, at least one, without a gap for what it follows already. A source without this is opened again. */
  want?: (wanted: readonly string[]) => void
  /** What it can do and answer by itself, besides its things. */
  offer?: Offer
  close: () => void
}

/** The file with the secret of a connection, for one that gets a new secret while it is used. It is in the secret as `file`. */
export type SecretFile = { name: string, read: () => unknown, write: (secret: object) => Promise<void> }

/** What the owner fills in for a connection. An `address` starts with http:// or https://. `addresses` are several, each under a name: { "Noor": "https://..." }. */
export type Field = { name: string, label: string, help: string, type: 'text' | 'number' | 'address' | 'addresses', isSecret: boolean, isOptional?: boolean }

/** `any`, because in a list of sources each has settings of its own, that only it reads. */
export type Source<Settings = any> = {
  /** Its name in the settings. */
  kind: string
  /** Its name for people. */
  label: string
  /** When one of them is secret, all of them are in the file that the settings name in "access". */
  fields: readonly Field[]
  /** The actions that are known before it is connected. Only there when its connections have an offer. */
  offers?: readonly KnownAction[]
  /** Checks what is in the settings. Errors say what to correct. */
  read: (settings: Record<string, unknown>) => Settings
  /** What it can have for pages. Empty for an app that only has actions. */
  kinds: readonly Kind[]
  /** What an id is, or null when a page can never have it. */
  kindOf: (id: string) => Kind | null
  /** What there is to choose from, before anything is chosen. */
  list: (settings: Settings, secret: unknown) => Promise<Offered[]>
  /** `secret` is what is in the file that the settings name in "access", or null. Errors never show it. */
  open: (settings: Settings, secret: unknown, wanted: readonly string[], news: (news: News) => void, say: (text: string) => void, screens?: Screens) => Connection
}
