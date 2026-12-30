import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { openAgent } from './agent.ts'
import { ELSEWHERE, startAplat } from './aplat.ts'
import type { Aplat } from './aplat.ts'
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

const PLANS = [{ on: ['mon', 'fri'], blocks: [{ at: '07:00', dashboard: 'morning' }, { at: '18:00', dashboard: 'evening' }] }]
test('an agent plans a screen, copies a dashboard and chooses for it, as the person could in the app', async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  await using aplat = await startAplat()
  await aplat.ask('connections/house', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
  await aplat.ask('things', { mayChange: true })
  using screen = await addScreen(aplat, 'Kitchen')
  const agent = await openAgent(aplat)
  const about = { things: { lamp: { kind: 'light', can: ['switch'], ask: 'The lamp' } }, choices: { hours: { ask: 'Time', of: ['24 hours', '12 hours'] } } }
  await agent.use('dashboard_write', { dashboard: 'morning', files: files('Morning', box(1), about) })
  assert.match((await agent.use('dashboard_configure', { dashboard: 'morning' })).text, /"asks":"The lamp","now":null,"fits":\[\{"connection":"house","id":"light\.lamp"/)
  assert.match((await agent.use('dashboard_configure', { dashboard: 'morning', choices: { hours: 'never' } })).text, /must be one of: 24 hours, 12 hours/)
  assert.match((await agent.use('dashboard_configure', { dashboard: 'morning', choices: { hours: '12 hours' }, things: { lamp: { connection: 'house', id: 'light.lamp' } } })).text, /"hours":"12 hours"[^]*"now":\{"connection":"house","id":"light\.lamp"/)
  assert.match((await agent.use('dashboard_copy', { dashboard: 'morning', name: 'Evening' })).text, /It is "evening"/)
  assert.match((await agent.use('dashboard_configure', { dashboard: 'evening' })).text, /"hours":"12 hours"[^]*"now":\{"connection":"house","id":"light\.lamp"/)

  await agent.use('screen_show', { dashboard: 'morning', screen: 'kitchen' })
  assert.match((await agent.use('screen_schedule', { screen: 'kitchen', order: ['evening', 'morning'], plans: PLANS, other: 'morning' })).text, /in this order: evening, morning\.\nWhat comes when: \{"plans":\[\{"on":\["mon","fri"\]/)
  assert.deepEqual((await aplat.ask('screens'))[0].turns, { plans: PLANS, other: 'morning' })
  assert.match((await agent.use('screen_schedule', { screen: 'kitchen', every: 2000 })).text, /from 1 to 1440 minutes/)
  assert.match((await agent.use('screen_remove', { screen: 'kitchen', dashboard: 'evening' })).text, /in this order: morning\./)
  await screen.shows('the one that is left', hasBox(1))
  const { picture } = await agent.use('screen_picture', { screen: 'kitchen' })
  assert.ok(pixelsOf(picture!).equals(screen.glass()))
  assert.match((await agent.use('dashboard_delete', { dashboard: 'morning' })).text, /is gone, also from kitchen/)
  assert.ok((await agent.use('dashboard_delete', { dashboard: '../connections/house' })).isError)
  assert.deepEqual((await aplat.ask('dashboards')).map(({ id }: { id: string }) => id), ['evening'])

  await aplat.ask('things', { mayChange: false })
  assert.match((await agent.use('dashboard_configure', { dashboard: 'evening', things: { lamp: { connection: 'house', id: 'light.lamp' } } })).text, /Only the person can switch it on/)
})

const comesInWith = async (aplat: Aplat, words: string) => {
  const [, key] = words.match(/Bearer ([\w-]+)/) ?? []
  return (await fetch(aplat.at('mcp'), { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', headers: { ...ELSEWHERE, ...(key && { authorization: `Bearer ${key}` }) } })).status
}
test('what someone copies at localhost lets an agent in too, because through Docker that is another computer', async () => {
  await using aplat = await startAplat()
  await using browser = await openBrowser(aplat, 'browser', { host: `localhost:${aplat.port}` })
  await browser.open('dashboards/by/you')
  await browser.run(`navigator.clipboard.writeText = async (text) => { window.copied = text }`)
  await browser.press('Copy for your agent')
  await browser.sees('Copied')
  assert.equal(await comesInWith(aplat, await browser.run('copied')), 200)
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
  // Not the clipboard of who runs this. The old way of copying takes what is selected.
  await browser.run(`document.execCommand = () => { window.copied = document.activeElement.value; return true }`)
  await browser.press('Copy for your agent')
  await browser.sees('Copied')
  const copied: string = await browser.run('copied')
  assert.doesNotMatch(copied, /aplat skills/)
  assert.equal(await comesInWith(aplat, copied), 200)
  await browser.run(`document.execCommand = () => false`)
  await browser.press('Copy for your agent')
  await browser.sees('Your browser did not copy it')
  assert.equal((await aplat.ask('devices')).filter(({ name }: { name: string }) => name === 'Coding agent').length, 1, 'a second press makes no second key')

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

  for (const [page, command] of [['dashboards/dinner/build', 'npx @elsmr/aplat dashboard get dinner'], ['dashboards/by/you', 'pnpm create @elsmr/aplat my-dashboard']]) {
    await browser.open(page)
    await browser.press('Make it on your computer')
    await browser.sees(command)
  }
  assert.deepEqual(browser.errors(), [])
})
