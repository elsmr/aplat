import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pagesOf, rowsOf } from '@elsmr/aplat-kit/scroll.cjs'

type Row = { from: number, to: number }
const rows = (count: number, height: number): Row[] => Array.from({ length: count }, (_, i) => ({ from: i * height, to: (i + 1) * height }))
const pages = (rows: Row[], place: number) => pagesOf(rows, place).map(({ from, to }: Row) => [from, to])

test('each turn shows the next whole rows, and the last one ends with the last row and is full', () => {
  assert.deepEqual(pages(rows(20, 100), 750), [[0, 700], [700, 1400], [1300, 2000]])
  assert.deepEqual(pages(rows(14, 100), 750), [[0, 700], [700, 1400]])
  assert.deepEqual(pages(rows(8, 100), 750), [[0, 700], [100, 800]])
  assert.deepEqual(pages(rows(7, 100), 750), [[0, 700]])
  assert.deepEqual(pages([], 750), [])
})

test('only a row that is longer than the place is cut, and nothing of it is left out', () => {
  assert.deepEqual(pages([{ from: 0, to: 100 }, { from: 100, to: 1900 }, { from: 1900, to: 2000 }], 700), [[0, 100], [100, 800], [800, 1500], [1500, 2000]])
})

test('whatever the rows are, every one is seen whole and no turn stands still', () => {
  const roll = (most: number) => Math.floor(Math.random() * most)
  for (let i = 0; i < 2000; i++) {
    const all = Array.from({ length: 1 + roll(40) }).reduce<Row[]>((before) => { const from = (before.at(-1)?.to ?? 0) + roll(30); return [...before, { from, to: from + 1 + roll(500) }] }, [])
    const shown = pagesOf(all, 500) as Row[]
    for (const { from, to } of all) assert.ok(shown.some((page) => page.from <= from && to <= page.to), JSON.stringify(all))
    for (const [n, { from, to }] of shown.entries()) assert.ok(to - from <= 500 && (n === 0 || from > shown[n - 1].from), JSON.stringify(all))
  }
})

test('what stands beside each other is one row, and a head is never the last thing on a page', () => {
  const box = (from: number, to: number, isHead = false) => ({ from, to, isHead })
  const short = (boxes: object[]) => rowsOf(boxes).map(({ from, to }: Row) => [from, to])
  assert.deepEqual(short([box(0, 100), box(0, 90), box(100, 200), box(110, 190)]), [[0, 100], [100, 200]])
  assert.deepEqual(short([box(0, 100), box(120, 160, true), box(180, 280), box(280, 380)]), [[0, 100], [120, 280], [280, 380]])
})

test('a list without any height has no pages', () => {
  assert.deepEqual([pages([{ from: 0, to: 100 }], 0), pages([{ from: 0, to: 100 }], -48)], [[], []])
})
