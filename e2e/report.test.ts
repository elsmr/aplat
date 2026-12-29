import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { files } from './pages.ts'
import { addScreen } from './screen.ts'

test('someone makes a report of a home where much goes wrong, and it says what but not whose', async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  await using aplat = await startAplat()
  using _ = await addScreen(aplat, 'Noor')
  await aplat.ask('connections/house-of-noor', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
  await aplat.ask('dashboards/dentist', { version: null, files: files('Dentist at noon', '<script>throw new Error("Noor at 192.168.0.122")</script>', { things: { lamp: { kind: 'light', required: true } } }) })
  await aplat.ask('dashboards/dentist/need', { need: 'lamp', from: 'house-of-noor', thing: 'light.lamp' })
  await aplat.ask('screens/noor', { dashboard: 'dentist' })
  await aplat.says(/noor: "dentist" .*192\.168\.0\.122/)
  await home.stop()
  await aplat.says(/house-of-noor: Home Assistant is offline/)

  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.press('Make a report')
  await browser.sees('A report of Aplat')
  await browser.sees('Home Assistant is offline')
  const { text } = await aplat.ask('report')
  assert.match(text, /\n {2}1: reterminal-e1003, 1872 by 1404,.* shows dashboard 1 of 1, dashboard 1: .+\n/)
  assert.match(text, /\nConnections\n {2}1: home-assistant, ha, away, since /)
  assert.match(text, / ago, connection 1: Home Assistant is offline: /)
  assert.match(text, / ago, screen 1: "…" does not work\. …\n/)
  assert.doesNotMatch(text, /noor|dentist|lamp|192\.168|127\.0\.0\.1|made-up|localhost/i)
  assert.ok(!text.includes(String(home.port)) && !text.includes(TOKEN) && !text.includes(aplat.folder))
  assert.deepEqual(browser.errors(), [])
})
