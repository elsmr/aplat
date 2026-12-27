import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blank } from '../src/areas.ts'
import type { Picture } from '../src/areas.ts'
import { panels } from '../src/panels/panel.ts'
import { withDots } from '../src/screens/dots.ts'
import { ONE_PAGE, dueNow, keptOf, openRound, turnFrom } from '../src/screens/round.ts'
import type { Pages } from '../src/screens/round.ts'

const PANEL = panels['reterminal-e1003']
const at = (time: string, day = 27) => new Date(`2026-12-${day}T${time}:00`)
const past = (turned: Date, touched = new Date(0)) => ({ turnedAt: turned.getTime(), touchedAt: touched.getTime() })

test('a turn goes through the pages of a dashboard, then to the next dashboard', () => {
  assert.deepEqual([turnFrom({ count: 2, at: 0 }, 3, 1), turnFrom({ count: 2, at: 1 }, 3, 1), turnFrom({ count: 2, at: 1 }, 3, -1), turnFrom({ count: 2, at: 0 }, 3, -1)], [1, 'next', 0, 'next'])
  assert.deepEqual([turnFrom({ count: 2, at: 1 }, 1, 1), turnFrom({ count: 2, at: 0 }, 1, -1)], [0, 1], 'alone on a screen it goes round')
  assert.deepEqual([turnFrom(ONE_PAGE, 1, 1), turnFrom({ count: 2, at: null }, 3, 1)], [null, null], 'the page has to know')
})

test('after some minutes the next one comes by itself, but not soon after a touch', () => {
  const due = (now: string, touched?: string) => dueNow({ every: 10 }, ['a', 'b', 'c'], 'c', past(at('12:00'), touched ? at(touched) : undefined), at(now))
  assert.deepEqual([due('12:09'), due('12:10'), due('12:12', '12:05'), due('12:15', '12:05')], [null, 'a', null, 'a'])
  assert.equal(dueNow({ every: 10 }, ['a'], 'a', past(at('12:00')), at('13:00')), null)
  assert.equal(dueNow(null, ['a', 'b'], 'a', past(at('12:00')), at('13:00')), null)
})

test('at night nothing turns after some minutes, only at a time of day', () => {
  const due = (now: Date) => dueNow({ every: 10 }, ['a', 'b'], 'a', past(at('12:00')), now)
  assert.deepEqual([at('22:59'), at('23:00'), at('00:30', 28), at('05:59', 28), at('06:00', 28)].map(due), ['b', null, null, null, 'b'])
  assert.equal(dueNow({ from: { b: '23:30' } }, ['a', 'b'], 'a', past(at('12:00')), at('23:30')), 'b')
})

test('at a time of day its dashboard comes once, every day', () => {
  const due = (now: Date, turned: Date, touched?: Date) => dueNow({ from: { week: '20:00', home: '07:00' } }, ['home', 'week'], 'home', past(turned, touched), now)
  assert.deepEqual([due(at('19:59'), at('07:00')), due(at('20:00'), at('07:00'))], [null, 'week'])
  assert.deepEqual([due(at('20:05'), at('07:00'), at('19:58')), due(at('20:08'), at('07:00'), at('19:58'))], [null, 'week'], 'later after a touch')
  assert.equal(due(at('21:00'), at('20:30')), null, 'who turned after that keeps it')
  assert.equal(due(at('20:00', 28), at('07:00', 28)), 'week')
  assert.equal(due(at('03:00', 28), new Date(0)), 'week', 'after a start it is still from yesterday evening on')
})

test('a screen keeps the first page of each dashboard, and more while there is room', () => {
  assert.deepEqual(keptOf([['a1', 'a2', 'a3']], 3), ['a1', 'a2', 'a3'])
  assert.deepEqual(keptOf([['a1', 'a2', 'a3'], ['b1']], 3), ['a1', 'a2', 'b1'])
  assert.deepEqual(keptOf([['c1'], ['a1', 'a2'], ['b1'], ['d1']], 3), ['c1', 'a1', 'b1'])
})

