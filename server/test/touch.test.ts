import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Touch } from '../src/protocol.ts'
import { follow, letGo, noHand, release } from '../src/touch.ts'
import type { Act, Hand } from '../src/touch.ts'

type Step = 'wait' | 'gone' | [phase: Touch['phase'], fingers: number, x: number, y: number]
const name = (act: Act) => (act.kind === 'mouse' ? `${act.phase} ${act.x}` : act.kind === 'press' ? act.which : act.kind === 'fingers' ? `fingers ${act.phase}` : act.kind)
const next = (hand: Hand, step: Step) => {
  if (step === 'wait') return release(hand)
  if (step === 'gone') return letGo(hand)
  const [phase, fingers, x, y] = step
  return follow(hand, { phase, fingers, x, y })
}
const acts = (...steps: Step[]) => steps.reduce<{ hand: Hand, all: string[] }>(({ hand, all }, step) => {
  const { hand: after, acts } = next(hand, step)
  return { hand: after, all: [...all, ...acts.map(name)] }
}, { hand: noHand, all: [] }).all

test('one finger is the mouse', () => {
  assert.deepEqual(acts(['down', 1, 10, 5], 'wait', ['move', 1, 500, 5], ['up', 0, 500, 5]), ['down 10', 'move 500', 'up 500'])
})

test('the first finger is held back until it is clear that it is alone', () => {
  assert.deepEqual(acts(['down', 1, 10, 5], ['move', 1, 20, 5]), [])
  assert.deepEqual(acts(['down', 1, 10, 5], ['move', 1, 20, 5], 'wait'), ['down 10', 'move 20'])
  assert.deepEqual(acts(['down', 1, 10, 5], ['up', 0, 10, 5], 'wait'), ['down 10', 'up 10'])
})

test('the page never hears of a finger when the second comes at once', () => {
  assert.deepEqual(acts(['down', 1, 900, 5], ['move', 2, 890, 5], 'wait', ['move', 2, 700, 9], ['move', 2, 300, 9], ['move', 1, 300, 9], ['up', 0, 300, 9]), ['fingers start', 'right', 'fingers end'])
  assert.deepEqual(acts(['down', 2, 100, 5], ['move', 2, 300, 9], ['up', 1, 300, 9], ['down', 1, 5, 5], 'wait'), ['fingers start', 'left', 'fingers end', 'down 5'])
})

test('a second finger that comes later cancels the first', () => {
  assert.deepEqual(acts(['down', 1, 900, 5], 'wait', ['move', 2, 890, 5], ['move', 2, 700, 9], ['up', 0, 700, 9]), ['down 900', 'cancel', 'fingers start', 'right', 'fingers end'])
})

test('two fingers that go up or down, or hardly move, turn nothing', () => {
  assert.deepEqual(acts(['down', 2, 100, 5], ['move', 2, 250, 400], ['up', 1, 300, 400]), ['fingers start', 'fingers end'])
  assert.deepEqual(acts(['down', 2, 100, 5], ['move', 2, 150, 5], ['move', 1, 900, 5], ['up', 1, 900, 5]), ['fingers start', 'fingers end'])
})

test('a move or up without a down is ignored', () => {
  assert.deepEqual(acts(['move', 1, 10, 5], ['move', 2, 500, 5], 'wait', ['up', 1, 500, 5]), [])
})

test('a dropout ends what was going on', () => {
  assert.deepEqual(acts(['down', 1, 10, 5], 'gone', 'wait'), [])
  assert.deepEqual(acts(['down', 1, 10, 5], 'wait', 'gone'), ['down 10', 'cancel'])
  assert.deepEqual(acts(['down', 2, 10, 5], 'gone'), ['fingers start', 'fingers end'])
})
