import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { pretendGit } from '../server/test/pretend-git.ts'
import { openAgent } from './agent.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen } from './screen.ts'

test('a dashboard goes to someone else by a repository, without what is private and only after a yes', async (t) => {
  const host = await pretendGit()
  t.after(host.stop)
  process.env.GIT_SSL_CAINFO = host.ca
  await using ours = await startAplat()
  await using theirs = await startAplat()
  using ourScreen = await addScreen(ours, 'Kitchen')
  using theirScreen = await addScreen(theirs, 'Hall')
  const save = (version: string | null, body: string) => ours.ask('dashboards/door', { version, files: files('Door', body) })

  const { version } = await save(null, `${box(2)}<!-- noor@home.test -->`)
  const agent = await openAgent(ours)
  const refused = await agent.use('share', { dashboard: 'door' })
  assert.match(refused.text, /There is no folder yet[^]*noor@home\.test/)
  await save(version, box(2))
  await ours.ask('screens/kitchen', { dashboard: 'door' })
  const glass = await ourScreen.shows('its own dashboard', hasBox(2))
  const [path] = (await agent.use('share', { dashboard: 'door' })).text.match(/shared\/folders\/door\.zip/)!
  writeFileSync(`${ours.folder}/door.zip`, Buffer.from(await (await ours.get(path)).arrayBuffer()))
  execFileSync('unzip', ['-q', 'door.zip', '-d', 'walls'], { cwd: ours.folder })
  const given = Object.fromEntries(readdirSync(`${ours.folder}/walls/door`).map((name) => [`door/${name}`, readFileSync(`${ours.folder}/walls/door/${name}`)]))
  const commit = host.commit('ada/walls', { ...given, LICENSE: 'MIT', 'week/dashboard.json': '{ "name": "Week" }', 'week/index.html': 'Week' })

  await using browser = await openBrowser(theirs)
  await browser.comesIn()
  await browser.sees('Screens')
  await browser.open('dashboards/by/others')
  await browser.fill('Its address', `${host.url}/ada/walls`)
  await browser.press('Look at it')
  await browser.sees('There are several in it')
  await browser.press('door')
  await browser.sees('If you say yes')
  await browser.sees(`folder door, as it was at ${commit.slice(0, 7)}`)
  host.commit('ada/walls', { 'door/dashboard.json': '{ "name": "Another" }', 'door/index.html': 'Another' })
  assert.deepEqual(await theirs.ask('dashboards'), [], 'nothing is saved before the yes')
  await browser.press('Yes, take it')
  await browser.press('Show on Hall')
  const same = await theirScreen.shows('the dashboard of someone else', hasBox(2))
  assert.ok(same.equals(glass), 'pixel for pixel what the other home has')
  assert.deepEqual(browser.errors(), [])
})
