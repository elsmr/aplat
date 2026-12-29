import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { openMcp } from '../src/connections/app/mcp.ts'
import { signInOf } from '../src/connections/app/sign-in.ts'
import { doorOf } from '../src/connections/app/web.ts'
import { readEntities } from '../src/connections/home-assistant/data.ts'
import { metersIn } from '../src/connections/home-assistant/energy.ts'
import { itemsOf, mealsOf, recipeOf } from '../src/connections/norish/translate.ts'
import { readWeather } from '../src/connections/open-meteo/source.ts'

/** The same answer from a newer app: every list with names has a field more, and what we can do without is something else now. */
const newer = (value: unknown): unknown => (Array.isArray(value) ? value.map(newer) : typeof value === 'object' && value !== null ? { ...Object.fromEntries(Object.entries(value).map(([name, one]) => [name, newer(one)])), brandNew: { a: [1] } } : value)

test('an app that is newer than Aplat never takes a page away', () => {
  const lists = { time: [1_700_000_000], temperature_2m: [1], temperature_2m_max: [2], weather_code: [0] }
  const weather = { current: { temperature_2m: 5, weather_code: 0, is_day: 1 }, hourly: lists, daily: lists }
  assert.deepEqual(readWeather(newer(weather)), readWeather(weather))
  assert.partialDeepStrictEqual(readWeather({ ...weather, current: { temperature_2m: 5, weather_code: 'clear', is_day: true } }), { temperature: 5, state: null })
  const recipe = { name: 'Soup', systemUsed: 'metric', recipeIngredients: [{ ingredientName: 'Salt', amount: 1, unit: 'g' }], steps: [{ step: 'Cook' }], images: [{ image: '/a.png' }] }
  assert.deepEqual(recipeOf(newer(recipe)), recipeOf(recipe))
  assert.deepEqual(itemsOf([{ id: 'a', name: 'Milk', amount: 'two', storeId: 5 }], [{ id: 's', name: 5 }]), [{ id: 'a', text: 'Milk', group: null, done: false }])
  assert.partialDeepStrictEqual(mealsOf([{ date: '2026-12-29', slot: 5, recipeName: 'Pie', servings: 'two' }]), [{ title: 'Pie', moment: null, people: null }])
  assert.deepEqual(metersIn({ energy_sources: [{ type: 'grid', stat_energy_from: 'a', stat_energy_to: 'b' }, { type: 'wind', turbine: 5 }] }), { from: ['a'], sun: [], to: ['b'], hasBattery: false })
  assert.deepEqual(readEntities({}, { a: { 'light.a': { s: 'on', a: {}, lc: 'now', z: 5 } }, z: 5 }), { 'light.a': { state: 'on', attributes: {} } })
})

test('a meter that cannot be read is said, because without it the sum would be wrong', () => {
  assert.throws(() => metersIn({ energy_sources: [{ type: 'grid', flow_from: [{ stat_energy_from: 'a' }, {}] }] }), /strange/)
})

test('an MCP server may say more than we know, and null for no error', async () => {
  const results: Readonly<Record<string, object>> = {
    initialize: { protocolVersion: '2025-11-25', serverInfo: { name: 'Shelf', icons: [] } },
    'tools/list': { tools: [{ name: 'books', description: 5, annotations: { readOnlyHint: true, brandNew: 1 }, inputSchema: { type: 'object' } }, { title: 'without a name' }] },
    'tools/call': { content: [{ type: 'text', text: '{ "title": "Emma" }' }, { type: 'hologram', data: 5 }], brandNew: 1 },
  }
  const server = createServer(async (request, response) => {
    const { id, method } = JSON.parse(Buffer.concat(await Array.fromAsync(request)).toString())
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, error: null, result: results[method] }))
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => { server.once('listening', resolve) })
  try {
    const app = openMcp(doorOf({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` }))
    assert.deepEqual([await app.name(), (await app.actions()).map(({ name, what, changes }) => [name, what, changes])[0], await app.call('books', {})], ['Shelf', ['books', '', false], [{ title: 'Emma' }, null]])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('a sign-in that people have is read as it is, and one that cannot be read asks to sign in again', () => {
  const signIn = { home: 'https://a.example', resource: 'https://a.example/mcp', server: { issuer: 'https://a.example', token_endpoint: 'https://a.example/token' }, client: { client_id: 'x', client_secret: 'y', token_endpoint_auth_method: 'none' }, access: 'made-up', refresh: null, later: 1 }
  assert.deepEqual([signInOf({ url: 'https://a.example/mcp', signIn }), signInOf({ url: 'https://a.example' }), signInOf(null)], [signIn, null, null])
  assert.partialDeepStrictEqual(signInOf({ signIn: { ...signIn, client: null } }), { access: null, refresh: null })
})
