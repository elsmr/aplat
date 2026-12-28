import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LAYOUTS, SIGNS, replacedBy, spoken, wordIn, wordsFor } from '../keyboard.cjs'

test('every sign of a password has a key on every layout, without holding', () => {
  const all = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i))
  for (const rows of Object.values(LAYOUTS)) {
    const keys = [...rows, ...SIGNS.flat()].join('')
    const there = new Set(keys + keys.toUpperCase())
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

test('words are looked up by the word before the cursor in a text, and by all of a search', () => {
  const [value, selectionStart] = ['milk and bre', 12]
  assert.equal(wordIn({ type: 'text', value, selectionStart }), 'bre')
  assert.equal(wordIn({ type: 'text', value, selectionStart: 3 }), 'mil')
  assert.equal(wordIn({ type: 'text', value: 'milk ', selectionStart: 5 }), '')
  assert.equal(wordIn({ type: 'search', value, selectionStart }), value)
})

test('a chosen word replaces as many words of a text as it begins with, or else the last one', () => {
  const after = (value, word, type = 'text') => value.slice(0, value.length - replacedBy(word, { type, value, selectionStart: value.length }).length) + word
  assert.equal(after('ice cr', 'Ice cream'), 'Ice cream')
  assert.equal(after('two ice cr', 'Ice cream'), 'two Ice cream')
  assert.equal(after('two ice ', 'Ice cream'), 'two Ice cream')
  assert.equal(after('and creme br', 'Crème brûlée'), 'and Crème brûlée')
  assert.equal(after('two cream', 'Ice cream'), 'two Ice cream')
  assert.equal(after('milk ', 'Milk'), 'milk Milk')
  assert.equal(after('two ice cr', 'Ice cream', 'search'), 'Ice cream')
})

test('spoken words go in as if they were typed there', () => {
  assert.equal(spoken('Schorseneren.', '', []), 'Schorseneren')
  assert.equal(spoken('Creme fraiche.', '', ['Crème fraîche']), 'Crème fraîche')
  assert.equal(spoken('Bel Jan. Morgen.', '', []), 'Bel Jan. Morgen.')
  assert.equal(spoken('Is dat zo?', 'Hallo.', []), ' Is dat zo?')
  assert.equal(spoken('En boter.', 'melk', []), ' en boter')
  assert.equal(spoken('En boter.', 'melk ', []), 'en boter')
  assert.equal(spoken('GFT.', 'melk ', []), 'GFT')
  assert.equal(spoken('Gehakt.', 'twee ', ['Gehakt']), 'Gehakt')
})
