import assert from 'node:assert/strict'
import { test } from 'node:test'
import { barsOf, energy, metersOf, nowOf, partsMissing, spanOf, totalsOf } from '../energy.ts'
import { textOf } from '../parts.ts'
import type { Energy } from '../things.ts'
import type { Answer } from '../views.ts'

const NOW = new Date(2026, 11, 28, 13, 20)
const rowAt = (at: Date, from: number | null, sun: number | null, to: number | null, used: number | null) => ({ start: at.toISOString(), from, sun, to, used })

test('a period is whole days, the same all day long, and so many times back', () => {
  const span = (...asked: [period: string, back: number]) => { const { input: { period, start, end }, name, bars } = spanOf(...asked, NOW); return [period, start, end, name, bars.length] }
  assert.deepEqual(span('Day', 0), ['hour', '2026-12-28', '2026-12-29', 'Today', 24])
  assert.deepEqual(span('Day', 2), ['hour', '2026-12-26', '2026-12-27', 'Saturday 26 Dec', 24])
  assert.deepEqual(span('Week', 0), ['day', '2026-12-22', '2026-12-29', 'Last 7 days', 7])
  assert.deepEqual(span('Week', 4), ['day', '2026-11-24', '2026-12-01', '24 Nov to 30 Nov', 7])
  assert.deepEqual(span('Month', 10), ['day', '2026-02-01', '2026-03-01', 'February', 28])
  assert.deepEqual(span('Year', 1), ['month', '2025-01-01', '2026-01-01', '2025', 12])
  assert.deepEqual(spanOf('Day', 0, new Date(2026, 11, 28)), spanOf('Day', 0, new Date(2026, 11, 28, 23, 59)))
  assert.deepEqual(['Day', 'Month', 'Year'].map((period) => spanOf(period, 0, NOW).bars.map(({ label }) => label).filter(Boolean).slice(0, 3)), [['00:00', '03:00', '06:00'], ['1', '4', '7'], ['Jan', 'Feb', 'Mar']])
})

test('what is not known is no 0, not in a bar and not in a sum, and what is still to come is not unknown', () => {
  const { bars } = spanOf('Year', 0, NOW)
  const at = (month: number) => new Date(2026, month)
  const all = barsOf(bars, [rowAt(at(0), 160, null, null, null), rowAt(at(4), null, 8, 3, null), rowAt(at(7), 100, 90, 40, 150)])
  assert.deepEqual([0, 4, 7, 11].map((i) => [all[i].from, all[i].own, all[i].isUnknown]), [[160, null, true], [null, null, true], [100, 50, false], [null, null, false]])
  assert.deepEqual(totalsOf(all), { from: 260, own: 50, to: 43, used: 310 })
  assert.deepEqual(partsMissing(all), { from: true, own: true, to: true, used: true })
  assert.deepEqual(partsMissing([all[7], all[11]]), { from: false, own: false, to: false, used: false })
  assert.deepEqual(totalsOf([all[0]]), { from: 160, own: null, to: null, used: null })
  assert.deepEqual(totalsOf([]), { from: null, own: null, to: null, used: null })
})

test('what happens now in a few words', () => {
  const say = (sun: number | null, use: number | null, grid: number | null) => { const now = nowOf({ sun, use, grid }); return now && [now.title, now.about] }
  assert.deepEqual([say(0, 200, 200), say(2140, 620, -1520), say(null, 400, null), say(300, null, null), say(null, null, null)], [['200 W', 'In use'], ['620 W', 'Sun 2.1 kW'], ['400 W', 'In use'], ['300 W', 'Sun'], null])
})

test('meters are only asked when someone chose other ones than the usual', () => {
  const usual = [{ id: 'sensor.energy_dashboard', name: 'Usual' }]
  assert.deepEqual([metersOf(undefined), metersOf({ energyFrom: usual, energySun: usual })], [{}, {}])
  assert.deepEqual(metersOf({ energyFrom: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], energySun: usual, energyTo: [{ id: 'c', name: 'C' }] }), { meters: { from: ['a', 'b'], to: ['c'] } })
})

const pageOf = (now: Partial<Energy>, history: Partial<Answer>, my = {}) => {
  const app = { my: {}, home: { energy: { sun: 0, use: 200, grid: 200, hasSun: true, oldSince: null, ...now } }, page: { name: 'Energy' }, answer: () => ({ answer: null, problem: null, at: null, ...history }) }
  const view = energy(app as unknown as Parameters<typeof energy>[0])
  app.my = { ...view.state, ...my }
  return textOf(view.pages.Energy.draw(''))
}
test('the page is there without numbers, without a sun and without an answer', () => {
  assert.doesNotMatch(pageOf({}, {}), /NaN|undefined|null/)
  assert.match(pageOf({ sun: null, use: null, grid: null }, {}), />–<.*>–<.*>–</s)
  assert.doesNotMatch(pageOf({ hasSun: false, sun: null }, {}), />Sun<|>Sent</)
  assert.match(pageOf({}, { problem: 'Home Assistant is offline.' }), /Home Assistant is offline/)
  assert.match(pageOf({ sun: 900, grid: -700 }, {}), /To the grid/)
})
