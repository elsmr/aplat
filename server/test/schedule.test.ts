import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dueNow, isCleanDue, onlyFor, readTurns, startingNow, timesOf, withTimes } from '../src/screens/schedule.ts'
import type { Turns } from '../src/screens/schedule.ts'

// The last Sunday of March has 23 hours there, that of October 25.
process.env.TZ = 'Europe/Berlin'

/** 28 December 2026 is a Monday. */
const at = (time: string, day = '2026-12-28') => new Date(`${day}T${time}:00`)
const past = (turned: Date, touched = new Date(0)) => ({ turnedAt: turned.getTime(), touchedAt: touched.getTime() })
const ALL = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const read = (given: unknown, dashboards = ['a', 'b', 'c']) => readTurns('screen "x"', given, dashboards)
const WEEK = read({ plans: [{ on: ['mon', 'tue', 'wed', 'thu', 'fri'], blocks: [{ at: '09:00', dashboard: 'b' }, { at: '07:00', dashboard: 'a' }] }, { on: ['sat'], blocks: [{ at: '10:00', dashboard: 'c' }] }], other: 'b' })

test('settings from before are read as they were', () => {
  assert.deepEqual(read({ every: 10 }), { every: 10, unit: 'minutes' })
  assert.deepEqual(read({ from: { a: '20:00', b: '07:00' } }), { plans: [{ on: [...ALL], blocks: [{ at: '07:00', dashboard: 'b' }, { at: '20:00', dashboard: 'a' }] }], other: null })
})

test('what cannot be is refused in words', () => {
  const block = (more: object) => ({ plans: [{ on: ['mon'], blocks: [{ at: '07:00', dashboard: 'a', ...more }] }] })
  for (const [wrong, why] of [
    [{ every: 0 }, /must/], [{ every: 1.5 }, /must/], [{ every: 400, unit: 'days' }, /365 days/], [{ every: 5, plans: [] }, /There is no "plans"/], [{ from: {} }, /at least one time/], [{ from: { a: '24:00' } }, /like "07:30"/], ['x', /must/], [{ plans: [] }, /at least one plan/],
    [block({ at: '7:00' }), /like "07:30"/], [block({ dashboard: 'z' }), /no dashboard "z"/], [{ plans: [{ on: [], blocks: [{ at: '07:00', dashboard: 'a' }] }] }, /at least one day/], [{ plans: [{ on: ['monday'], blocks: [{ at: '07:00', dashboard: 'a' }] }] }, /one of: mon/],
    [{ plans: [0, 1].map(() => ({ on: ['mon'], blocks: [{ at: '07:00', dashboard: 'a' }] })) }, /in one plan/], [{ plans: [{ on: ['mon'], blocks: ['a', 'b'].map((dashboard) => ({ at: '07:00', dashboard })) }] }, /at the same time/],
  ] as const) assert.throws(() => read(wrong), (error: Error) => /^"turns" of screen "x" must be/.test(error.message) && why.test(error.message) || assert.fail(`${JSON.stringify(wrong)}: ${error.message}`))
})

test('after some minutes or hours the next one comes by itself, but not soon after a touch, and not at night', () => {
  const due = (now: Date, touched?: string, turns: Turns = read({ every: 10 })) => dueNow(turns, ['a', 'b', 'c'], 'c', past(at('12:00'), touched ? at(touched) : undefined), now)
  assert.deepEqual([due(at('12:09')), due(at('12:10')), due(at('12:12'), '12:05'), due(at('12:15'), '12:05')], [null, 'a', null, 'a'])
  assert.deepEqual([due(at('13:59'), undefined, read({ every: 2, unit: 'hours' })), due(at('14:00'), undefined, read({ every: 2, unit: 'hours' }))], [null, 'a'])
  assert.deepEqual([at('22:59'), at('23:00'), at('00:30', '2026-12-29'), at('05:59', '2026-12-29'), at('06:00', '2026-12-29')].map((now) => due(now)), ['a', null, null, null, 'a'])
  assert.deepEqual([dueNow(read({ every: 10 }), ['a'], 'a', past(at('12:00')), at('13:00')), dueNow(null, ['a', 'b'], 'a', past(at('12:00')), at('13:00'))], [null, null])
})

