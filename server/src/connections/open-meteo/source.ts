import { setTimeout as wait } from 'node:timers/promises'
import * as v from 'valibot'
import { maybe, read } from '@elsmr/aplat-core'
import type { Forecast, Thing } from '@elsmr/aplat-kit'
import type { News, Source } from '../../things/connection.ts'

type Place = { latitude: number, longitude: number }
type Row = Readonly<Record<string, number | null>>

const SECOND = 1000
const MOST_FOR_ANSWER = 10 * SECOND
/** Open-Meteo has something new every 15 minutes. */
const BETWEEN = 900 * SECOND
const ID = 'weather'

/** Our names and theirs. Their units are ours when we do not ask for others. */
const HOURLY = {
  temperature: 'temperature_2m', precipitation: 'precipitation', precipitation_probability: 'precipitation_probability',
  wind_speed: 'wind_speed_10m', wind_bearing: 'wind_direction_10m', humidity: 'relative_humidity_2m',
}
const DAILY = {
  temperature: 'temperature_2m_max', templow: 'temperature_2m_min', precipitation: 'precipitation_sum', precipitation_probability: 'precipitation_probability_max',
  wind_speed: 'wind_speed_10m_max', wind_bearing: 'wind_direction_10m_dominant', humidity: 'relative_humidity_2m_mean',
}

const WORDS: readonly (readonly [Forecast['condition'], readonly number[]])[] = [
  ['partlycloudy', [2]], ['cloudy', [3]], ['fog', [45, 48]], ['rainy', [51, 53, 55, 61, 63, 80, 81]], ['pouring', [65, 82]],
  ['snowy-rainy', [56, 57, 66, 67]], ['snowy', [71, 73, 75, 77, 85, 86]], ['lightning-rainy', [95, 96, 99]],
]
const wordFor = ({ weather_code: code, is_day: isDay }: Row) =>
  (code === 0 || code === 1 ? (isDay === 0 ? 'clear-night' : 'sunny') : WORDS.find(([, codes]) => codes.includes(code!))?.[0] ?? null)

const NUMBER = maybe(v.number())
/** They send one list for each value. */
const LISTS = v.objectWithRest({ time: v.array(v.pipe(v.number(), v.finite())) }, v.fallback(v.array(NUMBER), []))
const WEATHER = v.object({ current: v.object({ temperature_2m: v.number(), weather_code: NUMBER, is_day: NUMBER }), hourly: LISTS, daily: LISTS })

/** We want one row for each moment. */
const rowsOf = (lists: v.InferOutput<typeof LISTS>): Row[] => lists.time.map((_, i) => Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, list[i] ?? null])))
const forecastOf = (names: typeof HOURLY & { templow?: string }) => (row: Row): Forecast => {
  const at = (name?: string) => (name ? row[name] ?? null : null)
  return {
    datetime: new Date(Number(row.time) * SECOND).toISOString(),
    condition: wordFor(row),
    temperature: at(names.temperature),
    templow: at(names.templow),
    precipitation: at(names.precipitation),
    precipitation_probability: at(names.precipitation_probability),
    wind_speed: at(names.wind_speed),
    wind_bearing: at(names.wind_bearing),
    humidity: at(names.humidity),
  }
}

export const readWeather = (json: unknown): Thing => {
  const { current, hourly, daily } = read(WEATHER, json, 'strange data')
  return {
    kind: 'weather', label: null, isThere: true, oldSince: null, state: wordFor(current), temperature: current.temperature_2m, unit: '°C',
    daily: rowsOf(daily).map(forecastOf(DAILY)), hourly: rowsOf(hourly).map(forecastOf(HOURLY)),
  }
}

const ask = async ({ latitude, longitude }: Place, signal: AbortSignal): Promise<Thing> => {
  const query = new URLSearchParams({
    latitude: String(latitude), longitude: String(longitude), timezone: 'auto', timeformat: 'unixtime', forecast_hours: '48',
    current: 'temperature_2m,weather_code,is_day',
    hourly: [...Object.values(HOURLY), 'weather_code', 'is_day'].join(),
    daily: [...Object.values(DAILY), 'weather_code'].join(),
  })
  const answer = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(MOST_FOR_ANSWER)]) })
  if (!answer.ok) throw new Error(`it answered ${answer.status}`)
  return readWeather(await answer.json())
}

/** Weather without a key, for one place. */
export const openMeteo: Source<Place> = {
  kind: 'open-meteo',
  label: 'Open-Meteo',
  fields: [
    { name: 'latitude', label: 'Latitude', help: 'How far north, like 52.52. South of the equator it is below zero.', type: 'number', isSecret: false },
    { name: 'longitude', label: 'Longitude', help: 'How far east, like 13.41. West of Greenwich it is below zero.', type: 'number', isSecret: false },
  ],
  read: ({ latitude, longitude }) => {
    const isWithin = (value: unknown, most: number): value is number => typeof value === 'number' && Math.abs(value) <= most
    if (!isWithin(latitude, 90) || !isWithin(longitude, 180)) throw new Error('it needs the place as numbers, "latitude" from -90 to 90 and "longitude" from -180 to 180.')
    return { latitude, longitude }
  },
  kinds: ['weather'],
  kindOf: (id) => (id === ID ? 'weather' : null),
  list: async () => [{ id: ID, kind: 'weather', label: 'Weather' }],
  open: (place, _, wanted, news, say) => {
    const closing = new AbortController()
    const { signal } = closing
    const run = async () => {
      let known: News = { isAway: true, at: null, things: {} }
      for (let failures = 0; !signal.aborted;) {
        try {
          known = { isAway: false, at: new Date(), things: { [ID]: await ask(place, signal) } }
          if (failures) say('Open-Meteo is there again')
          failures = 0
        } catch (error) {
          known = { ...known, isAway: true }
          if (!failures && !signal.aborted) say(`Open-Meteo is offline: ${Object(error).message ?? error}`)
          failures++
        }
        if (signal.aborted) return
        news(known)
        await wait(failures ? Math.min(2 ** failures * 5 * SECOND, BETWEEN) : BETWEEN, null, { signal }).catch(() => {})
      }
    }
    if (wanted.length) void run()
    return { act: async () => { throw new Error('Weather cannot be changed.') }, close: () => closing.abort() }
  },
}
