import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openStore } from '../src/dashboards/store.ts'
import { wordsFor } from '../src/mcp/look.ts'
import type { Found } from '../src/mcp/look.ts'
import { openMcp } from '../src/mcp/mcp.ts'
import { INSTRUCTIONS, mix, openTools } from '../src/mcp/tools.ts'
import { panels } from '../src/panels/panel.ts'
import { rehearse } from '../src/rehearse/rehearse.ts'
import { openActions } from '../src/actions/actions.ts'

const FILES = {
  'dashboard.json': JSON.stringify({ name: 'Washing', uses: { ha: ['states', 'call_service', 'nope'], gone: ['x'] } }),
  'index.html': '<p>one',
  'sample.json': '{ "ha": { "states": [1] } }',
}
const HA = { id: 'ha', name: 'Home Assistant', isConnected: true, problem: null, actions: [
  { name: 'states', what: 'What everything is now', input: { type: 'object' }, changes: false },
  { name: 'call_service', what: 'Does something', input: { type: 'object' }, changes: true },
] }

const home = () => {
  const root = mkdtempSync(`${tmpdir()}/mcp-`)
  const store = openStore(root)
  const done: unknown[] = []
  const shows: Record<string, string | null> = { hall: null, bed: null }
  const actions = openActions({ connected: () => [{ ...HA, offer: { actions: async () => HA.actions, call: async (...call) => { done.push(call); return null } } }] })
  const tools = openTools({
    store,
    screens: Object.keys(shows).map((id) => ({ id, panel: panels.trmnl, every: 15, state: () => ({ name: id, dashboard: shows[id], dashboards: shows[id] ? [shows[id]] : [], isOnline: true }) })),
    actions,
    rehearse: (how) => rehearse(actions, () => null, how),
    look: async (id, { width, height, dpi, touch }, wish) => {
      done.push([id, width, height, dpi, touch, JSON.parse(JSON.stringify(wish))])
      return { picture: Buffer.from('png'), problems: ['"x" is cut off.'], pretended: [{ connection: 'ha', action: 'call_service', input: { a: 1 }, at: '' }], madeUp: ['ha states'] }
    },
    show: async (screen, id) => { await store.reveal(id, screen); shows[screen] = id },
  })
  const answer = openMcp(tools, INSTRUCTIONS)
  /** As agents did it until 2025. */
  const agent = async (name: string) => {
    const { more } = await answer({}, JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name } } }))
    return async (tool: string, input = {}) => {
      const { body } = await answer(more!, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: input } }))
      const { content, isError } = (body as any).result
      return { isError, text: content.map(({ text = '' }) => text).join('\n') as string, content }
    }
  }
  return { root, store, done, answer, agent }
}
const versionIn = (text: string) => text.match(/[0-9a-f]{40}/)![0]

test('old and new clients can talk to us, and a wrong one hears why', async () => {
  const { answer } = home()
  const ask = async (message: object, headers = {}) => {
    const { code, body } = await answer(headers, JSON.stringify({ jsonrpc: '2.0', id: 1, ...message }))
    return { code, ...Object(body) }
  }
  const start = await ask({ method: 'initialize', params: { protocolVersion: '1999-01-01' } })
  assert.deepEqual([start.result.protocolVersion, start.result.serverInfo.name], ['2025-11-25', 'aplat'])
  assert.deepEqual(await answer({}, '{ "jsonrpc": "2.0", "method": "notifications/initialized" }'), { code: 202, body: null })
  const { result: { tools } } = await ask({ method: 'tools/list' })
  assert.deepEqual(tools.map(({ name }: { name: string }) => name), ['start', 'kit', 'screens', 'connections', 'try_action', 'dashboards', 'write_dashboard', 'go_back', 'look', 'show', 'done'])
  assert.deepEqual([(await ask({ method: 'nope' })).error.code, (await answer({}, '{')).code, (await answer({}, '[]')).code], [-32601, 400, 400])

  const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'New' } }
  const headers = { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'start' }
  const call = (name: string, more = {}) => ask({ method: 'tools/call', params: { name, _meta } }, { ...headers, ...more })
  assert.match((await call('start')).result.content[0].text, /sample\.json/)
  assert.match((await call('start', { 'mcp-name': '=?base64?c3RhcnQ=?=' })).result.content[0].text, /sample\.json/)
  assert.deepEqual([(await call('screens')).error.code, (await call('start', { 'mcp-method': undefined })).error.code], [-32020, -32020])
  const old = await ask({ method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } } }, { 'mcp-protocol-version': '1900-01-01', 'mcp-method': 'tools/list' })
  assert.deepEqual([old.code, old.error.code, old.error.data.supported[0]], [400, -32022, '2026-07-28'])
  assert.equal((await ask({ method: 'nope', params: { _meta } }, { ...headers, 'mcp-method': 'nope' })).code, 404)
})

