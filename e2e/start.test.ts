import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { cutOut, isWhite, openScreen } from './screen.ts'

/** The first step of the example, with the button "Next step". */
const STEP = { x: 80, y: 260, width: 1712, height: 240 }
const NEXT = [1550, 380] as const

test('from an empty folder to a dashboard that hears a finger', async () => {
  await using aplat = await startAplat()
  await using browser = await openBrowser(aplat)

  await browser.open()
  await browser.sees('Is this your Aplat?')
  await browser.press('Show me a code')
  const [, code] = await aplat.says(/The code is ([A-Z]{4}-[A-Z]{4})/)
  await browser.fill('Code', code)
  await browser.press('Open')
  await browser.sees('Add your first screen')

  await browser.press('Add a screen')
  await browser.fill('Name', 'Kitchen')
  await browser.press('Add screen')
  await browser.sees('Waiting for Kitchen')
  const { given } = await aplat.ask('screens/kitchen/installer', {})
  using screen = openScreen(aplat, given)
  const hello = await screen.shows('a first page', (glass) => !isWhite(glass))

  await browser.press('Dinner in time')
  await browser.press('Show on Kitchen')
  const dinner = await screen.shows('the example', (glass) => !glass.equals(hello) && !isWhite(cutOut(glass, STEP)))
  await browser.sees('On Kitchen now')

  await screen.tap(...NEXT)
  await screen.shows('the next step', (glass) => !cutOut(glass, STEP).equals(cutOut(dinner, STEP)))
  assert.deepEqual(browser.errors(), [])
})
