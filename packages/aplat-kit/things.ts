/** What a page and the server say to each other about a home, whatever it comes from. The types come from the schemas. */
import * as v from 'valibot'

const listOf = <const S extends v.GenericSchema>(one: S) => v.pipe(v.array(one), v.readonly())
const TEXT = v.nullable(v.string())
const NUMBER = v.nullable(v.number())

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

/** Of an hour or a day. Temperatures in °C, precipitation in mm, wind in km/h and in degrees that it comes from, humidity and probability from 0 to 100. */
const FORECAST = v.object({
  /** The start of the hour or day, like 2026-12-25T00:00:00Z. */
  datetime: v.string(),
  condition: v.nullable(v.picklist(WORDS.weather)),
  /** Of a day the highest, with the lowest in `templow`. An hour has no `templow`. */
  temperature: NUMBER,
  templow: NUMBER,
  precipitation: NUMBER,
  precipitation_probability: NUMBER,
  wind_speed: NUMBER,
  wind_bearing: NUMBER,
  humidity: NUMBER,
})
/** A whole day has dates without a time, and ends on the day after. */
const EVENT = v.object({ title: v.string(), start: v.string(), end: v.string(), place: v.string() })
/** `id` is for "tick". `text` has the amount in it. `group` is where it belongs, like a shop. */
const ITEM = v.object({ id: v.string(), text: v.string(), group: TEXT, done: v.boolean() })
/** `day` like 2026-12-25. `recipe` is for the question "recipe", `picture` for `home.picture`. */
const MEAL = v.object({ day: v.string(), moment: v.nullable(v.picklist(WORDS.meals)), title: v.string(), people: NUMBER, recipe: TEXT, picture: TEXT })
/** The answer to the question "recipe". Ingredients have their amount in the text, for as many people as the meal says. */
export const RECIPE = v.object({ title: v.string(), ingredients: listOf(v.string()), steps: listOf(v.string()), minutes: NUMBER, picture: TEXT })
/** `level` is 0 on the ground floor, and null when nobody filled it in. */
const FLOOR = v.object({ name: v.string(), level: NUMBER })

/** What each kind of thing has. */
const FIELDS = {
  /**
   * `level` from 0 to 100, 0 when it is off. One that is not `isDimmable` can only be 0 or 100.
   * `members` is null for one lamp. For a group it has what is in it: the ids of the source, and for a page the names of those that the page has. `others` is how many more there are.
   */
  light: { isOn: v.boolean(), level: v.number(), isDimmable: v.boolean(), members: v.nullable(listOf(v.string())), others: v.number() },
  /** `position` from 0, closed, to 100, open. */
  cover: { state: v.nullable(v.picklist(WORDS.cover)), position: NUMBER },
  /**
   * Temperatures in the unit of the home. `mode` is `auto` while it follows its own plan, also when that is at comfort or eco now, and null for what
   * is none of these. `modes` are those that it has.
   */
  climate: { state: v.nullable(v.picklist(WORDS.climate)), target: NUMBER, current: NUMBER, mode: v.nullable(v.picklist(WORDS.heating)), modes: listOf(v.picklist(WORDS.heating)) },
  /** `isOn` is whether it turns now: one on `auto` can stand still. `modes` are those that it has. `speed` from 0 to 100, null when it has none, and `speeds` are those to choose from, the slowest first. */
  fan: { isOn: v.boolean(), mode: v.nullable(v.picklist(WORDS.fan)), modes: listOf(v.picklist(WORDS.fan)), speed: NUMBER, speeds: listOf(v.number()) },
  /** `volume` from 0 to 100. `does` are the actions that it knows itself, left out when the source does not say. */
  media: { state: v.nullable(v.picklist(WORDS.media)), title: TEXT, volume: NUMBER, isTv: v.optional(v.boolean()), does: v.optional(listOf(v.string())) },
  /** A number where it is a number. */
  sensor: { state: v.nullable(v.union([v.number(), v.string()])), unit: TEXT },
  weather: { state: v.nullable(v.picklist(WORDS.weather)), temperature: NUMBER, unit: v.literal('°C'), daily: listOf(FORECAST), hourly: listOf(FORECAST) },
  calendar: { events: listOf(EVENT) },
  /** What the home sets in one go, like the lamps for cooking. `startedAt` like 2026-12-25T18:00:00Z, null when it never was. */
  scene: { startedAt: TEXT },
  /** In the order of the source, each group together. */
  list: { items: listOf(ITEM) },
  /** Today and later, in order. */
  meals: { meals: listOf(MEAL) },
}
/** `oldSince` is null when it is right, else the last moment at which it was, like 2026-12-25T00:00:00.000Z. */
const ANY = { isThere: v.boolean(), oldSince: TEXT }
/** `label` null when the source has no name for it. `area` and `floor` are where it is, null or left out when the source does not say. */
const FROM_SOURCE = { ...ANY, label: TEXT, area: v.optional(TEXT), floor: v.optional(v.nullable(FLOOR)) }
/** `can` is what works now. */
const FOR_PAGE = { ...ANY, label: v.string(), area: TEXT, floor: v.nullable(FLOOR), can: listOf(v.string()) }

