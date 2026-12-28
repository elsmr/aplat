import assert from 'node:assert/strict'
import { test } from 'node:test'
import { follow, openMeter, percentOf } from '../src/battery.ts'
import type { Battery, Power } from '../src/battery.ts'

const MINUTE = 60_000
/** What is shown at the end of these readings, one per minute, and how often it changed on the way. */
const play = (readings: readonly (readonly [Power, number])[]) => {
  const levels = readings.reduce<NonNullable<ReturnType<typeof follow>>[]>((all, [power, volts], i) => [...all, follow(all.at(-1) ?? null, { power, volts }, i * MINUTE)!], [])
  const shown = levels.map((level) => level.shown)
  return { shown, end: shown.at(-1), changes: shown.filter((one, i) => i > 0 && one !== shown[i - 1]).length }
}
const many = (count: number, reading: (i: number) => readonly [Power, number]) => Array.from({ length: count }, (_, i) => reading(i))

test('volts become percent along the curve of the battery', () => {
  assert.deepEqual([0, 3.204, 3.8493, 4.11, 5].map(percentOf), [0, 0, 50, 100, 100])
  assert.equal(Math.round(percentOf(3.9716)), 75)
  const all = Array.from({ length: 100 }, (_, i) => percentOf(3.2 + i / 100))
  assert.deepEqual(all, all.toSorted((a, b) => a - b))
})

test('it goes in steps of 5, and noise between two steps changes nothing', () => {
  const { shown, changes } = play(many(600, (i) => ['battery', i % 2 ? 3.86 : 3.88]))
  assert.ok(shown.every((one) => one % 5 === 0))
  assert.ok(changes <= 1, `${changes} changes`)
})

test('one low reading while the panel draws power is not seen', () => {
  assert.equal(play(many(120, (i) => ['battery', i % 30 === 7 ? 3.6 : 3.905])).changes, 0)
})

test('it does not jump when charging starts or stops', () => {
  const { shown } = play([...many(30, () => ['battery', 3.8493]), ...many(30, () => ['charging', 3.96]), ...many(30, () => ['battery', 3.8493])])
  assert.ok(shown.every((one, i) => i === 0 || Math.abs(one - shown[i - 1]) <= 5))
  assert.deepEqual([shown[30], shown[35]], [50, 50])
  assert.ok(Math.max(...shown) <= 65)
})

test('a battery that empties goes down one step at a time, to 0', () => {
  const { shown, end } = play(many(900, (i) => ['battery', 4.11 - i * 0.00102]))
  assert.deepEqual([...new Set(shown)], Array.from({ length: 21 }, (_, i) => 100 - i * 5))
  assert.equal(end, 0)
})

test('a battery that rests at half shows what it has when it is done, and not 100', () => {
  const meter = openMeter()
  meter.limitTo(3.856)
  meter.hear({ power: 'full', volts: 3.85 }, 0)
  assert.deepEqual(meter.state().battery, { power: 'full', percent: 50 })
  meter.limitTo(4.208)
  meter.hear({ power: 'full', volts: 4.18 }, MINUTE)
  assert.deepEqual(meter.state().battery, { power: 'full', percent: 100 })
})

test('it is full only when the charger says so', () => {
  assert.deepEqual([play([['charging', 4.2]]).end, play([['charging', 4.2], ['full', 4.18]]).end], [95, 100])
})

test('a page hears what is known now and what changes, and nothing without a battery to measure', () => {
  const [meter, heard] = [openMeter(), [] as Battery[]]
  const stop = meter.listen((battery) => heard.push(battery))
  assert.deepEqual([heard, meter.state()], [[], { volts: null, battery: null }])
  for (const [power, volts] of [['none', null], ['none', null], ['battery', 3.8493], ['battery', 3.85], ['charging', 3.85]] as const) meter.hear({ power, volts })
  assert.deepEqual(heard, [{ power: 'none', percent: null }, { power: 'battery', percent: 50 }, { power: 'charging', percent: 50 }])
  meter.listen((battery) => heard.push(battery))
  assert.deepEqual(heard.at(-1), { power: 'charging', percent: 50 })
  stop()
})
