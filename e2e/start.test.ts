import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { cutOut, isWhite, openScreen } from './screen.ts'

/** The first step of the example, with the button "Next step". */
const STEP = { x: 80, y: 260, width: 1712, height: 240 }
const NEXT = [1550, 380] as const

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
  await other.sees('Then type its code once')
  await other.comesIn()
  await other.sees('No screens yet')
  await browser.open('')

  await browser.press('Add a screen')
  await browser.fill('Name', 'Kitchen')
  await browser.press('Add')
  await browser.sees('Waiting for Kitchen')
  const { given } = await aplat.ask('screens/kitchen/installer', {})
  using screen = openScreen(aplat, given)
  const hello = await screen.shows('a first page', (glass) => !isWhite(glass))

  await browser.press('Dashboards')
  await browser.press('Install')
  await browser.press('Install, Dinner in time')
  await browser.press('Show on Kitchen')
  const dinner = await screen.shows('the example', (glass) => !glass.equals(hello) && !isWhite(cutOut(glass, STEP)))
  await browser.sees('On Kitchen now')

  await screen.tap(...NEXT)
  await screen.shows('the next step', (glass) => !cutOut(glass, STEP).equals(cutOut(dinner, STEP)))

  await browser.press('Settings')
  await browser.press('Access')
  await browser.sees('This browser')
  await browser.press('Remove')
  await browser.sees('You use this browser now')
  await browser.press('Remove')
  await browser.sees('Then type its code once')
  await other.open('devices')
  await other.sees('This browser')
  await other.open('settings/about')
  await other.sees('Built by yourself')
  assert.deepEqual([...browser.errors(), ...other.errors()], [])
})
