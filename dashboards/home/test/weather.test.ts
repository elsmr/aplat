import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Forecast } from '/kit/aplat.d.ts'
import { daysOf, hoursOf, outlookOf, peaksOf, weather, windOf } from '../weather.ts'
import { textOf } from '../parts.ts'
import type { Day, Hour, Weather } from '../weather.ts'

const NOW = new Date(2026, 11, 28, 14, 20)
const hour = (later: number, precipitation: number | null = 0, more: Partial<Hour> = {}): Hour & Partial<Forecast> => ({ datetime: new Date(2026, 11, 28, 14 + later).toISOString(), condition: precipitation ? 'rainy' : 'cloudy', temperature: 7.4, templow: null, precipitation, wind_speed: 22, wind_bearing: 270, ...more })
const day = (later: number, precipitation = 0, more: Partial<Day> = {}): Day => ({ datetime: new Date(2026, 11, 28 + later).toISOString(), condition: precipitation ? 'rainy' : 'partlycloudy', temperature: 10.4, templow: 4.6, precipitation, ...more })
const DRY = Array.from({ length: 48 }, (_, i) => hour(i))
const wet = (...hours: number[]) => DRY.map((one, i) => (hours.includes(i) ? hour(i, 1.2) : one))
const sky = (hourly = DRY, daily = [0, 1, 2, 3, 4, 5].map((i) => day(i))) => ({ state: 'cloudy' as const, temperature: 8, oldSince: null, hourly, daily })

test('hours that are over are left out', () => {
  const hours = hoursOf(sky([hour(-2), hour(-1), ...DRY]), NOW)
  assert.deepEqual([hours.length, hours[0].at.getHours()], [48, 14])
  assert.deepEqual(daysOf(sky(DRY, [day(-1), day(0), day(1)]), NOW).map(({ high, low }) => [low, high]), [[5, 10], [5, 10]])
})

test('the outlook says when it changes', () => {
  const say = (...given: Parameters<typeof sky>) => { const { title, about } = outlookOf(sky(...given), NOW); return [title, about] }
  assert.deepEqual(say(wet(3, 4, 5)), ['Rain from 17:00', 'Dry again at 20:00'])
  assert.deepEqual(say(wet(12, 13)), ['Rain from 02:00', 'Dry again at 04:00'])
  assert.deepEqual(say(wet(20)), ['Rain tomorrow from 10:00', 'Dry again at 11:00'])
  assert.deepEqual(say(wet(0, 1)), ['Dry again at 16:00', 'Rain'])
  assert.deepEqual(say(DRY.map((_, i) => hour(i, 2))), ['Rain', ''])
  assert.deepEqual(say(DRY.map((one, i) => (i === 2 ? hour(i, 1, { condition: 'snowy' }) : one)))[0], 'Snow from 16:00')
  assert.deepEqual(say(), ['Dry all week', ''])
  assert.deepEqual(say(DRY, [day(0), day(1), day(2, 8)])[0], 'Dry until Wednesday')
  assert.deepEqual(say(DRY, [day(0), day(1, 8)])[0], 'Dry until tomorrow')
  assert.deepEqual(say([], []), ['Cloudy', ''])
})

test('the wind is one word, when anyone knows', () => {
  assert.deepEqual([0, 5.9, 6, 19, 20, 38, 39, 61, 62, null, undefined].map(windOf), ['Calm', 'Calm', 'Light', 'Light', 'Fresh', 'Fresh', 'Strong', 'Strong', 'Storm', null, null])
})

test('each shower says the most that falls in an hour', () => {
  const rain = (...all: (number | null)[]) => peaksOf(hoursOf(sky(all.map((one, i) => hour(i, one))), NOW))
  assert.deepEqual([rain(1, 3, 2, 0, 0, 0, 1), rain(1, 0, 3), rain(2, 2, 2, 2), rain(0, 0.1, null)], [[1, 6], [2], [0, 3], []])
})

const pageOf = (all: Weather, shows: string | null = null) => {
  const view = weather({ my: { shows }, home: { outside: { sign: null, degrees: null, oldSince: null }, weather: all, sunTimes: { rise: null, set: null } } } as unknown as Parameters<typeof weather>[0])
  return textOf(view.pages.Weather.draw(''))
}
test('rain shows when it comes in the hours that one sees, else how warm it is', () => {
  const START = Math.floor(Date.now() / 3_600_000) * 3_600_000
  const from = (wetAt: number) => sky(DRY.map((one, i) => ({ ...one, datetime: new Date(START + i * 3_600_000).toISOString(), precipitation: i === wetAt ? 1.2 : 0 })))
  const chosen = (page: string) => /aria-pressed="true">(\w+)</.exec(page)?.[1]
  assert.deepEqual([chosen(pageOf(from(5))), chosen(pageOf(from(30))), chosen(pageOf(from(5), 'Temperature')), chosen(pageOf(from(-1), 'Rain'))], ['Rain', 'Temperature', 'Temperature', 'Rain'])
  assert.match(pageOf(from(-1), 'Rain'), />No rain</)
})

test('the page is there with numbers missing', () => {
  const none = { temperature: null, templow: null, precipitation: null, condition: null, wind_speed: null }
  for (const all of [sky(), sky(wet(2)), sky([], []), sky(DRY.map((_, i) => hour(i, 0, none)), [day(0, 0, none), day(1, 0, none)]), sky(DRY.slice(0, 5), [day(0)])]) for (const shows of ['Rain', 'Temperature']) assert.doesNotMatch(pageOf(all, shows), /NaN|undefined|null|Infinity/)
})
