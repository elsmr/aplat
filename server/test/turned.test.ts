import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { panels } from '../src/panels/panel.ts'
import type { Turn } from '../src/screens/picture.ts'
import { actOnPage, pictureOnGlass } from '../src/screens/turned.ts'

const TURNS: readonly Turn[] = [0, 90, 180, 270]
const bitAt = (picture: Buffer, width: number, x: number, y: number) => picture[(y * width + x) >> 3] >> (7 - (x & 7)) & 1

test('each pixel of a turned page is on the glass where a finger finds it', () => {
  const page = { width: 24, height: 16 }
  const picture = randomBytes(48)
  for (const turn of TURNS) {
    const glass = turn % 180 ? { width: 16, height: 28 } : page
    const turned = pictureOnGlass(page, turn, glass, picture)
    assert.equal(turned.length, glass.width * glass.height / 8)
    for (let y = 0; y < Math.min(24, glass.height); y++) for (let x = 0; x < glass.width; x++) {
      const act = actOnPage(page, turn, { kind: 'mouse', phase: 'down', x, y })
      assert.ok(act.kind === 'mouse' && bitAt(picture, page.width, act.x, act.y) === bitAt(turned, glass.width, x, y), `${turn}: ${x} ${y}`)
    }
  }
  assert.ok(pictureOnGlass(page, 90, { width: 16, height: 28 }, picture).subarray(48).every((byte) => byte === 255))
})

test('a swipe on the glass is one on the page', () => {
  const swipe = { kind: 'gesture', direction: 'right', edge: 'left', fingers: 2 } as const
  assert.deepEqual(TURNS.map((turn) => actOnPage({ width: 8, height: 8 }, turn, swipe)).map((act) => act.kind === 'gesture' && [act.direction, act.edge]), [['right', 'left'], ['up', 'bottom'], ['left', 'right'], ['down', 'top']])
})

test('a finger that goes to the right on the glass goes along the page as it hangs', () => {
  const drag = { kind: 'drag', from: { x: 2, y: 2 }, to: { x: 6, y: 2 }, isPressed: false } as const
  assert.deepEqual(TURNS.map((turn) => actOnPage({ width: 8, height: 8 }, turn, drag)).map((act) => act.kind === 'drag' && [act.to.x - act.from.x, act.to.y - act.from.y]), [[4, 0], [0, -4], [-4, 0], [0, 4]])
})

test('turning a whole page takes a few milliseconds', () => {
  const { width, height } = panels['reterminal-e1003']
  const page = { width: 1400, height: width }
  const picture = randomBytes(page.width * page.height / 8)
  for (let i = 0; i < 20; i++) pictureOnGlass(page, 270, { width, height }, picture)
  const start = performance.now()
  for (let i = 0; i < 10; i++) pictureOnGlass(page, 270, { width, height }, picture)
  const took = (performance.now() - start) / 10
  console.log(`${took.toFixed(1)} ms`)
  assert.ok(took < 30)
})
