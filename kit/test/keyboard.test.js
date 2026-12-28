import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LAYOUTS, MORE, SIGNS, wordsFor } from '../keyboard.cjs'

test('every sign of a password can be typed on every layout', () => {
  const all = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i))
  for (const rows of Object.values(LAYOUTS)) {
    const keys = [...rows, ...SIGNS].join('')
    const offered = [...keys].flatMap((sign) => [...MORE[sign] ?? ''])
    const there = new Set([...keys, ...keys.toUpperCase(), ...offered])
    assert.deepEqual(all.filter((sign) => !there.has(sign)), [])
  }
})

test('words that begin with what was typed come first, accents and capitals do not matter', () => {
  const words = ['Ice cream', 'Crème brûlée', 'Cream', 'Pasta', 'Creamy soup']
  assert.deepEqual(wordsFor(words, 'CRE'), ['Crème brûlée', 'Cream', 'Creamy soup'])
  assert.deepEqual(wordsFor(words, 'cream'), ['Cream', 'Creamy soup', 'Ice cream'])
  assert.deepEqual(wordsFor(words, ''), ['Ice cream', 'Crème brûlée', 'Cream'])
  assert.deepEqual(wordsFor(words, 'Pasta'), [])
})
