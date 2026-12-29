import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen, isWhite } from './screen.ts'

test('a broken version does not replace a good one, and every older one can come back', async () => {
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  const save = async (version: string | null, body: string) => (await aplat.ask('dashboards/door', { version, files: files('Door', body) })).version as string
  const troubles = async () => (await aplat.ask('screens'))[0].troubles

  const first = await save(null, box(1))
  await aplat.ask('screens/kitchen', { dashboard: 'door' })
  await screen.shows('the first version', hasBox(1))
  const second = await save(first, box(2))
  const good = await screen.shows('the second by itself', hasBox(2))

  const late = await aplat.get('api/dashboards/door', { method: 'POST', body: JSON.stringify({ version: first, files: files('Door', box(5)) }) })
  assert.equal(late.status, 409, 'a save that did not see the newest version')
  const broken = await save(second, `${box(3)}<script>nothing.here</script>`)
  await aplat.says(/The new version of "door" does not work, so the one before stays\. .*nothing is not defined/)
  await aplat.until('the glass says so above the good one', () => hasBox(2)(screen.glass()) && !screen.glass().equals(good))
  assert.match((await troubles()).door, /nothing is not defined/)

  const fourth = await save(broken, box(4))
  await screen.shows('the repaired one, without a sign', hasBox(4))
  assert.deepEqual(await troubles(), {})
  await aplat.ask('dashboards/door/back', { version: fourth, to: first })
  await screen.shows('the first version again', hasBox(1))
  assert.equal((await aplat.ask('dashboards/door/versions')).length, 5)

  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.sees('Screens')
  await browser.open('dashboards/door')
  await browser.press('More')
  await browser.press('Delete')
  await browser.sees('Its versions stay')
  await browser.press('Delete')
  await screen.shows('a page without a dashboard', (glass) => !hasBox(1)(glass) && !isWhite(glass))
  await browser.press('Undo')
  await screen.shows('what it had', hasBox(1))
  assert.deepEqual(browser.errors(), [])
})
