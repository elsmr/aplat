import assert from 'node:assert/strict'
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
  await browser.press('Add')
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
