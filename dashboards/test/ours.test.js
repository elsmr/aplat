import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { demoChoices, openDemo } from '@elsmr/aplat-kit/demo'
import { choicesFor, readPackage } from '@elsmr/aplat-dashboard'
import { fromRepository } from '@elsmr/aplat-dashboard/repository'
import { pretendGit } from '../../packages/aplat-dashboard/test/pretend-git.ts'

const dashboard = (aplat) => readPackage(JSON.stringify({ aplat: { title: 'x', ...aplat } }))
const HOME = readPackage(readFileSync(new URL('../home/package.json', import.meta.url), 'utf8'))

test('what is chosen in Demo is of the home that does not exist, never of the real one', () => {
  const { choices } = dashboard({ choices: { hours: { ask: 'Time', of: ['24 hours', '12 hours'] }, washer: { ask: 'The washing machine', from: ['ha', 'states', { kind: 'sensor' }] }, who: { ask: 'Calendars', from: ['ha', 'states', { kind: 'calendar' }], many: true }, stop: { ask: 'Your stop', example: 'Harbour' }, all: { ask: 'Meters', none: 'All', from: ['ha', 'states', {}], many: true } } })
  const chosen = { hours: '12 hours', washer: { id: 'sensor.real', name: 'Real' }, who: [{ id: 'calendar.real', name: 'Real' }], stop: 'Real street' }
  const demo = demoChoices(choices, chosen)
  assert.deepEqual([demo.hours, demo.washer.id, demo.who.length, demo.stop, demo.all], ['12 hours', 'sensor.washing_machine_state', 2, 'Harbour', []])
  assert.ok(!JSON.stringify(demo).includes('Real'))
  assert.deepEqual(choicesFor(choices, null), { hours: '24 hours', washer: null, who: [], stop: 'Harbour', all: [] })
})

test('every action that Home and the examples use has an answer', async () => {
  const folder = new URL('../../kit/examples/', import.meta.url)
  const all = [HOME, ...readdirSync(folder, { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => readPackage(readFileSync(new URL(`${name}/package.json`, folder), 'utf8')))]
  const said = []
  for (const dashboard of all) {
    const { aplat } = openDemo({ dashboard, say: (text) => said.push(text) })
    for (const [app, actions] of Object.entries(dashboard.uses)) for (const action of actions) await aplat.call(app, action, { path: '/memories', id: 'risotto', recipeId: 'risotto', ids: ['sensor.solar_power'], name: 'x', date: '2026-12-29' })
    assert.ok(Object.values(dashboard.uses).length === dashboard.optional.length && Object.values(dashboard.needs).every(({ optional }) => optional), `${dashboard.name} needs nothing`)
  }
  assert.deepEqual(said, [])
})

test('all our packages fit the schema for editors', () => {
  const root = new URL('../../', import.meta.url)
  const { properties: { aplat: { properties: fields } } } = JSON.parse(readFileSync(new URL(import.meta.resolve('@elsmr/aplat-dashboard/package.schema.json')), 'utf8'))
  const inEach = (part) => Object.keys(fields[part].additionalProperties.properties)
  for (const folder of ['dashboards/home', ...readdirSync(new URL('kit/examples', root), { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => `kit/examples/${name}`)]) {
    const { aplat, repository, $schema } = JSON.parse(readFileSync(new URL(`${folder}/package.json`, root), 'utf8'))
    assert.deepEqual([repository.directory, $schema.endsWith('/packages/aplat-dashboard/package.schema.json')], [folder, true])
    for (const field of Object.keys(aplat)) assert.ok(field in fields, `${folder} ${field}`)
    for (const part of ['connections', 'things', 'choices']) for (const one of Object.values(aplat[part] ?? {})) for (const field of Object.keys(one)) assert.ok(inEach(part).includes(field), `${folder} ${part} ${field}`)
  }
})

test('from a repository each of them is one to choose', async (t) => {
  const { url, ca, commit, stop } = await pretendGit()
  process.env.GIT_SSL_CAINFO = ca
  t.after(stop)
  const root = new URL('../../', import.meta.url).pathname
  const read = (folder) => Object.fromEntries(readdirSync(root + folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => [`${one.parentPath}/${one.name}`.slice(root.length), readFileSync(`${one.parentPath}/${one.name}`)]))
  commit('ada/aplat', { ...read('kit/examples'), ...read('dashboards/home') })
  const all = await fromRepository(`${url}/ada/aplat`)
  assert.ok(all.folders.length > 12 && all.folders.some(({ folder, name }) => folder === 'dashboards/home' && name === 'Home'))
  await Promise.all(all.folders.map(async ({ folder }) => assert.ok('dashboard' in await fromRepository(`${url}/ada/aplat`, folder), folder)))
})