test('an agent makes a page, and only the screen that it is shown on changes', async () => {
  const { store, agent, done } = home()
  const use = await agent('Claude Code')
  const shown = async (screen = 'hall') => (await store.on(screen).file('washing', 'index.html'))?.bytes.toString()
  const first = versionIn((await use('write_dashboard', { dashboard: 'washing', files: FILES, asked: 'A quiet clock,\nthat says when the "washing" is done' })).text)
  const [{ asked, by }] = await store.versions('washing')
  assert.deepEqual([asked, by], ['A quiet clock,\nthat says when the "washing" is done', 'Claude Code'])
  assert.equal((await use('show', { dashboard: 'washing', screen: 'hall' })).text, '"hall" shows it now.')
  await use('show', { dashboard: 'washing', screen: 'bed' })

  const second = versionIn((await use('write_dashboard', { dashboard: 'washing', version: first, files: { 'index.html': '<p>two' } })).text)
  await use('write_dashboard', { dashboard: 'washing', version: second, files: { 'index.html': '<p>three' } })
  assert.deepEqual([await shown(), (await store.file('washing', 'index.html'))?.bytes.toString()], ['<p>one', '<p>three'])
  assert.match((await use('dashboards')).text, /"stillAnOlderVersionOn":\["hall","bed"\]/)
  const all = (await use('dashboards', { dashboard: 'washing' })).text
  assert.ok(all.includes('=== index.html\n<p>three') && all.includes('"by":"Claude Code"'))
  assert.match((await use('write_dashboard', { dashboard: 'washing', files: FILES })).text, /was changed after/)

  assert.match((await use('show', { dashboard: 'washing', screen: 'hall' })).text, /older version on: bed\./)
  assert.deepEqual([await shown(), await shown('bed')], ['<p>three', '<p>one'])
  await use('go_back', { dashboard: 'washing', version: (await store.versions('washing'))[0].version, to: first })
  assert.deepEqual([await shown(), await shown('bed')], ['<p>three', '<p>one'])

  assert.match((await use('try_action', { connection: 'ha', action: 'call_service', input: { a: 1 } })).text, /Only pretended.*\n- {"connection":"ha","action":"call_service","input":{"a":1}}/)
  assert.match((await use('try_action', { connection: 'ha', action: 'call_service', way: 'live' })).text, /Only the person can try a dashboard live/)
  assert.deepEqual(done, [])
  await use('try_action', { connection: 'ha', action: 'states' })
  assert.deepEqual(done, [['states', {}]])
})

