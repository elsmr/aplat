import assert from 'node:assert/strict'
import { test } from 'node:test'
import { known, readDevice } from '../device.ts'

test('a device that somebody describes is taken, and what is wrong with it is said', () => {
  const { glass, frame, width, height, dpi, shades, columns, rows, parts } = JSON.parse(JSON.stringify(known.trmnl))
  const mine = { glass, frame, width, height, dpi, shades, columns, rows, parts }
  assert.deepEqual(readDevice(mine), mine)
  assert.throws(() => readDevice({ ...mine, glass: { ...glass, paper: [2, 1, 1] } }), /Expected <=1 but received 2\n\s+→ at glass\.paper\.0/)
  assert.throws(() => readDevice({ ...mine, width: 1001 }), /whole bytes/)
  assert.throws(() => readDevice({}), /not a device/)
})
