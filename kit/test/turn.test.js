import assert from 'node:assert/strict'
import { test } from 'node:test'
import { meaningOf, turnOf } from '../turn.js'

test('a long list turns by whole screens and never past its end', () => {
  assert.deepEqual([0, 1, 6, 15, 40].map((count) => turnOf(count, 7, 1)), [
    { turn: 0, first: 0, end: 7, after: 0 }, { turn: 0, first: 0, end: 7, after: 0 }, { turn: 0, first: 0, end: 7, after: 0 }, { turn: 1, first: 7, end: 14, after: 1 }, { turn: 1, first: 7, end: 14, after: 26 },
  ])
  assert.deepEqual(turnOf(15, 7, 99), { turn: 2, first: 14, end: 21, after: 0 })
})

test('up is the next part, down the one before, sideways is for what is under the finger', () => {
  assert.deepEqual([[3, -50], [-20, 50], [30, 10], [-30, -30], [10, -20], [45, -46]].map(([x, y]) => meaningOf(x, y)), [1, -1, 'line', 'line', null, null])
})
