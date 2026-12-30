import assert from 'node:assert/strict'
import { test } from 'node:test'
import { panels } from '@elsmr/aplat-dashboard/panel'
import { follow } from '../src/pinch.ts'
import type { Pinch } from '../src/pinch.ts'
import type { Finger } from '../src/touch.ts'

const PANEL = panels['reterminal-e1003']
const px = (mm: number) => Math.round(mm / 25.4 * PANEL.dpi)

/** Reports of all fingers that are down, `ms` apart. */
const play = (reports: readonly (readonly Finger[])[], ms = 20) => reports.reduce<{ pinch: Pinch | null, times: number, said: readonly string[] }>((state, fingers, i) => {
  const { pinch, isPinch, said } = follow(PANEL, state.pinch, fingers, 1000 + i * ms)
  return { pinch, times: state.times + Number(isPinch), said: said ? [...state.said, said] : state.said }
}, { pinch: null, times: 0, said: [] })

/** Fingers on a circle of so many mm around a place, also in mm. */
const ring = (count: number, mm: number, { x = 100, y = 80, size = 20, turn = 0 } = {}): Finger[] => Array.from({ length: count }, (_, id) => ({
  id, x: px(x + mm * Math.cos(id / count * 2 * Math.PI + turn)), y: px(y + mm * Math.sin(id / count * 2 * Math.PI + turn)), size,
}))
/** The glass makes one finger of those that come closer than this. */
const asGlass = (fingers: readonly Finger[], mm: number) => fingers.reduce<Finger[]>((all, one) => (all.some((other) => Math.hypot(one.x - other.x, one.y - other.y) < px(mm)) ? all : [...all, one]), [])
const closing = (count: number, from: number, to: number, more = {}) => Array.from({ length: 11 }, (_, i) => ring(count, from + (to - from) * i / 10, more))
const isPinch = (reports: readonly (readonly Finger[])[], ms?: number) => play([...reports, []], ms).times

test('three, four or five fingers that come together are a pinch, once', () => {
  for (const count of [3, 4, 5]) assert.equal(isPinch(closing(count, 45, 15)), 1, `${count}`)
  assert.equal(isPinch(closing(4, 45, 29)), 1)
  assert.equal(isPinch(closing(4, 45, 31)), 0, 'less than a third')
})

test('it still is one when the glass makes one finger of those that come close', () => {
  for (const mm of [12, 18, 24]) assert.equal(isPinch(closing(5, 48, 14).map((fingers) => asGlass(fingers, mm))), 1, `${mm} mm`)
})

test('fingers land one after the other', () => {
  const [open, ...rest] = closing(4, 45, 15)
  assert.equal(isPinch([open.slice(0, 1), open.slice(0, 2), open.slice(0, 3), open, ...rest]), 1)
})

test('a palm is none: it lies still, or it is large', () => {
  assert.equal(isPinch(Array.from({ length: 30 }, (_, i) => ring(5, 45 + i % 2))), 0)
  assert.equal(isPinch(closing(5, 45, 10, { size: 99 })), 0)
  assert.equal(isPinch(closing(4, 45, 15), 250), 0, 'very slowly')
})

test('a tap, a swipe and a hand that wipes are none', () => {
  const hand = ring(5, 30)
  assert.equal(isPinch([hand, hand, hand.slice(1), hand.slice(2), hand.slice(3), hand.slice(4)]), 0, 'fingers that lift near each other')
  assert.equal(isPinch(Array.from({ length: 12 }, (_, i) => ring(3, 30, { y: 120 - i * 8 }))), 0)
  assert.equal(isPinch(Array.from({ length: 12 }, (_, i) => ring(4, 40 - i * 2, { x: 40 + i * 12 }))), 0, 'wiping')
  assert.equal(isPinch(closing(4, 15, 45)), 0, 'opening')
  const two = (x: number) => [0, 1].map((id) => ({ id, x: px(x), y: px(60 + id * 25), size: 20 }))
  assert.equal(isPinch([two(40), two(60), two(80), []].concat([two(80), two(60), two(40)])), 0, 'two swipes')
  const apart = (away: number) => [0, 1, 2, 3].map((id) => ({ id, x: px(40 + (id % 2) * 20 + Math.floor(id / 2) * away), y: px(60), size: 20 }))
  assert.equal(isPinch([apart(120), apart(120).slice(0, 2), apart(120).slice(0, 1)]), 0, 'two hands, and one goes')
})

test('each hand of three or more says once what was seen, others say nothing', () => {
  assert.deepEqual(play([ring(2, 30), ring(2, 10), []]).said, [])
  const [said] = play([...closing(4, 45, 15).map((fingers) => asGlass(fingers, 25)), []]).said
  assert.match(said, /^Pinch: yes\. Fingers 4-\d.*, 45 to \d+ mm from their middle, that moved \d+ mm, sizes 20 to 20, 220 ms$/)
  assert.match(play([ring(5, 45), ring(3, 45), []]).said[0], /^Pinch: no\. Fingers 5-3, 45 to .*one lifted$/)
})
