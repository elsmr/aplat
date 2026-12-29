import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { cutOut, isWhite, openScreen } from './screen.ts'
import type { Picture } from './screen.ts'

/** The time on Home, that opens the page of the clock. */
const TIME = { x: 80, y: 80, width: 760, height: 320 }
const ON_TIME = [400, 220] as const

/** Not only another minute. */
const isMuchElse = (one: Picture, other: Picture) => one.reduce((count, byte, i) => count + Number(byte !== other[i]), 0) > one.length / 50

test('from a new Aplat, that the first browser gets without a code, to a dashboard that hears a finger', async () => {
  await using aplat = await startAplat({ isNew: true })
  await using browser = await openBrowser(aplat)

  await browser.open('')
  await browser.sees('This Aplat is new')
  await browser.press('Start')
  await browser.sees('Add your first screen')
  await aplat.startAgain()
  await using other = await openBrowser(aplat, 'other')
  await other.open('')
  await other.sees('Type it here to use Aplat')
  await other.comesIn()
  await other.sees('Add your first screen')
  await browser.open('')

  await browser.press('Add a screen')
  await browser.fill('Name', 'Kitchen')
  await browser.press('Add screen')
  await browser.sees('Waiting for Kitchen')
  const { given } = await aplat.ask('screens/kitchen/installer', {})
  using screen = openScreen(aplat, given)
  const hello = await screen.shows('a first page', (glass) => !isWhite(glass))

  await browser.press('Home')
  await browser.press('Show on Kitchen')
  await screen.shows('Home, that needs no app', (glass) => !glass.equals(hello) && !isWhite(cutOut(glass, TIME)))
  await browser.sees('On Kitchen now')

  const home = await screen.shows('Home at rest', (glass) => !isWhite(cutOut(glass, TIME)))
  await screen.tap(...ON_TIME)
  await screen.shows('the page of the clock', (glass) => isMuchElse(glass, home))

  await browser.press('Who has access')
  await browser.sees('This browser')
  await browser.press('Remove')
  await browser.sees('You use this browser now')
  await browser.press('Remove')
  await browser.sees('Type it here to use Aplat')
  await other.open('devices')
  await other.sees('This browser')
  assert.deepEqual([...browser.errors(), ...other.errors()], [])
})
