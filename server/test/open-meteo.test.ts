import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { openMeteo, readWeather } from '../src/connections/open-meteo/source.ts'
import type { News } from '../src/things/connection.ts'
import { said } from './fits.ts'

const answer = {
  current: { time: 1798152300, temperature_2m: 6.4, weather_code: 1, is_day: 0 },
  hourly: { time: [1798149600], temperature_2m: [6.9], weather_code: [61], is_day: [0], precipitation: [0.2], precipitation_probability: [30], wind_speed_10m: [11], wind_direction_10m: [289], relative_humidity_2m: [87] },
  daily: { time: [1798066800], temperature_2m_max: [9.4], temperature_2m_min: [5.5], weather_code: [1], precipitation_sum: [8.7], precipitation_probability_max: [100], wind_speed_10m_max: [20.8], wind_direction_10m_dominant: [263], relative_humidity_2m_mean: [null] },
}

test('weather has the shape of our kind', () => {
  assert.deepEqual(readWeather(answer), {
    kind: 'weather', label: null, isThere: true, oldSince: null, state: 'clear-night', temperature: 6.4, unit: '°C',
    hourly: [{ datetime: '2026-12-24T22:00:00.000Z', condition: 'rainy', temperature: 6.9, templow: null, precipitation: 0.2, precipitation_probability: 30, wind_speed: 11, wind_bearing: 289, humidity: 87 }],
    daily: [{ datetime: '2026-12-23T23:00:00.000Z', condition: 'sunny', temperature: 9.4, templow: 5.5, precipitation: 8.7, precipitation_probability: 100, wind_speed: 20.8, wind_bearing: 263, humidity: null }],
  })
  for (const odd of [null, 'x', {}, { ...answer, daily: { time: ['x'] } }, { ...answer, hourly: null }]) assert.throws(() => readWeather(odd), /strange/)
})

test('asks for the place in the settings, and is away while there is no answer', async (t) => {
  assert.throws(() => openMeteo.read({}), /"latitude"/)
  const replies = [() => Response.json(answer), () => new Response('', { status: 500 })]
  const asked: URL[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(new URL(url))
    return replies[asked.length - 1]()
  })
  const open = async () => {
    const heard: News[] = []
    const connection = openMeteo.open(openMeteo.read({ latitude: 1.5, longitude: -2 }), null, ['weather'], (news) => heard.push(said(news)), () => {})
    await wait(50)
    connection.close()
    await assert.rejects(connection.act('weather', 'switch', true))
    return heard.map(({ isAway, things }) => [isAway, Object.keys(things)])
  }
  assert.deepEqual([await open(), await open()], [[[false, ['weather']]], [[true, []]]])
  assert.deepEqual([asked[0].searchParams.get('latitude'), asked[0].searchParams.get('longitude')], ['1.5', '-2'])
})
