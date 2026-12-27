import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openDesk } from '../src/messages/desk.ts'
import type { Draft } from '../src/messages/messages.ts'
import { isNight, openSpeaker } from '../src/speaker.ts'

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
