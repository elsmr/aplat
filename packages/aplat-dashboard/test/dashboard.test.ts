import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { choicesFor, fromOld, readChosen, readPackage, usualOf } from '../dashboard.ts'
import { SCHEMA_FILE, schemaForEditors } from '../schema.ts'

const json = (more = {}) => JSON.stringify({ name: 'aplat-clock', aplat: { title: 'Clock', ...more } })
/** As they were before packages. */
const oldJson = (more = {}) => JSON.stringify({ name: 'Clock', ...more })

test('a package says what the dashboard needs, and nothing is needed that it does not say', () => {
  const read = (aplat: object, more = {}) => readPackage(JSON.stringify({ ...more, aplat: { title: 'Clock', ...aplat } }))
  assert.deepEqual(read({ things: { lamp: { kind: 'light', can: ['dim'], required: true }, sky: { kind: 'weather', many: true } } }, { description: 'The time.', version: '1.2.0', author: 'Ada <ada@example.org> (https://example.org)' }), {
    name: 'Clock', about: 'The time.', author: 'Ada', release: '1.2.0', called: null, directory: null, alone: [''], block: null, choices: {}, uses: {}, optional: [], messages: [],
    needs: { lamp: { kind: 'light', can: ['dim'], optional: false }, sky: { kind: 'weather', can: [], optional: true, many: true } },
  })
  const { uses, optional } = read({ connections: { ha: { actions: ['states'] }, norish: { actions: ['get_recipe'], required: true } } })
  assert.deepEqual([uses, optional], [{ ha: ['states'], norish: ['get_recipe'] }, ['ha']])
  assert.deepEqual([read({}, { author: { name: 'Bo', email: 'bo@example.org' } }).author, read({}, { author: 5 }).author, read({ later: 'a field of a newer Aplat' }).name], ['Bo', null, 'Clock'])
  const wrong = [
    { things: ['lamp'] }, { things: { Lamp: { kind: 'light' } } }, { things: { a: { kind: 'toString' } } }, { things: { a: { kind: 'cover', can: ['open'] } } }, { things: { all: { kind: 'light', many: true, required: true } } }, { messages: 'read' }, { messages: ['open'] },
    { connections: ['ha'] }, { connections: { ha: ['states'] } }, { connections: { ha: { actions: 'states' } } }, { connections: { ha: { actions: [], required: 'yes' } } }, { block: '../bus.js' }, { title: '' }, ...['week', ['', '', '', ''], ['//elsewhere'], ['http://elsewhere'], [1]].map((alone) => ({ alone })),
  ]
  for (const one of wrong) assert.throws(() => read(one), /^Error: In package\.json: [^]*(title|connections|things|messages|alone|block)/, JSON.stringify(one))
  for (const text of ['', 'null', '{}', '{ "aplat": true }', '{ "aplat": {}, "description": 5 }']) assert.throws(() => readPackage(text), /package\.json/, text)
})

test('the form from before says the same in the new one', () => {
  const all = { ask: 'Calendars', none: 'All of them', from: ['ha', 'states', {}], many: true, example: [{ id: 'calendar.ada', name: 'Ada' }] }
  const old = oldJson({ about: 'The time.', ask: 'What Jo asked', demo: '?demo', title: 'Not this', connections: { bank: { actions: ['pay'] } }, things: {}, uses: { ha: ['states'], norish: ['get_recipe'] }, optional: ['ha'], needs: { film: { kind: 'scene', ask: 'For the film' }, sky: { kind: 'weather', optional: true }, lights: { kind: 'light', many: true, optional: true } }, choices: { all }, messages: ['read'], alone: ['', '?page=week'], block: 'bus.js' })
  assert.deepEqual(readPackage(fromOld('clock', old)), {
    name: 'Clock', about: 'The time.', author: null, release: null, called: 'aplat-clock', directory: null, alone: ['', '?page=week'], block: 'bus.js', choices: { all }, uses: { ha: ['states'], norish: ['get_recipe'] }, optional: ['ha'], messages: ['read'],
    needs: { film: { kind: 'scene', can: [], ask: 'For the film', optional: false }, sky: { kind: 'weather', can: [], optional: true }, lights: { kind: 'light', can: [], optional: true, many: true } },
  })
  assert.ok(!fromOld('clock', old).includes('Jo'))
  assert.throws(() => fromOld('clock', '{'), /dashboard\.json is not valid/)
  for (const wrong of ['{}', oldJson({ needs: { a: { kind: 'lock' } } }), oldJson({ uses: { ha: 'states' } }), oldJson({ needs: 5 })]) assert.throws(() => readPackage(fromOld('clock', wrong)), wrong)
})

