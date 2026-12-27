import assert from 'node:assert/strict'
import { test } from 'node:test'
import { barsOf, openStatus } from '../src/status.ts'

test('the bars of the Wi-Fi do not go up and down with every small change', () => {
  assert.deepEqual([-90, -76, -65, -50].map((dbm) => barsOf(null, dbm)), [1, 2, 3, 4])
  assert.deepEqual([barsOf(2, -82), barsOf(2, -84), barsOf(1, -78), barsOf(1, -76), barsOf(4, -90)], [2, 1, 1, 2, 1])
})

test('a page hears of its screen and apps at once, and later only what is different', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const seen = { since: new Date(1000), wifi: -76 as number | null, network: null as string | null }
  let state: 'works' | 'away' = 'works'
  const status = openStatus(() => seen, () => [{ name: 'house', title: 'Home Assistant', things: ['kitchen.counter'] }], () => ({ state, awaySince: state === 'away' ? new Date(2000) : null, problem: null }), () => {})
  const heard: unknown[] = []
  const stop = status.listen((one) => heard.push(one))
  const app = { name: 'Home Assistant', isAway: false, awaySince: null, things: ['kitchen.counter'] }
  assert.deepEqual(heard, [{ since: '1970-01-01T00:00:01.000Z', wifi: { bars: 2, name: null }, apps: [app] }])
  seen.wifi = -78
  t.mock.timers.tick(5000)
  assert.equal(heard.length, 1)
  state = 'away'
  t.mock.timers.tick(5000)
  assert.deepEqual(Object(heard[1]).apps, [{ ...app, isAway: true, awaySince: '1970-01-01T00:00:02.000Z' }])
  seen.network = 'Attic'
  t.mock.timers.tick(5000)
  assert.deepEqual(Object(heard[2]).wifi, { bars: 2, name: 'Attic' })
  stop()
  state = 'works'
  t.mock.timers.tick(5000)
  assert.equal(heard.length, 3)
})
