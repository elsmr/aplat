import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Turn } from '../src/screens/picture.ts'
import { actOnPage, areaOnGlass, coloursOnGlass } from '../src/screens/turned.ts'

const page = { width: 3, height: 2 }
const glassOf = (turn: Turn) => (turn % 180 ? { width: 2, height: 3 } : page)
const pixels = Buffer.from(Uint32Array.from([1, 2, 3, 4, 5, 6]).buffer)

test('a turned page is on the glass where its parts and its touches say', () => {
  assert.deepEqual([...new Uint32Array(coloursOnGlass(page, 90, pixels).buffer)], [4, 1, 5, 2, 6, 3])
  for (const turn of [0, 90, 180, 270] as const) {
    const glass = coloursOnGlass(page, turn, pixels)
    for (let i = 0; i < 6; i++) {
      const [x, y] = [i % 3, Math.floor(i / 3)]
      const at = areaOnGlass(page, turn, { x, y, width: 1, height: 1 })
      assert.equal(glass.readUInt32LE((at.y * glassOf(turn).width + at.x) * 4), i + 1)
      assert.deepEqual(actOnPage(page, turn, { kind: 'mouse', phase: 'down', x: at.x, y: at.y }), { kind: 'mouse', phase: 'down', x, y })
    }
  }
})

test('a swipe on the glass is one on the page', () => {
  const swipe = { kind: 'gesture', direction: 'right', edge: 'left', fingers: 2 } as const
  assert.deepEqual([0, 90, 180, 270].map((turn) => actOnPage(page, turn as Turn, swipe)).map((act) => act.kind === 'gesture' && [act.direction, act.edge]), [['right', 'left'], ['up', 'bottom'], ['left', 'right'], ['down', 'top']])
})
