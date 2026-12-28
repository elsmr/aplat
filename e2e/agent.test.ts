import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ELSEWHERE, openAgent } from './agent.ts'
import { startAplat } from './aplat.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen, pixelsOf } from './screen.ts'

const versionIn = (text: string) => text.match(/[0-9a-f]{40}/)![0]
const TINY = '<p style="position:absolute;left:104px;top:200px;font-size:12px">tiny words</p>'

test('an agent makes a dashboard, sees what is wrong with it, and puts it on a screen', async () => {
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  const nobody = await fetch(aplat.at('mcp'), { method: 'POST', body: '{}', headers: ELSEWHERE })
  assert.equal(nobody.status, 401)

  const agent = await openAgent(aplat)
  const tools = await agent.tools()
  const more = await fetch(aplat.at('api/screens'), { headers: { ...ELSEWHERE, authorization: `Bearer ${agent.key}` } })
  assert.equal(more.status, 401, 'its key is only for the tools')
  assert.deepEqual(['start', 'kit', 'write_dashboard', 'look', 'show'].filter((one) => !tools.includes(one)), [])
  assert.match((await agent.use('screens')).text, /kitchen/)
  assert.match((await agent.use('kit', { example: 'time' })).text, /=== index\.html/)

  const first = versionIn((await agent.use('write_dashboard', { dashboard: 'door', files: files('Door', box(1) + TINY), asked: 'Say who is at the door' })).text)
  assert.match((await agent.use('look', { dashboard: 'door', screen: 'kitchen' })).text, /"tiny words" is too small to read/)
  assert.ok((await agent.use('write_dashboard', { dashboard: 'door', files: files('Door', box(2)) })).isError, 'without the version that it started from')
  const second = versionIn((await agent.use('write_dashboard', { dashboard: 'door', version: first, files: files('Door', box(2)) })).text)
  const good = await agent.use('look', { dashboard: 'door', screen: 'kitchen' })
  assert.match(good.text, /No mistakes found/)
  assert.deepEqual((await aplat.ask('screens'))[0].dashboards, [], 'nothing is on the screen before show')

  await agent.use('show', { dashboard: 'door', screen: 'kitchen' })
  const glass = await screen.shows('what the agent made', hasBox(2))
  assert.ok(glass.equals(pixelsOf(good.picture!)), 'the agent saw exactly what is on the glass')
  const third = versionIn((await agent.use('write_dashboard', { dashboard: 'door', version: second, files: files('Door', box(3)) })).text)
  await agent.use('go_back', { dashboard: 'door', version: third, to: first })
  assert.ok(screen.glass().equals(glass), 'what the agent writes stays off the screen')
  await agent.use('show', { dashboard: 'door', screen: 'kitchen' })
  await screen.shows('the first version', hasBox(1))
})
