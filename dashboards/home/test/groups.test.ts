import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arrange } from '../groups.ts'

/** `{ 'living.sofa': null, 'living.all': ['living.sofa'] }` */
const home = (all: Readonly<Record<string, readonly string[] | null>>, others: Readonly<Record<string, number>> = {}) => arrange(Object.entries(all).map(([name, members]) => ({ name, room: name.split('.')[0], members, others: others[name] ?? 0 })))
const three = { 'living.sofa': null, 'living.shelf': null, 'living.ceiling': null }

test('a room shows its groups and the lamps that are in none, and every lamp counts once', () => {
  const groups = home({ ...three, 'living.around': ['living.sofa', 'living.shelf'] })
  assert.deepEqual(groups.inRoom('living'), ['living.around', 'living.ceiling'])
  assert.deepEqual(groups.inGroup('living.around'), ['living.sofa', 'living.shelf'])
  assert.deepEqual(groups.lamps, Object.keys(three))
  assert.equal(groups.wholeRoom('living'), null)
})

test('a group in a group is behind the outer one', () => {
  const groups = home({ ...three, 'living.around': ['living.sofa', 'living.shelf'], 'living.low': ['living.around', 'living.ceiling', 'living.sofa'], 'living.bar': null })
  assert.deepEqual([groups.inRoom('living'), groups.inGroup('living.low'), groups.lampsIn('living.low')], [['living.low', 'living.bar'], ['living.around', 'living.ceiling'], ['living.sofa', 'living.shelf', 'living.ceiling']])
})

test('a group over several rooms stands where most of its lamps are, and the others stay in their own room', () => {
  const groups = home({ ...three, 'kitchen.bar': null, 'kitchen.table': null, 'kitchen.party': ['living.sofa', 'living.shelf', 'kitchen.bar'] })
  assert.deepEqual([groups.inRoom('living'), groups.inRoom('kitchen')], [['kitchen.party', 'living.ceiling'], ['kitchen.bar', 'kitchen.table']])
  assert.deepEqual(groups.among(['living.sofa', 'living.shelf', 'living.ceiling']), ['living.sofa', 'living.shelf', 'living.ceiling'])
  assert.deepEqual(home({ 'living.sofa': null, 'kitchen.bar': null, 'kitchen.both': ['living.sofa', 'kitchen.bar'] }).inRoom('kitchen'), ['kitchen.both'])
})

test('a group of one is that lamp, unless there are more that the page does not have', () => {
  assert.deepEqual(home({ ...three, 'living.one': ['living.sofa'], 'living.nested': ['living.one'] }).inRoom('living'), Object.keys(three))
  const groups = home({ ...three, 'living.more': ['living.sofa'] }, { 'living.more': 2 })
  assert.deepEqual([groups.inRoom('living'), groups.othersIn('living.more'), groups.withOthers], [['living.more', 'living.shelf', 'living.ceiling'], 2, ['living.more']])
  assert.deepEqual(home({ 'living.all': [] }, { 'living.all': 3 }).lamps, ['living.all'])
})

test('two groups that share a lamp are both there', () => {
  const groups = home({ ...three, 'living.left': ['living.sofa', 'living.shelf'], 'living.right': ['living.shelf', 'living.ceiling'] })
  assert.deepEqual(groups.inRoom('living'), ['living.left', 'living.right'])
  assert.equal(groups.lamps.length, 3)
})

test('a group with exactly the lamps of its room is that room', () => {
  assert.equal(home({ ...three, 'living.all': Object.keys(three) }).wholeRoom('living'), 'living.all')
  assert.equal(home({ ...three, 'kitchen.bar': null, 'living.all': [...Object.keys(three), 'kitchen.bar'] }).wholeRoom('living'), null)
  assert.equal(home({ ...three, 'living.all': Object.keys(three) }, { 'living.all': 1 }).wholeRoom('living'), null)
})

test('groups that are in each other do not hang the page', () => {
  assert.ok(home({ 'a.x': null, 'a.y': null, 'a.one': ['a.two', 'a.x'], 'a.two': ['a.one', 'a.y'] }).inRoom('a').length)
})
