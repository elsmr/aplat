import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openDesk } from '../src/messages/desk.ts'
import type { Draft } from '../src/messages/messages.ts'
import { isNight, nextRing, openAlarm, openSpeaker } from '../src/speaker.ts'

const at = (hour: number, minute = 0, second = 0) => new Date(2026, 11, 27, hour, minute, second)
const start = (click: number, now: Date) => {
  const [speaker, sent] = [openSpeaker(click), [] as number[][]]
  speaker.start((message) => sent.push([...message]), now)
  return { speaker, sent }
}

test('a screen clicks only after someone chose a click, and never at night', () => {
  assert.deepEqual([21, 22, 3, 6, 7].map((hour) => isNight(at(hour))), [false, true, true, true, false])
  assert.deepEqual(start(0, at(12)).sent, [])
  const { speaker, sent } = start(3, at(21, 59))
  speaker.tell(at(21, 59))
  speaker.tell(at(22))
  speaker.tell(at(23))
  speaker.tell(at(7))
  speaker.become(0, at(12))
  assert.deepEqual(sent, [[23, 3], [23, 0], [23, 3], [23, 0]])
  speaker.stop()
  speaker.become(2, at(12))
  assert.equal(sent.length, 4, 'a screen that is away')
})

test('a sound comes at most every ten seconds, and at night only for what is urgent', () => {
  const { speaker, sent } = start(0, at(12))
  speaker.ring('bell', true, at(12))
  speaker.ring('timer', false, at(12, 0, 9))
  speaker.ring('timer', false, at(12, 0, 10))
  speaker.ring('timer', false, at(23))
  speaker.ring('bell', true, at(23))
  assert.deepEqual(sent, [[24, 1], [24, 2], [24, 1]])
})

test('a timer rings at night too, right after another sound, and does not keep a bell from ringing', () => {
  const { speaker, sent } = start(0, at(23))
  speaker.ring('bell', true, at(23))
  speaker.ringTimer()
  speaker.ringTimer()
  speaker.ring('bell', true, at(23, 0, 10))
  speaker.stop()
  speaker.ringTimer()
  assert.deepEqual(sent, [[24, 1], [24, 2], [24, 2], [24, 1]])
})

test('of several timers that are over only the last one counts, and without one nothing rings', () => {
  assert.deepEqual([nextRing([], 0), nextRing([5000], 0), nextRing([5000], 5000), nextRing([5000, 9000], 9000), nextRing([5000, 26_000], 9000)], [null, 5000, 25_000, 29_000, 25_000])
  assert.deepEqual([nextRing([0], 159_999), nextRing([0], 160_000)], [160_000, null])
})

test('a timer rings every 20 seconds until it is stopped, at most 3 minutes, also when the server starts meanwhile', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  let ends: readonly number[] = [60_000]
  let rang: number[] = []
  const open = () => { const alarm = openAlarm(() => ends, () => rang.push(Date.now() / 1000)); alarm.look(); return alarm }
  const pass = (seconds: number) => { for (let i = 0; i < seconds; i++) t.mock.timers.tick(1000); const heard = rang; rang = []; return heard }
  const first = open()
  assert.deepEqual(pass(110), [60, 80, 100])
  first.stop()
  const alarm = open()
  assert.deepEqual(pass(600), [120, 140, 160, 180, 200, 220])
  ends = [720_000, 730_000]
  alarm.look()
  assert.deepEqual(pass(25), [720, 730])
  ends = [720_000]
  alarm.look()
  assert.deepEqual(pass(10), [740])
  ends = []
  alarm.look()
  assert.deepEqual(pass(600), [])
  ends = [Date.now() + 40 * 24 * 3_600_000]
  alarm.look()
  assert.deepEqual(pass(7200), [], 'one that is weeks away')
})

test('a message rings when its sender wants that and it is fresh', () => {
  const rang: Draft[] = []
  const desk = openDesk(['kitchen', 'hall'].map((id) => ({ id, extra: 0 })), () => {}, (draft) => rang.push(draft))
  const send = (message: object) => desk.send({ name: 'app', picture: async () => { throw new Error('none') }, seen: async () => {} }, { title: 'Door', ...message })
  send({})
  send({ sound: 'bell', at: new Date(Date.now() - 61_000).toISOString() })
  send({ sound: 'bell', level: 'now', screens: ['hall'] })
  assert.deepEqual(rang.map(({ sound, level, screens }) => ({ sound, level, screens })), [{ sound: 'bell', level: 'now', screens: ['hall'] }])
  assert.throws(() => send({ sound: 'horn' }), /bell, timer/)
})
