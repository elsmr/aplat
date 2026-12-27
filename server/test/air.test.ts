import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openSniffer, roomOf } from '../src/air.ts'
import type { Told } from '../src/air.ts'

test('one number corrects both: the same water is more percent in colder air', () => {
  assert.deepEqual(roomOf({ celsius: 21.44, humidity: 45.4 }, 0), { celsius: 21.4, humidity: 45 })
  assert.deepEqual(roomOf({ celsius: 23, humidity: 45 }, 1.5), { celsius: 21.5, humidity: 49 })
  assert.equal(roomOf({ celsius: 25, humidity: 98 }, 5).humidity, 100)
})

test('a page hears what is known now and only what changes, also when someone corrects it', () => {
  const [sniffer, heard] = [openSniffer(), [] as Told[]]
  const stop = sniffer.listen((air) => heard.push(air))
  assert.deepEqual([sniffer.state(), heard], [null, []])
  for (const celsius of [21.41, 21.44, 21.52]) sniffer.hear({ celsius, humidity: 45 })
  assert.deepEqual(heard.map(({ celsius }) => celsius), [21.4, 21.5])
  assert.ok(heard.every(({ isRoom }) => !isRoom), 'nobody compared it')
  sniffer.correct(1)
  assert.deepEqual(heard.at(-1), { celsius: 20.5, humidity: 48, isRoom: true })
  stop()
  sniffer.hear({ celsius: 10, humidity: 45 })
  assert.equal(heard.length, 3)
})
