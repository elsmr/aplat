import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen } from './screen.ts'

const NAMES = ['Home', 'Month', 'Photo']

test('someone puts the dashboards of a screen in order, and lets them follow each other', async () => {
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  for (const [i, name] of NAMES.entries()) await aplat.ask(`dashboards/${name.toLowerCase()}`, { version: null, files: files(name, box(i)) })
  await aplat.ask('screens/kitchen', { dashboard: 'home' })
  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.press('Kitchen')
  await browser.press('Add')
  await browser.press('Month')
  await browser.sees('Cycle dashboards')
  await browser.press('Add')
  await browser.press('Photo')

  /** Drags the handle of one line to the middle of another, or a little further. */
  const drag = (name: string, to: string) => browser.run(`(async () => {
    const handle = (name) => document.querySelector('[aria-label^="Move ' + name + '"]')
    const drawn = () => new Promise((done) => setTimeout(done, 16))
    while (!handle(${JSON.stringify(name)}) || !handle(${JSON.stringify(to)})) await drawn()
    const { top, height } = handle(${JSON.stringify(to)}).closest('li').getBoundingClientRect()
    const say = (type, on, clientY) => on.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientY }))
    say('pointerdown', handle(${JSON.stringify(name)}), 0)
    for (const part of [0.4, 0.6]) { say('pointermove', window, top + height * part); await drawn() }
    say('pointerup', window, 0)
  })()`)
  const lines = () => browser.run(`[...document.querySelectorAll('[aria-label="On Kitchen"] a')].map((one) => one.innerText).join(' ')`)
  await drag('Home', 'Photo')
  assert.equal(await lines(), 'Month Photo Home')
  await browser.run(`document.querySelector('[aria-label^="Move Home"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); new Promise((done) => setTimeout(done, 16))`)
  assert.equal(await lines(), 'Month Home Photo')
  await browser.press('Schedule')
  await browser.sees('Next dashboard every')
  await browser.open('screens/kitchen')
  await browser.sees('Next dashboard every')
  const [{ dashboards, turns }] = await aplat.ask('screens')
  assert.deepEqual([dashboards, turns], [['month', 'home', 'photo'], { every: 20, unit: 'minutes' }])

  await browser.press('Custom')
  /** The start of the last block, a quarter of an hour later for each press. */
  const later = (name: string, times: number) => browser.run(`(async () => {
    for (let i = 0; i < ${times}; i++) {
      document.querySelector('[role=slider][aria-label="${name} from"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      await new Promise((done) => setTimeout(done, 16))
    }
  })()`)
  await browser.sees('17:30')
  await later('Photo', 3)
  await browser.sees('18:15')
  await browser.press('Sunday')
  await browser.sees('On other days')
  const planned = async () => (await aplat.ask('screens'))[0].turns
  // The server says nothing when it keeps a plan, so "until" would not look again.
  for (let i = 0; i < 200 && (await planned())?.plans?.[0].on.length !== 6; i++) await wait(16)
  await browser.open('screens/kitchen')
  await browser.sees('18:15')
  assert.deepEqual(await planned(), {
    plans: [{ on: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], blocks: [{ at: '00:00', dashboard: 'month' }, { at: '07:00', dashboard: 'month' }, { at: '12:15', dashboard: 'home' }, { at: '18:15', dashboard: 'photo' }] }], other: null,
  })
  await browser.press('Manual')
  await browser.press('Device')
  await browser.press('Every day')
  await browser.press('Never')
  await browser.sees('Saved')
  const [{ turns: none, deepClean }] = await aplat.ask('screens')
  assert.deepEqual([none, deepClean], [null, false])
  await browser.press('What it shows')

  await browser.press('Show now, Photo')
  await aplat.until('the glass has the one that someone chose', () => hasBox(2)(screen.glass()))
  await browser.press('Take off, Photo')
  await aplat.until('the glass has another one', () => hasBox(0)(screen.glass()) || hasBox(1)(screen.glass()))
  assert.deepEqual(browser.errors(), [])
})