test('a dashboard says what someone chooses, and only that can be chosen', () => {
  const ada = { id: 'calendar.ada', name: 'Ada' }
  const given = {
    hours: { ask: 'Time', of: ['24 hours', '12 hours'] }, photos: { ask: 'Your pictures', files: 'image' }, stop: { ask: 'Your bus stop', example: 'Harbour' },
    people: { ask: 'Who lives here', from: ['ha', 'states', { kind: 'calendar' }], many: true, example: [ada] }, bins: { ask: 'The bins', from: ['ha', 'states'], example: ada },
  }
  const { choices } = readPackage(json({ choices: given }))
  assert.deepEqual(Object.values(choices).map((one) => usualOf(one)), ['24 hours', [], 'Harbour', [ada], ada])
  const chosen = { hours: '12 hours', photos: ['photos/a.jpg'], stop: 'Mill', people: [ada, ada], bins: ada }
  assert.deepEqual(readChosen(choices, chosen), chosen)
  for (const wrong of [{ hours: 'noon' }, { photos: ['../a.jpg'] }, { stop: '' }, { people: ada }, { people: [] }, { bins: [ada] }, { bins: 'x' }, { toString: 'x' }, 'x', null]) assert.throws(() => readChosen(choices, wrong), JSON.stringify(wrong))
  for (const wrong of [{ ask: 'x' }, { of: ['a', 'b'] }, { ask: 'x', of: ['a'] }, { ask: 'x', files: 'any' }, { ask: 'x', from: ['ha'] }, { ask: 'x', of: ['a', 'b'], files: 'image' }]) assert.throws(() => readPackage(json({ choices: { wrong } })), JSON.stringify(wrong))
})

test('a page gets what was chosen, and the usual for what was not or does not fit any more', () => {
  const { choices } = readPackage(json({ choices: { hours: { ask: 'Time', of: ['24 hours', '12 hours'] }, photos: { ask: 'Pictures', files: 'image' }, bins: { ask: 'The bins', from: ['ha', 'states'] } } }))
  assert.deepEqual(choicesFor(choices, null), { hours: '24 hours', photos: [], bins: null })
  assert.deepEqual(choicesFor(choices, '{ "hours": "12 hours", "photos": "../x", "old": 1 }'), { hours: '12 hours', photos: [], bins: null })
  assert.deepEqual(choicesFor(choices, 'not json'), { hours: '24 hours', photos: [], bins: null })
})

test('what counts for nothing in a choice keeps no page away, and a list has no names', () => {
  const read = (aplat: object) => readPackage(JSON.stringify({ aplat: { title: 'x', ...aplat } }))
  const { block, choices } = read({ block: null, choices: { a: { ask: 'a', of: ['x', 'y'], many: 'no', none: 5, example: 1 }, b: { ask: 'b', files: 'image', example: null }, c: { ask: 'c', from: ['ha', 'states', null, 'more'] }, d: { ask: 'd', example: 'e', many: true } } })
  assert.deepEqual([block, choices], [null, { a: { ask: 'a', of: ['x', 'y'] }, b: { ask: 'b', files: 'image' }, c: { ask: 'c', from: ['ha', 'states', {}], many: false }, d: { ask: 'd', example: 'e' } }])
  for (const wrong of [{ connections: [{ actions: ['states'] }] }, { things: [] }, { choices: [{ ask: 'x', example: 'y' }] }]) assert.throws(() => read(wrong), /must have a name for each/)
  assert.throws(() => read({ choices: { a: { ask: 'a', from: ['ha', 'states', ['x']] } } }), /must be like \["ha"/)
  assert.throws(() => readChosen(choices, []), /must be a list like/)
})

test('the schema for editors is made from the one that reads', () => {
  assert.equal(readFileSync(SCHEMA_FILE, 'utf8'), schemaForEditors(), 'run: node packages/aplat-dashboard/schema.ts')
})
