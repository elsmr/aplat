import assert from 'node:assert/strict'
import { test } from 'node:test'
import { daysOf, glanceOf, hoursOf, outlookOf, weather, windOf } from '../weather.js'
import { textOf } from '../parts.js'

const NOW = new Date(2026, 11, 28, 14, 20)
const hour = (later, precipitation = 0, more = {}) => ({ datetime: new Date(2026, 11, 28, 14 + later).toISOString(), condition: precipitation ? 'rainy' : 'cloudy', temperature: 7.4, templow: null, precipitation, wind_speed: 22, wind_bearing: 270, ...more })
const day = (later, precipitation = 0, more = {}) => ({ datetime: new Date(2026, 11, 28 + later).toISOString(), condition: precipitation ? 'rainy' : 'partlycloudy', temperature: 10.4, templow: 4.6, precipitation, ...more })
const DRY = Array.from({ length: 48 }, (_, i) => hour(i))
const wet = (...hours) => DRY.map((one, i) => (hours.includes(i) ? hour(i, 1.2) : one))
const sky = (hourly = DRY, daily = [0, 1, 2, 3, 4, 5].map((i) => day(i))) => ({ state: 'cloudy', temperature: 8, oldSince: null, hourly, daily })

test('hours that are over are left out, and the rest is in two parts', () => {
  const [next, later] = hoursOf(sky([hour(-2), hour(-1), ...DRY]), NOW)
  assert.deepEqual([next.length, later.length, next[0].at.getHours()], [24, 24, 14])
  assert.deepEqual(daysOf(sky(DRY, [day(-1), day(0), day(1)]), NOW).map(({ high, low }) => [low, high]), [[5, 10], [5, 10]])
})

test('the outlook says when it changes', () => {
  const say = (...given) => { const { title, about } = outlookOf(sky(...given), NOW); return [title, about] }
  assert.deepEqual(say(wet(3, 4, 5)), ['Rain from 17:00', 'Dry again at 20:00'])
  assert.deepEqual(say(wet(12, 13)), ['Rain from 02:00', 'Dry again at 04:00'])
  assert.deepEqual(say(wet(20)), ['Rain tomorrow from 10:00', 'Dry again at 11:00'])
  assert.deepEqual(say(wet(0, 1)), ['Dry again at 16:00', 'Rain'])
  assert.deepEqual(say(DRY.map((_, i) => hour(i, 2))), ['Rain', ''])
  assert.deepEqual(say(DRY.map((one, i) => (i === 2 ? hour(i, 1, { condition: 'snowy' }) : one)))[0], 'Snow from 16:00')
  assert.deepEqual(say(), ['Dry all week', 'Tomorrow partly cloudy, 5° to 10°'])
  assert.deepEqual(say(DRY, [day(0), day(1), day(2, 8)])[0], 'Dry until Wednesday')
  assert.deepEqual(say(DRY, [day(0), day(1, 8)])[0], 'Dry until tomorrow')
  assert.deepEqual(say([], []), ['Cloudy', ''])
})

test('Home gets the night by day, and tomorrow in the evening', () => {
  assert.deepEqual(glanceOf(sky(), NOW), { title: 'Dry all week', about: '7° tonight' })
  assert.deepEqual(glanceOf(sky(), new Date(2026, 11, 28, 20)), { title: 'Dry all week', about: 'Tomorrow 5° to 10°' })
  assert.deepEqual(glanceOf(sky(wet(3)), NOW), { title: 'Rain from 17:00', about: 'Dry again at 18:00' })
})

test('the wind comes from somewhere, when anyone knows', () => {
  assert.deepEqual([windOf(hour(0)), windOf(hour(0, 0, { wind_bearing: 350 })), windOf(hour(0, 0, { wind_bearing: null })), windOf(hour(0, 0, { wind_speed: 1 })), windOf(hour(0, 0, { wind_speed: null })), windOf(undefined)],
    ['Wind 22 km/h from the west', 'Wind 22 km/h from the north', 'Wind 22 km/h', 'No wind', '', ''])
})

test('the page is there with numbers missing', () => {
  const page = (all) => {
    const view = weather({ my: { part: 'After that' }, home: { outside: { sign: null, degrees: null, oldSince: null }, weather: all, sunTimes: { rise: null, set: null } } })
    return textOf(view.pages.Weather.draw())
  }
  const none = { temperature: null, templow: null, precipitation: null, condition: null, wind_speed: null }
  for (const all of [sky(), sky(wet(2)), sky([], []), sky(DRY.map((_, i) => hour(i, 0, none)), [day(0, 0, none), day(1, 0, none)]), sky(DRY.slice(0, 5), [day(0)])]) assert.doesNotMatch(page(all), /NaN|undefined|null|Infinity/)
})
