import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { files } from './pages.ts'
import { addScreen } from './screen.ts'

test('someone reports a problem of a home where much goes wrong, and the log goes along only when they say so', async (t) => {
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
  await browser.fill('What went wrong?', 'The dentist is not on it')
  const issue = async () => Object.fromEntries(new URL(await browser.run(`[...document.querySelectorAll('a')].find(({ innerText }) => innerText === 'Open on GitHub').href`)).searchParams)
  const without = await issue()
  assert.equal(without.what, 'The dentist is not on it')
  assert.match(without.report, /\n- reterminal-e1003 1872x1404,.* a dashboard does not work\n[^]*\n- home-assistant: offline$/)
  assert.doesNotMatch(without.report, /noor|dentist|lamp|192\.168|127\.0\.0\.1/i)
  assert.equal(without.log, undefined, 'no log without a yes')
  await browser.press('Include logs')
  await browser.sees('Everybody can read an issue on GitHub')
  const { log } = await issue()
  assert.match(log, /noor: "dentist" .*192\.168\.0\.122/, 'as it was')
  assert.match(log, /house-of-noor: Home Assistant is offline/)
  assert.ok(!log.includes(TOKEN) && !/The code is/.test(log))
  assert.deepEqual(browser.errors(), [])
})
