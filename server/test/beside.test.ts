import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import './temp.ts'
import { devicesIn } from '../src/door.ts'
import { openHistories } from '../src/history.ts'
import { openPockets } from '../src/dashboards/pockets.ts'
import { openGrants } from '../src/share/grants.ts'

/** The files that Aplat keeps beside its settings, as people have them, and with something in them that went wrong. */
const ODD = [null, 5, 'x', [], {}, { id: 5 }]

test('one wrong thing in a file beside the settings never takes the rest along', () => {
  const phone = { id: 'a', name: 'Phone', kind: 'browser', since: '2026-12-20T10:00:00.000Z', hash: 'ab'.repeat(32), later: 1 }
  assert.deepEqual([devicesIn([...ODD, phone]), devicesIn(null), devicesIn({ a: phone })], [[phone], [], []])
  const pockets = openPockets({ hall: { home: { tiles: [1] }, week: null }, attic: 5, shed: null }, async () => {})
  assert.deepEqual([pockets.of('hall', 'home').kept('tiles'), pockets.of('hall', 'week').kept('a'), pockets.of('attic', 'home').kept('a')], [[1], null, null])
  const now = Date.now()
  const kept = { since: now - 1000, seen: null, battery: [{ power: 'battery', percent: 50, at: now - 1000 }], away: [], wifi: [{ at: now, bars: 3 }] }
  const histories = openHistories({ hall: kept, attic: { ...kept, away: 5 }, shed: null }, async () => {}, now)
  assert.deepEqual([histories.of('hall').level()?.exact, histories.of('attic').level(), histories.of('shed').level()], [50, null, null])
})

test('a yes that cannot be read is no yes: the dashboard stays one from others, and gets nothing until the next', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'granted-')), 'granted')
  const from = { address: 'https://github.com/ada/walls', folder: '', commit: 'a'.repeat(40), version: null }
  const good = { uses: { ha: ['light.turn_on'] }, starts: {}, from, ours: ['one'], held: [{ versions: ['two'], yes: { uses: { ha: ['get_states'] }, starts: {} } }], later: 1 }
  const wrong = { empty: {}, number: 5, none: null, list: [], waits: { ...good, waits: 'yes' }, uses: { ...good, uses: { ha: 'all' } }, held: { ...good, held: [{ versions: 'two' }] }, constructor: { ...good, ours: undefined }, was: { ...good, pending: { was: 5, base: null } } }
  writeFileSync(file, JSON.stringify({ good, before: { ...good, pending: { was: good, base: null } }, ...wrong }))
  const grants = openGrants(file, async () => {})
  const uses = { ha: ['light.turn_on', 'get_states'] }
  assert.deepEqual([grants.of('good', uses), grants.of('good', uses, 'one'), grants.of('good', uses, 'two'), grants.fromOf('good'), grants.waits('good')], [{ ha: ['light.turn_on'] }, uses, { ha: ['get_states'] }, from, false])
  assert.deepEqual([grants.of('before', uses), grants.of('mine', uses)], [{ ha: ['light.turn_on'] }, uses])
  for (const name of Object.keys(wrong)) assert.deepEqual([grants.isFromOthers(name), grants.waits(name), grants.of(name, uses)], [true, true, {}], name)
})