export type Kind = keyof typeof FIELDS
type Out<Entries extends v.ObjectEntries> = v.InferOutput<v.ObjectSchema<Entries, undefined>>
export type Fields = { [K in Kind]: Out<typeof FIELDS[K]> }
type Of<K extends Kind, Common> = { [Each in K]: { kind: Each } & Common & Fields[Each] }[K]
const eachWith = (common: v.ObjectEntries) => v.variant('kind', Object.entries(FIELDS).map(([kind, fields]) => v.object({ kind: v.literal(kind), ...common, ...fields })) as never)
/** As a connection gives it. */
export type Thing = Of<Kind, Out<typeof FROM_SOURCE>>
export const THING = eachWith(FROM_SOURCE) as v.GenericSchema<unknown, Thing>
/** As a page gets it. */
export type Seen<K extends Kind = Kind> = Of<K, Out<typeof FOR_PAGE>>
export const SEEN = eachWith(FOR_PAGE) as v.GenericSchema<unknown, Seen>

export type Forecast = v.InferOutput<typeof FORECAST>
export type Event = v.InferOutput<typeof EVENT>
export type Item = v.InferOutput<typeof ITEM>
export type Meal = v.InferOutput<typeof MEAL>
export type Recipe = v.InferOutput<typeof RECIPE>
export type Floor = v.InferOutput<typeof FLOOR>

/** Of these a dashboard can have all. Never of scenes, because one can have a lock in it, or of sensors, that say who is where. */
export const MANY = ['light', 'cover', 'climate', 'fan', 'media', 'weather', 'calendar', 'list', 'meals'] as const satisfies readonly Kind[]
export type ManyKind = typeof MANY[number]
export const isMany = (kind: unknown): kind is ManyKind => MANY.some((one) => one === kind)
/** What a page calls one of many: the need, the connection and the id there. No name of its own has a slash, so a page knows them apart. */
export type NameOfMany = `${string}/${string}/${string}`
export const nameOfMany = (need: string, { from, id }: { from: string, id: string }): NameOfMany => `${need}/${from}/${id}`

const ID = v.pipe(v.string(), v.minLength(1), v.maxLength(100))
const LEVEL = v.pipe(v.number(), v.minValue(0), v.maxValue(100), v.transform(Math.round))
const DEGREES = v.pipe(v.number(), v.finite(), v.transform((value) => Math.round(value * 10) / 10))
const TICK = v.object({ item: ID, done: v.boolean() })
export type Value = boolean | number | string | v.InferOutput<typeof TICK>
/** `value` is what a page may give with it. With `canSkip` only the newest value counts, so older ones that still wait can be left out. */
type Change = { value: v.GenericSchema<unknown, Value>, canSkip: boolean }
const GO: Change = { value: v.literal(true), canSkip: false }
const goTo = (value: Change['value']): Change => ({ value, canSkip: true })

/** Everything a page can ever change. */
export const ACTIONS: Readonly<Record<Kind, Readonly<Record<string, Change>>>> = {
  light: { switch: { value: v.boolean(), canSkip: false }, dim: goTo(LEVEL) },
  scene: { start: GO },
  /** The source knows how warm it may be, and refuses the rest. */
  climate: { set: goTo(DEGREES), mode: goTo(v.picklist(WORDS.heating)) },
  fan: { mode: goTo(v.picklist(WORDS.fan)), speed: goTo(LEVEL) },
  media: { on: GO, off: GO, play: GO, pause: GO, next: GO, volume: goTo(LEVEL), volume_up: GO, volume_down: GO },
  list: { tick: { value: TICK, canSkip: false } },
  cover: {}, sensor: {}, weather: {}, calendar: {}, meals: {},
}
/** Everything a page can ever ask, with what it may give. */
export const QUESTIONS: Readonly<Partial<Record<Kind, Readonly<Record<string, v.GenericSchema<unknown, string>>>>>> = {
  meals: { recipe: ID },
}

/** Every word that can be in "can" for a kind. */
export const rightsOf = (kind: Kind): readonly string[] => [...Object.keys(ACTIONS[kind]), ...Object.keys(QUESTIONS[kind] ?? {})]
