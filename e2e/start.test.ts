import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { cutOut, isWhite, openScreen } from './screen.ts'

/** Of Home, where it greets, and its button "Apps". */
const GREETING = { x: 80, y: 660, width: 800, height: 160 }
const APPS = [1348, 1200] as const

test('from a new Aplat, that the first browser gets without a code, to a dashboard that hears a finger', async () => {
  await using aplat = await startAplat({ isNew: true })
  await using browser = await openBrowser(aplat)

  await browser.open('')
  await browser.sees('This Aplat is new')
  await browser.press('Start')
  await browser.sees('No screens yet')
  await aplat.startAgain()
  await using other = await openBrowser(aplat, 'other')
  await other.open('')
  await other.sees('Type it here to use Aplat')
  await other.comesIn()
  await other.sees('No screens yet')
  await browser.open('')

  await browser.press('Add a screen')
  await browser.fill('Name', 'Kitchen')
  await browser.press('Connect')
  await browser.sees('Waiting for Kitchen')
  const { given } = await aplat.ask('screens/kitchen/installer', {})
  using screen = openScreen(aplat, given)
  const home = await screen.shows('Home, that nobody chose', (glass) => !isWhite(cutOut(glass, GREETING)))
  await browser.sees('Connected')
  await screen.tap(...APPS)
  await screen.shows('its next page', (glass) => !cutOut(glass, GREETING).equals(cutOut(home, GREETING)))

  await browser.press('Dashboards')
  await browser.press('Install')
  await browser.press('Install, Month')
  await browser.press('Not on a screen')
  await browser.press('Show on Kitchen')
  await browser.sees('Month is on Kitchen')
  assert.equal((await aplat.ask('screens'))[0].dashboard, 'month')

  await browser.press('Settings')
  await browser.press('Access')
  await browser.sees('This browser')
  await browser.press('Remove')
  await browser.sees('You use this browser now')
  await browser.press('Remove')
  await browser.sees('Type it here to use Aplat')
  await other.open('devices')
  await other.sees('This browser')
  await other.open('settings/about')
  await other.sees('Built by yourself')
  assert.deepEqual([...browser.errors(), ...other.errors()], [])
})

/** Asks its opener as the real one does, and tells the test what it got. */
const INSTALLER = `<script>
addEventListener('message', ({ data }) => fetch('/', { method: 'POST', body: JSON.stringify(data) }))
opener.postMessage({ aplat: 'installer' }, '*')
</script>`
test('one press adds the screen and opens the installer, which gets its key, and without the installer the page of the screen has a way on', async () => {
  let got: readonly any[] = []
  await using installer = createServer(async (request, response) => {
    if (request.method === 'POST') {
      got = [...got, JSON.parse(Buffer.concat(await request.toArray()).toString())]
      aplat.news.tell()
    }
    response.setHeader('content-type', 'text/html').end(INSTALLER)
  })
  await new Promise<void>((done) => { installer.listen(0, '127.0.0.1', done) })
  await using aplat = await startAplat({ installer: `http://127.0.0.1:${(installer.address() as AddressInfo).port}/` })
  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  const add = async (name: string, isProven: boolean, before = '') => {
    await browser.open('')
    // Which numbers this computer has at home is not what this is about.
    await browser.run(`(() => { const real = fetch; window.fetch = (what, how) => (String(what).startsWith('api/reach') ? Promise.resolve(Response.json({ address: '192.168.1.10:4180', isProven: ${isProven}, others: [] })) : real(what, how)); ${before} })()`)
    await browser.press('Add a screen')
    await browser.sees('Another screen')
    await browser.fill('Name', name)
    await browser.press('Connect')
    await browser.sees(`Waiting for ${name}`)
  }

  await add('Kitchen', true)
  await aplat.until('the installer has the key', () => got.length === 1)
  const { given } = await aplat.ask('screens/kitchen/installer', {})
  assert.deepEqual(got, [{ aplat: 'screen', ...given, server: '192.168.1.10:4180' }])

  await add('Hall', true, 'window.open = () => null')
  await browser.sees('Your browser did not open the page that installs')
  await add('Attic', false)
  await browser.sees('Aplat did not find itself at 192.168.1.10:4180')
  assert.equal(got.length, 1, 'a screen gets no address that nobody proved')
  await browser.press('Install')
  await aplat.until('the installer has the next key', () => got.length === 2)
  assert.equal(got[1].id, 'attic')
  assert.deepEqual(browser.errors(), [])
})

test('a release sends people to the public installer, and an Aplat that somebody built does not', async () => {
  const opens = async (version: string) => {
    process.env.APLAT_VERSION = version
    await using aplat = await startAplat({ asksForVersions: false })
    const { id } = await aplat.ask('screens', { name: 'Kitchen', model: 'reterminal-e1003' })
    return (await aplat.ask(`screens/${id}/installer`, {})).installer
  }
  assert.equal(await opens('1.4.0'), 'https://aplat.elsmr.dev/install/')
  assert.doesNotMatch(String(await opens('dev')), /elsmr/)
})