test('every so many days it changes at midnight, and a restart changes nothing', () => {
  const turns = startingNow(read({ every: 2, unit: 'days' }), 'b', at('15:00'))
  assert.deepEqual(turns, { every: 2, unit: 'days', since: '2026-12-28', first: 'b' })
  const due = (now: Date, turned = new Date(0)) => dueNow(turns, ['a', 'b', 'c'], 'b', past(turned), now)
  assert.deepEqual([at('23:59', '2026-12-29'), at('00:00', '2026-12-30'), at('12:00', '2026-12-31'), at('00:00', '2027-01-01')].map((now) => due(now)), [null, 'c', 'c', 'a'], 'with a clock that knows nothing of before')
  assert.equal(due(at('12:00', '2026-12-31'), at('08:00', '2026-12-31')), null, 'who turned since then keeps it')
  const daily = startingNow(read({ every: 1, unit: 'days' }), 'a', at('12:00', '2027-03-27'))
  const inMarch = (now: Date) => dueNow(daily, ['a', 'b', 'c'], 'a', past(new Date(0)), now)
  assert.deepEqual([at('00:00', '2027-03-28'), at('23:59', '2027-03-28'), at('00:00', '2027-03-29')].map(inMarch), ['b', 'b', 'c'], 'also over a day of 23 hours')
})

test('at its time a dashboard comes once, on the days of its plan', () => {
  const due = (now: Date, turned = new Date(0), touched?: Date) => dueNow(WEEK, ['a', 'b', 'c'], 'c', past(turned, touched), now)
  assert.deepEqual([due(at('06:59'), at('00:01')), due(at('07:00'), at('00:01')), due(at('08:59')), due(at('09:00'))], [null, 'a', 'a', 'b'])
  assert.deepEqual([due(at('07:05'), at('00:01'), at('06:58')), due(at('07:08'), at('00:01'), at('06:58'))], [null, 'a'], 'later after a touch')
  assert.equal(due(at('08:00'), at('07:30')), null, 'who turned after that keeps it')
  assert.deepEqual([due(at('09:59', '2027-01-02')), due(at('10:00', '2027-01-02')), due(at('23:59', '2027-01-02'))], ['b', 'c', 'c'], 'on Saturday what was on Friday goes on until its time')
  assert.deepEqual([due(at('00:00', '2027-01-03')), due(at('06:59', '2027-01-04'))], ['b', 'b'], 'Sunday has no plan, so the other one comes at midnight')
  const quiet = read({ plans: [{ on: ['mon'], blocks: [{ at: '07:00', dashboard: 'a' }] }] })
  assert.equal(dueNow(quiet, ['a', 'b'], 'b', past(new Date(0)), at('06:00', '2027-01-04')), 'a', 'a week back')
})

test('a time that a day does not have, or has twice, comes once', () => {
  const turns = read({ from: { a: '02:30' } })
  const from = (day: string) => Array.from({ length: 25 * 60 }, (_, minute) => new Date(at('00:00', day).getTime() + minute * 60_000))
  for (const day of ['2027-03-28', '2027-10-31']) {
    const comes = from(day).reduce<readonly Date[]>((done, now) => (dueNow(turns, ['a', 'b'], 'b', past(done.at(-1) ?? at('00:00', day)), now) ? [...done, now] : done), [])
    assert.equal(comes.length, 1, day)
  }
})

test('one that is gone takes its times along, and gets them back where there is room', () => {
  assert.equal(onlyFor(read({ from: { a: '07:00' } }), ['b']), undefined)
  const left = onlyFor(WEEK, ['a', 'b']) as Extract<Turns, { plans: unknown }>
  assert.deepEqual(left.plans.map(({ on }) => on.length), [5])
  assert.deepEqual(withTimes(left, timesOf(WEEK, 'c')), WEEK)
  assert.deepEqual(withTimes(null, timesOf(WEEK, 'c')), { plans: [{ on: ['sat'], blocks: [{ at: '10:00', dashboard: 'c' }] }], other: null })
  assert.equal(withTimes(read({ every: 10 }), timesOf(WEEK, 'c')), undefined, 'somebody chose another way since')
  assert.deepEqual(withTimes(onlyFor(WEEK, ['b', 'c'])!, [{ on: [...ALL], blocks: [{ at: '09:00', dashboard: 'a' }, { at: '20:00', dashboard: 'a' }] }]), {
    plans: [{ on: ['mon', 'tue', 'wed', 'thu', 'fri'], blocks: [{ at: '09:00', dashboard: 'b' }, { at: '20:00', dashboard: 'a' }] }, { on: ['sat'], blocks: [{ at: '09:00', dashboard: 'a' }, { at: '10:00', dashboard: 'c' }, { at: '20:00', dashboard: 'a' }] }, { on: ['sun'], blocks: [{ at: '09:00', dashboard: 'a' }, { at: '20:00', dashboard: 'a' }] }], other: 'b',
  }, 'what was planned since stays')
})