const talk = (all: readonly string[]) => {
  const [said, open] = [[] as string[], new Map<string, { draw: (name: string) => void, pages: Pages, isAgain: boolean }>()]
  const round = openRound({ all, shown: all[0] }, (id, show, isAgain) => {
    const page = { draw: (name: string) => show(Buffer.from(name)), pages: ONE_PAGE, isAgain }
    open.set(id, page)
    said.push(`open ${id}`)
    return { close: () => { open.delete(id); said.push(`close ${id}`) }, pages: () => page.pages, startAt: (to: number) => { said.push(`${id} at ${to}`) } }
  }, (picture: Picture) => said.push(`show ${picture}`))
  return { round, open, news: () => said.splice(0) }
}

test('only what is shown and what is next to it is open', () => {
  const { round, open, news } = talk(['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(news(), ['open a', 'open b', 'open e'])
  assert.deepEqual([...open.values()].map(({ isAgain }) => isAgain), [false, true, true])
  open.get('b')!.draw('b1')
  assert.deepEqual(news(), [], 'nobody sees a page next to it')
  round.go('b')
  assert.deepEqual(news(), ['close e', 'open c', 'show b1'])
  round.go('c')
  assert.deepEqual(news(), ['close a', 'open d'], 'the old picture stays until this one has drawn')
  open.get('c')!.draw('c1')
  assert.deepEqual(news(), ['show c1'])
  round.go('c', 1, ['c', 'a'])
  assert.deepEqual(news(), ['close d', 'close b', 'open a'])
  round.reload('c')
  round.reload('b')
  assert.deepEqual(news(), ['close c', 'open c'])
})

test('who comes from behind sees the last page, and the dots count the pages of closed ones too', () => {
  const { round, open, news } = talk(['a', 'b', 'c', 'd', 'e'])
  open.get('e')!.pages = { count: 3, at: 0 }
  open.get('e')!.draw('e1')
  news()
  round.go('e', -1)
  assert.deepEqual(news(), ['close b', 'open d', 'e at 2'])
  open.get('e')!.pages = { count: 3, at: 2 }
  open.get('e')!.draw('e3')
  assert.deepEqual([news(), round.place()], [['show e3'], { count: 7, at: 6 }])
  for (const id of ['a', 'b']) round.go(id)
  assert.deepEqual([open.has('e'), round.place()], [false, { count: 7, at: 1 }])
  open.get('b')!.pages = { count: 2, at: null }
  assert.equal(round.place().at, null)
})

test('the dots change when a page next to it says how many pages it has', () => {
  const { round, open, news } = talk(['a', 'b'])
  open.get('a')!.draw('a1')
  news()
  open.get('b')!.pages = { count: 3, at: 0 }
  open.get('b')!.draw('b1')
  open.get('b')!.draw('b1')
  assert.deepEqual([news(), round.place()], [['show a1'], { count: 4, at: 0 }])
})

test('who comes from behind before a page has drawn sees its last page too', () => {
  const { round, open, news } = talk(['a', 'b'])
  round.go('b', -1)
  open.get('b')!.pages = { count: 3, at: 0 }
  open.get('b')!.draw('b1')
  open.get('b')!.pages = { count: 3, at: 2 }
  open.get('b')!.draw('b3')
  assert.deepEqual(news().slice(2), ['b at 2', 'show b3'])
})

test('a row of dots has one that is filled, and is not there for one page', () => {
  const page = blank(PANEL)
  const isInk = (picture: Picture, x: number, y = 1359) => !(picture[(y * 1872 + x) >> 3] & 0x80 >> (x & 7))
  const [dots, onBlack] = [page, Buffer.alloc(page.length)].map((one) => withDots(PANEL, one, { count: 3, at: 1 }))
  for (const one of [dots, onBlack]) assert.deepEqual([900, 936, 972].map((x) => [isInk(one, x - 6), isInk(one, x)]), [[true, false], [true, true], [true, false]])
  assert.deepEqual([isInk(onBlack, 918), isInk(onBlack, 870), isInk(onBlack, 900, 1330)], [false, true, true])
  assert.ok(dots.subarray(0, 1872 / 8 * 1335).equals(page.subarray(0, 1872 / 8 * 1335)))
  for (const place of [{ count: 1, at: 0 }, { count: 3, at: null }]) assert.equal(withDots(PANEL, page, place), page)
})
