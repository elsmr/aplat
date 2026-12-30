import assert from 'node:assert/strict'
import { test } from 'node:test'

globalThis.aplat = { screen: { name: 'Hall', width: 800, height: 480, dpi: 124, shades: 2, touch: false } }
const { button, clock, countdown, days, html, list, month, notice, number, screen, until } = await import('../blocks.js')
const { textOf } = await import('../page.js')
const { GREYS, dither, greysOf, inGreys } = await import('../picture.js')

const right = { answer: [], problem: null, age: null, source: 'norish' }
const waiting = { ...right, answer: null }
const broken = { ...waiting, problem: 'Norish does not answer.' }
const late = { ...right, problem: 'Norish does not answer.', age: 'from 10:40' }

test('texts from elsewhere are never read as html', () => {
  assert.equal(textOf(html`<p title="${'"'}">${'<img src=x>'}</p>`), '<p title="&quot;">&lt;img src=x&gt;</p>')
  assert.match(textOf(list({ items: [{ text: '<b>rice' }] })), /&lt;b&gt;rice/)
})

test('a screen without touch gets no buttons, and rows that only say something', () => {
  assert.equal(textOf(button({ text: 'Play', does: 'play' })), '')
  assert.doesNotMatch(textOf(list({ items: [{ text: 'Rice', isDone: false, does: 'tick', value: 1 }] })), /<button/)
})

test('a block says nothing while it waits, why it is broken, since when it is old, and that it is empty', () => {
  assert.equal(textOf(list({ from: waiting })), '<div class="list"></div>')
  assert.match(textOf(list({ from: [right, broken] })), /Norish does not answer\./)
  assert.match(textOf(list({ from: late, items: [{ text: 'Rice' }] })), /Rice.*from 10:40/s)
  assert.match(textOf(list({ from: right, empty: 'Nothing to buy' })), /Nothing to buy/)
  assert.doesNotMatch(textOf(number({ value: null, unit: 'kW' })), /kW/)
})

test('a notice is silent when nothing is wrong, but not when it cannot know', () => {
  assert.equal(textOf(notice({ from: right })), '')
  assert.match(textOf(notice({ from: broken })), /quiet.*does not answer/s)
})

test('the table has as many days as fit, and the right things on them', () => {
  assert.equal(screen.shape, 'low')
  const table = textOf(days({ from: right, first: new Date(2026, 11, 25), rows: [{ name: 'Noor', items: [{ day: '2026-12-26', text: 'Piano' }, { day: '2027-01-26', text: 'Far away' }] }] }))
  assert.equal(table.match(/class="day /g).length, 5)
  assert.match(table, /Piano/)
  assert.doesNotMatch(table, /Far away/)
})

test('a photo becomes black and white, and stays as light as it was in the middle', () => {
  const data = Uint8ClampedArray.from({ length: 64 * 64 * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor(i / 4) % 64 * 4))
  const dots = dither(greysOf({ data }), 64, 2)
  assert.deepEqual([...new Set(dots)].toSorted(), [0, 1])
  const part = (from, to) => dots.filter((_, i) => i % 64 >= from && i % 64 < to).reduce((sum, one) => sum + one, 0) / (64 * (to - from))
  assert.ok(part(0, 8) < 0.1 && part(56, 64) > 0.85 && part(28, 36) > 0.25 && part(28, 36) < 0.6)
})

test('in four greys a photo is as light as in dots, with a third of their roughness, and no dot turns into its opposite', () => {
  const greys = Float32Array.from({ length: 64 * 64 }, (_, i) => i % 64 / 63)
  const dots = dither(greys, 64, 2)
  const four = inGreys(greys, 64, dots)
  const [mean, rough] = [(all) => all.reduce((sum, one) => sum + one, 0) / all.length, (all) => all.reduce((sum, one, i) => sum + (one - greys[i] ** 1.35) ** 2, 0)]
  assert.deepEqual([...new Set(four)].toSorted(), [0, 0.25, 0.75, 1])
  assert.ok(four.every((one, i) => one !== 1 - dots[i]))
  assert.ok(Math.abs(mean(four) - mean(dots)) < 0.02 && rough(four) < rough(dots) / 3, `${rough(four) / rough(dots)}`)
  for (const { dot, colour: [red, green, blue] } of GREYS) assert.equal(Number(red * 0.2126 + green * 0.7152 + blue * 0.0722 > 127.5), dot)
})

test('a clock and a countdown say how they go on without the server, and what is over goes away', () => {
  const now = new Date(2026, 11, 26, 8, 5)
  const end = new Date(2026, 11, 26, 8, 17)
  assert.match(textOf(clock({ now })), /<span data-live="clock">08:05<\/span>/)
  const left = textOf(countdown({ end, now, before: 'Leave in' }))
  assert.match(left, new RegExp(`data-until="${end.toISOString()}".*<span data-live="countdown" data-end="${end.toISOString()}">12</span>`, 's'))
  assert.match(textOf(countdown({ end, now: new Date(2026, 11, 26, 9) })), />0<\/span>/)
  assert.equal(textOf(until('2026-12-27', 'today')), `<span data-until="${new Date(2026, 11, 27).toISOString()}">today</span>`)
})

test('a month has each day once, in its week, and today goes away at midnight', () => {
  const daysIn = (text) => [...text.matchAll(/<(?:span|b class="today"[^>]*)>(\d*)</g)].map(([, day]) => day)
  const august = textOf(month({ now: new Date(2026, 7, 15) }))
  assert.deepEqual(daysIn(august).slice(0, 7), ['', '', '', '', '', '1', '2'])
  assert.deepEqual(daysIn(august).filter(Boolean).map(Number), Array.from({ length: 31 }, (_, i) => i + 1))
  assert.match(august, /--rows:7;--columns:7/)
  assert.match(august, new RegExp(`class="today" data-until="${new Date(2026, 7, 16).toISOString()}">15<`))
  assert.deepEqual(daysIn(textOf(month({ now: new Date(2026, 7, 15), startsOn: 'Sunday' }))).slice(0, 7), ['', '', '', '', '', '', '1'])
  assert.deepEqual([...textOf(month({ now: new Date(2027, 0, 1), hasWeeks: true })).matchAll(/<i>(\d+)</g)].map(([, week]) => week), ['53', '1', '2', '3', '4'])
})
