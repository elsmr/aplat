import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readEntities } from '../src/connections/home-assistant/data.ts'
import { metersIn } from '../src/connections/home-assistant/energy.ts'
import { itemsOf, mealsOf, recipeOf } from '../src/connections/norish/translate.ts'
import { readWeather } from '../src/connections/open-meteo/source.ts'

/** The same answer from a newer app: every list with names has a field more, and what we can do without is something else now. */
const newer = (value: unknown): unknown => (Array.isArray(value) ? value.map(newer) : typeof value === 'object' && value !== null ? { ...Object.fromEntries(Object.entries(value).map(([name, one]) => [name, newer(one)])), brandNew: { a: [1] } } : value)

test('an app that is newer than Aplat never takes a page away', () => {
  const lists = { time: [1_700_000_000], temperature_2m: [1], temperature_2m_max: [2], weather_code: [0] }
  const weather = { current: { temperature_2m: 5, weather_code: 0, is_day: 1 }, hourly: lists, daily: lists }
  assert.deepEqual(readWeather(newer(weather)), readWeather(weather))
  assert.partialDeepStrictEqual(readWeather({ ...weather, current: { temperature_2m: 5, weather_code: 'clear', is_day: true } }), { temperature: 5, state: null })
  const recipe = { name: 'Soup', systemUsed: 'metric', recipeIngredients: [{ ingredientName: 'Salt', amount: 1, unit: 'g' }], steps: [{ step: 'Cook' }], images: [{ image: '/a.png' }] }
  assert.deepEqual(recipeOf(newer(recipe)), recipeOf(recipe))
  assert.deepEqual(itemsOf([{ id: 'a', name: 'Milk', amount: 'two', storeId: 5 }], [{ id: 's', name: 5 }]), [{ id: 'a', text: 'Milk', group: null, done: false }])
  assert.partialDeepStrictEqual(mealsOf([{ date: '2026-12-29', slot: 5, recipeName: 'Pie', servings: 'two' }]), [{ title: 'Pie', moment: null, people: null }])
  assert.deepEqual(metersIn({ energy_sources: [{ type: 'grid', stat_energy_from: 'a', stat_energy_to: 'b' }, { type: 'wind', turbine: 5 }] }), { from: ['a'], sun: [], to: ['b'], hasBattery: false })
  assert.deepEqual(readEntities({}, { a: { 'light.a': { s: 'on', a: {}, lc: 'now', z: 5 } }, z: 5 }), { 'light.a': { state: 'on', attributes: {} } })
})

test('a meter that cannot be read is said, because without it the sum would be wrong', () => {
  assert.throws(() => metersIn({ energy_sources: [{ type: 'grid', flow_from: [{ stat_energy_from: 'a' }, {}] }] }), /strange/)
})
