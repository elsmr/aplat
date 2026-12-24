/** What a page can show and change, whatever it comes from. A connection translates its source to this. */

/** The words that `state` can be. A source that says something else gives null. */
export const WORDS = {
  cover: ['open', 'opening', 'closed', 'closing'],
  climate: ['off', 'heat', 'cool', 'heat_cool', 'auto', 'dry', 'fan_only'],
  media: ['off', 'on', 'standby', 'idle', 'buffering', 'paused', 'playing'],
  weather: ['sunny', 'clear-night', 'partlycloudy', 'cloudy', 'fog', 'windy', 'windy-variant', 'rainy', 'pouring', 'snowy', 'snowy-rainy',
    'hail', 'lightning', 'lightning-rainy', 'exceptional'],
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

type Fields = {
  /** `level` from 0 to 100, 0 when it is off. */
  light: { isOn: boolean, level: number }
  /** `position` from 0, closed, to 100, open. */
  cover: { state: Word<'cover'>, position: number | null }
  /** Temperatures in the unit of the home. */
  climate: { state: Word<'climate'>, target: number | null, current: number | null }
  /** `volume` from 0 to 100. */
  media: { state: Word<'media'>, title: string | null, volume: number | null }
  /** A number where it is a number. */
  sensor: { state: number | string | null, unit: string | null }
  weather: { state: Word<'weather'>, temperature: number | null, unit: '°C', daily: readonly Forecast[], hourly: readonly Forecast[] }
  calendar: { events: readonly Event[] }
}
export type Kind = keyof Fields
/** `label` null when the source has no name for it. `oldSince` is null when it is right, else the last moment at which it was, like 2026-12-25T00:00:00.000Z. */
type Common = { label: string | null, isThere: boolean, oldSince: string | null }
export type Thing = { [K in Kind]: { kind: K } & Common & Fields[K] }[Kind]

type Action = {
  /** The value for the source, or null when it makes no sense. */
  read: (value: unknown) => boolean | number | null
  /** Only the newest value counts, so older ones that still wait can be left out. */
  canSkip: boolean
}
/** Everything a page can ever change. */
export const ACTIONS: Readonly<Record<Kind, Readonly<Record<string, Action>>>> = {
  light: {
    switch: { read: (value) => (typeof value === 'boolean' ? value : null), canSkip: false },
    dim: { read: (value) => (typeof value === 'number' && value >= 0 && value <= 100 ? Math.round(value) : null), canSkip: true },
  },
  cover: {}, climate: {}, media: {}, sensor: {}, weather: {}, calendar: {},
}

/** Always everything that is wanted, never a part. `at` is the last moment at which this was right, null before the first time. */
export type News = { isAway: boolean, at: Date | null, things: Readonly<Record<string, Thing>> }

export type Connection = {
  /** Resolves when the source has done it. Fails with a reason a person can read. */
  act: (id: string, action: string, value: unknown) => Promise<void>
  close: () => void
}

export type Source<Settings = any> = {
  /** Its name in the settings. */
  kind: string
  /** Checks what is in the settings. Errors say what to correct. */
  read: (settings: Record<string, unknown>) => Settings
  /** What an id is, or null when a page can never have it. */
  kindOf: (id: string) => Kind | null
  /** What there is to choose from, before anything is chosen. */
  list: (settings: Settings, secret: unknown) => Promise<{ id: string, kind: Kind, label: string }[]>
  /** `secret` is what is in the file that the settings name in "access", or null. Errors never show it. */
  open: (settings: Settings, secret: unknown, wanted: readonly string[], news: (news: News) => void, say: (text: string) => void) => Connection
}
