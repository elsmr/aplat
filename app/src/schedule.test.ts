import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readTurns } from '../../server/src/screens/schedule.ts'
import { addPlan, beginAt, blocksOf, cut, daysLeft, firstPlans, minutesOf, split, timeOf, toggleDay, withBlocks } from './schedule.ts'
import type { Block, Plans } from './schedule.ts'

const day = (...all: [time: string, dashboard: string][]): Block[] => all.map(([time, dashboard]) => ({ at: minutesOf(time), dashboard }))
const told = (blocks: readonly Block[]) => blocks.map(({ at, dashboard }) => `${timeOf(at)} ${dashboard}`)
const ONE = day(['00:00', 'month'], ['07:00', 'home'], ['21:30', 'photo'])

test('a day begins with what goes on over midnight', () => {
  assert.deepEqual(told(blocksOf({ blocks: [{ at: '21:30', dashboard: 'photo' }, { at: '07:00', dashboard: 'home' }] })), ['00:00 photo', '07:00 home', '21:30 photo'])
  assert.deepEqual(told(blocksOf({ blocks: [{ at: '00:00', dashboard: 'home' }] })), ['00:00 home'])
})

test('a block can begin at another time as far as there is room', () => {
  assert.deepEqual(told(beginAt(ONE, 1, minutesOf('08:15'))), ['00:00 month', '08:15 home', '21:30 photo'])
  assert.deepEqual([beginAt(ONE, 1, 0), beginAt(ONE, 1, 1440), beginAt(ONE, 2, 2000), beginAt(ONE, 0, 300)].map((all) => told(all)), [
    ['00:00 month', '00:15 home', '21:30 photo'], ['00:00 month', '21:15 home', '21:30 photo'], ['00:00 month', '07:00 home', '23:45 photo'], told(ONE),
  ])
})

test('a block can be split and taken out, and the day stays whole', () => {
  assert.deepEqual(told(split(ONE, 0, 'photo')), ['00:00 month', '03:30 photo', '07:00 home', '21:30 photo'])
  assert.equal(split(day(['00:00', 'a'], ['00:15', 'b']), 0, 'c').length, 2)
  assert.deepEqual([cut(ONE, 0), cut(ONE, 1), cut(ONE, 2)].map(told), [['00:00 home', '21:30 photo'], ['00:00 month', '21:30 photo'], ['00:00 month', '07:00 home']])
})

test('each day of the week is in one plan', () => {
  const all = firstPlans(['home', 'month'])
  assert.deepEqual(told(blocksOf(all.plans[0])), ['00:00 home', '07:00 home', '15:00 month'])
  const week = (['sat', 'sun'] as const).reduce<Plans>((plans, one) => toggleDay(plans, 0, one), all)
  assert.deepEqual(daysLeft(week), ['sat', 'sun'])
  const two = withBlocks(addPlan(week), 1, day(['00:00', 'month']))
  assert.deepEqual(two.plans.map(({ on }) => on.join(' ')), ['mon tue wed thu fri', 'sat sun'])
  assert.deepEqual(toggleDay(two, 1, 'mon').plans.map(({ on }) => on.join(' ')), ['tue wed thu fri', 'mon sat sun'])
  assert.equal(toggleDay(toggleDay(two, 0, 'sat'), 0, 'sun').plans.length, 1, 'a plan without days is gone')
  const last = toggleDay(two, 1, 'sat')
  assert.deepEqual(toggleDay(last, 1, 'sun'), last, 'a plan keeps its last day')
  for (const one of [all, week, two, last]) assert.ok(readTurns('it', one, ['home', 'month']), 'the server takes it')
})