test('it is cleaned once a day at its time, later when somebody touches it, and not soon after a flash', () => {
  const nights = Array.from({ length: 3 * 24 * 12 }, (_, i) => new Date(at('00:00').getTime() + i * 5 * 60_000))
  const touched = at('02:55', '2026-12-29')
  const flashes = (time: string) => nights.reduce<readonly Date[]>((done, now) => (isCleanDue(time, now, done.at(-1) ?? null, now < touched ? null : touched) ? [...done, now] : done), [])
  assert.deepEqual(flashes('03:00'), [at('03:00'), at('03:05', '2026-12-29'), at('03:00', '2026-12-30')])
  assert.deepEqual(flashes('23:30'), [at('00:00'), at('23:30'), at('23:30', '2026-12-29'), at('23:30', '2026-12-30')], 'also over midnight')
  assert.deepEqual([isCleanDue('03:00', at('03:00'), at('00:30'), null), isCleanDue('03:00', at('05:00'), null, null)], [false, false])
})

/** Days on which the clocks change: at two in the night, by half an hour, and at midnight itself, so that this day begins at one. Kolkata never does. */
const ZONES = { 'America/New_York': ['2027-03-14', '2027-11-07'], 'Australia/Lord_Howe': ['2027-04-04', '2027-10-03'], 'America/Santiago': ['2027-04-04', '2027-09-05'], 'Asia/Kolkata': ['2027-03-28'] }

test('in every time zone each of these comes once on its day, and stays until the next, also when the clocks change', (t) => {
  t.after(() => { process.env.TZ = 'Europe/Berlin' })
  for (const [zone, days] of Object.entries(ZONES)) {
    process.env.TZ = zone
    for (const day of days) {
      const noon = at('12:00', day)
      const eve = new Date(noon.getFullYear(), noon.getMonth(), noon.getDate() - 1, 12)
      const name = noon.toLocaleDateString('en', { weekday: 'short' }).toLowerCase()
      const plan = read({ plans: [{ on: ALL.filter((one) => one !== name), blocks: [{ at: '07:00', dashboard: 'a' }, { at: '23:30', dashboard: 'c' }] }], other: 'b' })
      const daily = startingNow(read({ every: 1, unit: 'days' }), 'a', eve)
      /** From noon to noon two days later, minute by minute, with the date and hour at which something came. */
      const comes = (turns: Turns, first: string) => Array.from({ length: 49 * 60 }, (_, minute) => new Date(eve.getTime() + minute * 60_000)).filter((now) => now < new Date(noon.getFullYear(), noon.getMonth(), noon.getDate() + 1, 12))
        .reduce<{ shown: string, turned: Date, all: readonly string[] }>(({ shown, turned, all }, now) => {
          const next = dueNow(turns, ['a', 'b', 'c'], shown, past(turned), now)
          return next ? { shown: next, turned: now, all: [...all, `${next} ${now.getDate() - noon.getDate()} ${now.getHours() < 2 ? 'midnight' : now.toTimeString().slice(0, 5)}`] } : { shown, turned, all }
        }, { shown: first, turned: eve, all: [] }).all
      assert.deepEqual(comes(plan, 'a'), [`c ${eve.getDate() - noon.getDate()} 23:30`, 'b 0 midnight', `a ${new Date(noon.getTime() + 24 * 3_600_000).getDate() - noon.getDate()} 07:00`], `${zone}, ${day}`)
      assert.deepEqual(comes(daily, 'a').map((one) => one.split(' ')[0]), ['b', 'c'], `${zone}, ${day}, every day`)
    }
  }
})
