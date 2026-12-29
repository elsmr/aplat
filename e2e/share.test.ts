import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { openAgent } from './agent.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen } from './screen.ts'

test('a dashboard goes to someone else, without what is private and only after a yes', async () => {
  await using ours = await startAplat()
  await using theirs = await startAplat()
  using ourScreen = await addScreen(ours, 'Kitchen')
  using theirScreen = await addScreen(theirs, 'Hall')
  const save = (version: string | null, body: string) => ours.ask('dashboards/door', { version, files: files('Door', body) })

  const { version } = await save(null, `${box(2)}<!-- noor@home.test -->`)
  const agent = await openAgent(ours)
  const refused = await agent.use('share', { dashboard: 'door' })
  assert.match(refused.text, /There is no file yet[^]*noor@home\.test/)
  await save(version, box(2))
  await ours.ask('screens/kitchen', { dashboard: 'door' })
  const glass = await ourScreen.shows('its own dashboard', hasBox(2))
  const [path] = (await agent.use('share', { dashboard: 'door' })).text.match(/shared\/files\/door\.aplat/)!
  const file = `${theirs.folder}/door.aplat`
  writeFileSync(file, Buffer.from(await (await ours.get(path)).arrayBuffer()))

  await using browser = await openBrowser(theirs)
  await browser.comesIn()
  await browser.sees('Screens')
  await browser.open('dashboards/by/others')
  await browser.sees('Choose the file that you got')
  await browser.choose(file)
  await browser.press('Open it')
  await browser.sees('If you say yes')
  assert.deepEqual(await theirs.ask('dashboards'), [], 'nothing is saved before the yes')
  await browser.press('Yes, take it')
  await browser.press('Show on Hall')
  const same = await theirScreen.shows('the dashboard of someone else', hasBox(2))
  assert.ok(same.equals(glass), 'pixel for pixel what the other home has')
  assert.deepEqual(browser.errors(), [])
})
