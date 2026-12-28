import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { MOST, openPockets, openTrial } from '../src/dashboards/pockets.ts'

/** Stands for a second. */
const EVERY = 50
const opened = (start: unknown = null) => {
  const files: string[] = []
  const pockets = openPockets(start, async (all) => { files.push(JSON.stringify(all)) }, EVERY)
  return { files, pockets, last: () => JSON.parse(files.at(-1)!) }
}

test('what a page keeps is there after a restart, only for this dashboard on this screen', async () => {
  const { pockets, last } = opened()
  await pockets.of('hall', 'home').keep('tiles', ['lamp', { is: 'air' }])
  const again = opened(last()).pockets
  assert.deepEqual(again.of('hall', 'home').kept('tiles'), ['lamp', { is: 'air' }])
  assert.deepEqual([again.of('kitchen', 'home'), again.of('hall', 'week')].map((one) => one.kept('tiles')), [null, null])
})

test('null forgets it, and what was never kept is null, whatever its name', async () => {
  const { pockets, last } = opened()
  const home = pockets.of('hall', 'home')
  await home.keep('__proto__', { a: 1 })
  assert.deepEqual([home.kept('__proto__'), home.kept('constructor'), pockets.of('constructor', 'constructor').kept('name')], [{ a: 1 }, null, null])
  await home.keep('__proto__', null)
  assert.equal(home.kept('__proto__'), null)
  assert.deepEqual(last(), { hall: { home: {} } })
})

test('many changes are at most one write in a while, with the newest, and each ends when it is written', async () => {
  const { pockets, files } = opened()
  const home = pockets.of('hall', 'home')
  await home.keep('level', 0)
  assert.equal(files.length, 1, 'the first one at once')
  await Promise.all(Array.from({ length: 100 }, (_, i) => home.keep('level', i + 1)))
  assert.deepEqual(files.slice(1), [JSON.stringify({ hall: { home: { level: 100 } } })])
  await home.keep('level', 100)
  await wait(2 * EVERY)
  assert.equal(files.length, 2, 'the same again is no write')
})

test('too much is refused, and what was there stays', async () => {
  const { pockets, files } = opened()
  const home = pockets.of('hall', 'home')
  await home.keep('a', 'x'.repeat(MOST / 2))
  await assert.rejects(home.keep('b', 'x'.repeat(MOST / 2)), /too much to keep/)
  assert.deepEqual([home.kept('b'), files.length], [null, 1])
  await home.keep('a', 'y'.repeat(MOST / 2))
})

test('what could not be written fails with the reason, and goes with the next one', async () => {
  let isFull = true
  const files: unknown[] = []
  const home = openPockets(null, async (all) => { if (isFull) throw new Error('The disk is full.'); files.push(all) }, EVERY).of('hall', 'home')
  await assert.rejects(home.keep('a', 1), /disk is full/)
  isFull = false
  await home.keep('a', 1)
  assert.deepEqual(files, [{ hall: { home: { a: 1 } } }])
})

test('a page that is only tried begins with what is there or with nothing, and changes only its own', async () => {
  const { pockets, files } = opened({ hall: { home: { tiles: ['lamp'] } } })
  const [unseen, preview] = [pockets.copy('hall', 'home'), openTrial()]
  assert.deepEqual([unseen.kept('tiles'), preview.kept('tiles')], [['lamp'], null])
  await Promise.all([unseen.keep('tiles', null), preview.keep('tiles', ['air'])])
  assert.deepEqual([unseen.kept('tiles'), preview.kept('tiles'), pockets.of('hall', 'home').kept('tiles')], [null, ['air'], ['lamp']])
  await assert.rejects(preview.keep('tiles', 'x'.repeat(MOST)), /too much to keep/)
  assert.equal(files.length, 0)
})

test('a screen that is gone takes along what its dashboards kept', async () => {
  const { pockets, last } = opened({ hall: { home: { a: 1 } }, kitchen: { home: { a: 2 } } })
  await pockets.forget('hall')
  assert.equal(pockets.of('hall', 'home').kept('a'), null)
  assert.deepEqual(last(), { kitchen: { home: { a: 2 } } })
})