test('looking gives a picture for any size, and says what is missing', async () => {
  const { agent, done } = home()
  const use = await agent('x')
  await use('write_dashboard', { dashboard: 'washing', files: FILES })
  const { content, text } = await use('look', { dashboard: 'washing' })
  assert.deepEqual(content[0], { type: 'image', data: Buffer.from('png').toString('base64'), mimeType: 'image/png' })
  for (const problem of ['no action "nope"', 'no example answer for "nope"', '"gone" in "uses" is not a connection', '"x" is cut off']) assert.ok(text.includes(problem), problem)
  assert.ok(!text.includes('for "call_service"') && text.includes('would have been done:\n- {"connection":"ha"') && text.includes('Not real, from sample.json or made up: ha states'))
  await use('look', { dashboard: 'washing', state: 'empty', seed: 'x' })
  await use('look', { dashboard: 'washing', width: 1404, height: 1872, inches: 10.3, touch: true, answers: { ha: { states: [2] } } })
  assert.deepEqual(done, [['washing', 800, 480, 124, 'none', {}], ['washing', 800, 480, 124, 'none', { way: 'made-up', state: 'empty', seed: 'x' }], ['washing', 1408, 1872, 227, 'one', { way: 'made-up', answers: { ha: { states: [2] } } }]])
  for (const [input, problem] of [[{ screen: 'x' }, /only: hall, bed/], [{ width: 1000, height: 500 }, /inches/], [{ width: '1' }, /type number/], [{ colour: 1 }, /There is no "colour"/], [{ answers: { ha: 1 } }, /sample\.json/], [{ way: 'live' }, /Only the person/], [{ state: 'odd' }, /"state" must be one of/], [{ state: 'empty', way: 'look' }, /only for made-up/]] as const) {
    const answer = await use('look', { dashboard: 'washing', ...input })
    assert.ok(answer.isError)
    assert.match(answer.text, problem)
  }
  assert.match((await use('look')).text, /Give "dashboard"/)
  assert.deepEqual(mix({ at: 'now', a: { x: 1, y: 1 } }, { a: { y: 2 }, b: { z: 3 } }), { at: 'now', a: { x: 1, y: 2 }, b: { z: 3 } })
  const long = { missing: [], small: [], cut: [], over: [], scrolls: ['Soup'], tooWide: 0, tooHigh: 0 } satisfies Found
  assert.deepEqual([panels.trmnl, panels['reterminal-e1003']].map((panel) => wordsFor(panel, long).length), [1, 0], 'one finger scrolls, where there is one')
  assert.deepEqual(wordsFor(panels.trmnl, { missing: [], small: [{ text: 'a', size: 12 }], cut: [], over: [['a', 'b']], scrolls: [], tooWide: 0, tooHigh: 9 }), ['"a" is too small to read: 12 px. On this screen text needs at least 20 px (4 mm).', '"a" and "b" are on top of each other.', 'The page is 9 px higher than the screen, and that part is never seen.'])
})

test('what screens show survives a restart, and a change by a person shows at once', async () => {
  const { root, store } = home()
  const save = (base: string | null, text: string, keepFor: readonly string[], from = store) => from.save('a', base, new Map(Object.entries({ ...FILES, 'index.html': text }).map(([path, one]) => [path, Buffer.from(one)])), { keepFor })
  const shown = async (from = store, screen = 'hall') => (await from.on(screen).file('a', 'index.html'))?.bytes.toString()
  const one = await save(null, 'one', [])
  await assert.rejects(store.save('a', one, new Map([['dashboard.json', Buffer.from('{')]]), { keepFor: ['hall'] }))
  writeFileSync(join(root, 'a/index.html'), 'by hand')
  assert.equal(await shown(), 'by hand', 'a save that fails holds nothing')
  const [{ version }] = await store.versions('a')
  const two = await save(version, 'two', ['hall'])
  const again = openStore(root)
  const hall = again.on('hall')
  assert.deepEqual([await shown(again), await hall.file('a', '../b'), await hall.file('a', '.git/config'), await hall.file('a', 'no.js')], ['by hand', null, null, null])
  assert.deepEqual([await shown(again, 'bed'), again.isBehind('a', 'hall'), again.isBehind('a', 'bed')], ['two', true, false])
  await save(two, 'three', [], again)
  assert.deepEqual([await shown(again), again.isBehind('a', 'hall')], ['three', false])
})
