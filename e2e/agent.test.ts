import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { openAgent } from './agent.ts'
import { ELSEWHERE, startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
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
  assert.deepEqual(['start', 'kit', 'dashboard_write', 'dashboard_look', 'screen_show'].filter((one) => !tools.includes(one)), [])
  assert.match((await agent.use('screen_list')).text, /kitchen/)
  assert.match((await agent.use('kit', { example: 'time' })).text, /=== index\.html/)

  const first = versionIn((await agent.use('dashboard_write', { dashboard: 'door', files: files('Door', box(1) + TINY), asked: 'Say who is at the door' })).text)
  assert.match((await agent.use('dashboard_look', { dashboard: 'door', screen: 'kitchen' })).text, /"tiny words" is too small to read/)
  assert.ok((await agent.use('dashboard_write', { dashboard: 'door', files: files('Door', box(2)) })).isError, 'without the version that it started from')
  const second = versionIn((await agent.use('dashboard_write', { dashboard: 'door', version: first, files: files('Door', box(2)) })).text)
  const good = await agent.use('dashboard_look', { dashboard: 'door', screen: 'kitchen' })
  assert.match(good.text, /No mistakes found/)
  assert.deepEqual((await aplat.ask('screens'))[0].dashboards, [], 'nothing is on the screen before show')

  await agent.use('screen_show', { dashboard: 'door', screen: 'kitchen' })
  const glass = await screen.shows('what the agent made', hasBox(2))
  assert.ok(glass.equals(pixelsOf(good.picture!)), 'the agent saw exactly what is on the glass')
  const third = versionIn((await agent.use('dashboard_write', { dashboard: 'door', version: second, files: files('Door', box(3)) })).text)
  await agent.use('dashboard_go_back', { dashboard: 'door', version: third, to: first })
  assert.ok(screen.glass().equals(glass), 'what the agent writes stays off the screen')
  await agent.use('screen_show', { dashboard: 'door', screen: 'kitchen' })
  await screen.shows('the first version', hasBox(1))
})

/** It asks an app that is there and one that is not. */
const DINNER = `${box(1)}<script>
  aplat.follow('ha', 'states', { ids: ['light.lamp'] }, ({ answer }) => { if (answer) document.body.insertAdjacentHTML('beforeend', '${box(2)}') })
  aplat.follow('norish', 'list_groceries', {}, ({ answer }) => { if (answer) document.body.insertAdjacentHTML('beforeend', '${box(3)}') })
</script>`

test('the person sees at once that an agent is done, what they can choose, and what it needs', async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  await using aplat = await startAplat()
  await aplat.ask('connections/house', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
  const agent = await openAgent(aplat)
  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.sees('No screens yet')

  await browser.open('dashboards/by/you')
  await browser.sees('An agent is connected')
  await browser.press('Make a key for it')
  const key = await browser.run(`new Promise((done) => {
    const look = () => { const [, key] = document.body.innerText.match(/Bearer ([\\w-]+)/) ?? []; if (key) done(key); else setTimeout(look, 16) }
    look()
  })`)
  assert.equal((await fetch(aplat.at('mcp'), { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', headers: { ...ELSEWHERE, authorization: `Bearer ${key}` } })).status, 200, 'the words to copy have a key that works')

  const more = { connections: { ha: { actions: ['states'] }, norish: { actions: ['list_groceries'], required: true } }, choices: { stop: { ask: 'Your bus stop', example: 'Harbour' } } }
  await agent.use('dashboard_write', { dashboard: 'dinner', asked: 'What we eat', files: files('Dinner', DINNER, more) })
  await browser.sees('An agent is at work')
  await browser.sees('Writing the page')
  await agent.use('dashboard_done', { dashboard: 'dinner' })
  await browser.sees('An agent is done')
  await browser.press('Open Dinner')
  await browser.sees('It needs Norish')
  await browser.sees('Made-up data')
  await browser.press('Configure')
  await browser.sees('Your bus stop')
  await browser.sees('What we eat')
  assert.deepEqual(browser.errors(), [])
})
