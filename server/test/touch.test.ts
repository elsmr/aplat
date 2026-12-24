import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Touch } from '../src/protocol.ts'
import { follow, noHand } from '../src/touch.ts'
import type { Act, Hand } from '../src/touch.ts'

type Step = [phase: Touch['phase'], fingers: number, x: number, y: number]
const acts = (...steps: Step[]) => steps.reduce<{ hand: Hand, all: string[] }>(({ hand, all }, [phase, fingers, x, y]) => {
  const next = follow(hand, { phase, fingers, x, y })
  return { hand: next.hand, all: [...all, ...next.acts.map(name)] }
}, { hand: noHand, all: [] }).all
const name = (act: Act) => (act.kind === 'mouse' ? `${act.phase} ${act.x}` : act.kind === 'press' ? act.which : act.kind)

test('one finger is the mouse', () => {
  assert.deepEqual(acts(['down', 1, 10, 5], ['move', 1, 500, 5], ['up', 0, 500, 5]), ['down 10', 'move 500', 'up 500'])
})

test('two fingers sideways cancel the touch and turn the page once', () => {
  assert.deepEqual(acts(['down', 1, 900, 5], ['move', 2, 890, 5], ['move', 2, 700, 9], ['move', 2, 300, 9], ['move', 1, 300, 9], ['up', 0, 300, 9]), ['down 900', 'cancel', 'right'])
  assert.deepEqual(acts(['down', 2, 100, 5], ['move', 2, 300, 9], ['up', 1, 300, 9], ['down', 1, 5, 5]), ['left', 'down 5'])
})

test('two fingers that go up or down, or hardly move, do nothing', () => {
  assert.deepEqual(acts(['down', 2, 100, 5], ['move', 2, 250, 400], ['up', 1, 300, 400]), [])
  assert.deepEqual(acts(['down', 2, 100, 5], ['move', 2, 150, 5], ['move', 1, 900, 5], ['up', 1, 900, 5]), [])
})

test('a move or up without a down is ignored', () => {
  assert.deepEqual(acts(['move', 1, 10, 5], ['move', 2, 500, 5], ['up', 1, 500, 5]), [])
})
