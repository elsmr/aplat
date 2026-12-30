import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entriesOf } from '@elsmr/aplat-dashboard/zip'
import { pretendGit } from '../packages/aplat-dashboard/test/pretend-git.ts'
import { openAgent } from './agent.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen } from './screen.ts'

test('a dashboard goes to someone else by a repository, only after a yes, and later an update by a press', async (t) => {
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
  assert.match((await agent.use('dashboard_share', { dashboard: 'door' })).text, /noor@home\.test \(a mail address\)/)
  await save(version, box(2))
  await ours.ask('screens/kitchen', { dashboard: 'door' })
  const glass = await ourScreen.shows('its own dashboard', hasBox(2))
  const [path] = (await agent.use('dashboard_share', { dashboard: 'door' })).text.match(/shared\/door\.zip/)!
  const zip = Buffer.from(await (await ours.get(path)).arrayBuffer())
  const given = Object.fromEntries(entriesOf(zip).map(({ path, read }) => [path, read(1e6)]))
  const week = Object.fromEntries(Object.entries(files('Week', box(4))).map(([path, text]) => [`week/${path}`, text]))
  host.commit('ada/walls', { ...given, ...week, LICENSE: 'MIT' }, { tag: 'v1.0.0' })

  await using browser = await openBrowser(theirs)
  await browser.comesIn()
  await browser.sees('Screens')
  await browser.open('dashboards/by/others')
  await browser.fill('Address of a repository', `${host.url}/ada/walls`)
  await browser.press('Look')
  await browser.press('Look, Door')
  await browser.sees('If you say yes')
  await browser.sees('folder door, v1.0.0')
  host.commit('ada/walls', { ...week, 'door/package.json': given['door/package.json'], 'door/index.html': files('Door', box(5))['index.html'] }, { tag: 'v1.1.0' })
  assert.deepEqual(await theirs.ask('dashboards'), [], 'nothing is saved before the yes')
  await browser.press('Yes, install it')
  await browser.press('Not on a screen')
  await browser.press('Show on Hall')
  const same = await theirScreen.shows('the dashboard of someone else', hasBox(2))
  assert.ok(same.equals(glass), 'pixel for pixel what the other home has')

  const mine = async () => (await theirs.ask('dashboards')).find(({ id }: { id: string }) => id === 'door')
  assert.partialDeepStrictEqual(await mine(), { madeBy: 'others', release: 'v1.0.0' })
  await browser.press('Configure')
  await browser.press('v1.0.0')
  await browser.press('v1.1.0, newest')
  await browser.sees('Door is another version now')
  await theirScreen.shows('the newer version', hasBox(5))
  assert.partialDeepStrictEqual(await mine(), { release: 'v1.1.0', from: { folder: 'door' } })
  await theirs.ask('dashboards', { copy: 'door', name: 'My door' })
  assert.partialDeepStrictEqual((await theirs.ask('dashboards')).find(({ id }: { id: string }) => id === 'my-door'), { name: 'My door', from: null })
  assert.deepEqual(Object.keys(JSON.parse(theirs.read('screens.json.granted'))).toSorted(), ['door', 'my-door'], 'a copy is no way around the yes')
  await ours.ask('dashboards', { copy: 'door' })
  assert.partialDeepStrictEqual((await ours.ask('dashboards')).find(({ id }: { id: string }) => id === 'door-2'), { madeBy: 'you' })
  assert.deepEqual(browser.errors(), [])
})
