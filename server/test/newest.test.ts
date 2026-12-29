import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isNewer, openNewest } from '../src/newest.ts'
import { changeAsking, readSettings } from '../src/settings.ts'

const HOUR = 3_600_000
/** With a clock, and an internet that is not there. */
const open = ({ own = '1.4.0' as string | null, asks = true, isOwned = true, found = ['1.5.0'] as (string | null)[] } = {}) => {
  const world = { now: 0, asked: 0, isOwned }
  const newest = openNewest({ own, asks, isOwned: () => world.isOwned, now: () => world.now, look: async () => {
    const one = found[Math.min(world.asked++, found.length - 1)]
    if (!one) throw new Error('No internet')
    return one
  } })
  return { world, newest }
}

test('one version is newer by its numbers', () => {
  for (const [one, than] of [['1.4.1', '1.4.0'], ['1.10.0', '1.9.9'], ['2.0.0', '1.99.99'], ['v1.5.0', '1.4.0']]) assert.deepEqual([isNewer(one, than), isNewer(than, one)], [true, false], one)
  for (const [one, than] of [['1.4.0', '1.4.0'], ['1.4', '1.3.0'], ['2.0.0-beta', '1.0.0'], ['1.5.0', null], [null, '1.0.0'], ['1.5.0', 'dev']]) assert.equal(isNewer(one, than), false, String(one))
})

test('it asks when somebody looks, at most once a day, and sooner again when nobody answered', async () => {
  const { world, newest } = open({ found: [null, '1.4.0', '1.5.0', null] })
  assert.deepEqual(await newest.tell(), { own: '1.4.0', asks: true, newest: null, isNewest: false }, 'nobody said that this is the newest')
  world.now = HOUR - 1
  await newest.tell()
  assert.equal(world.asked, 1)
  world.now = HOUR
  await Promise.all([newest.tell(), newest.tell()])
  assert.equal(world.asked, 2, 'two pages at once are one question')
  assert.equal((await newest.tell()).isNewest, true)
  world.now = 24 * HOUR
  await newest.tell()
  assert.equal(world.asked, 2)
  world.now = 25 * HOUR
  assert.deepEqual(await newest.tell(), { own: '1.4.0', asks: true, newest: '1.5.0', isNewest: false })
  world.now = 50 * HOUR
  assert.equal((await newest.tell()).newest, '1.5.0', 'what it knew stays without internet')
  const before = world.asked
  await newest.tell(true)
  assert.equal(world.asked, before + 1, 'somebody who asks for it gets an answer now')
})

test('it asks nobody when it is switched off, was built by somebody, or belongs to nobody yet', async () => {
  for (const how of [{ asks: false }, { own: null }, { own: 'dev' }, { isOwned: false }]) {
    const { world, newest } = open(how)
    assert.equal((await newest.tell()).newest, null)
    assert.equal(world.asked, 0, JSON.stringify(how))
  }
  const { world, newest } = open({ isOwned: false })
  await newest.tell()
  world.isOwned = true
  assert.equal((await newest.tell()).newest, '1.5.0')
  newest.choose(false)
  assert.deepEqual(await newest.tell(), { own: '1.4.0', asks: false, newest: null, isNewest: false })
})

test('the switch is in the settings', () => {
  const text = JSON.stringify({ port: 4180, screens: [], mine: 1 })
  assert.equal(readSettings(text).asksForVersions, true)
  const off = changeAsking(text, false)
  assert.deepEqual([readSettings(off).asksForVersions, JSON.parse(off).mine], [false, 1])
  assert.equal(Object.hasOwn(JSON.parse(changeAsking(off, true)), 'asksForVersions'), false)
  assert.throws(() => readSettings(JSON.stringify({ port: 4180, screens: [], asksForVersions: 'no' })), /"asksForVersions" must be/)
})
