import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isNewer } from '../src/page/view.ts'

test('there is an update only when both say when they were built', () => {
  const [old, later] = ['1.3.0 2026-12-12 09:30', 'abc1234+ 2026-12-30 14:00']
  assert.deepEqual([isNewer(later, old), isNewer(old, later), isNewer(old, old)], [true, false, false])
  assert.deepEqual([isNewer(null, old), isNewer(undefined, old), isNewer(later, null), isNewer(later, 'by hand')], [null, null, null, null])
})
