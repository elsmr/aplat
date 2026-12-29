import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen, isWhite } from './screen.ts'
import type { Picture } from './screen.ts'

/** Three pages of its own. */
const BOOK = `<div id="is"></div><script>
  const boxes = ${JSON.stringify([0, 1, 2].map(box))}
  const show = (at) => { document.querySelector('#is').innerHTML = boxes[at]; aplat.pages(3, at, show) }
  show(0)
</script>`
const SCENES = { film: ['light.lamp'], night: ['light.lamp', 'lock.front'] }

test('the buttons turn as they always did, until someone lets them start a scene or show a dashboard', async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  home.set('scene.film', 'x', { friendly_name: 'Film', entity_id: SCENES.film })
  home.set('scene.night', 'x', { friendly_name: 'Night', entity_id: SCENES.night })
  const started = () => home.heard.filter(({ type }) => type === 'call_service').map(({ domain, service, target }) => [domain, service, target])
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  /** The glass also has dots for where it is among all pages, which the page itself does not have. */
  const sees = (what: string, isIt: (glass: Picture) => boolean) => aplat.until(`the glass has ${what}`, () => isIt(screen.glass()))
  await aplat.ask('connections/house', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
  await aplat.ask('dashboards/book', { version: null, files: files('Book', BOOK) })
  await aplat.ask('dashboards/food', { version: null, files: files('Food', box(4)) })
  await aplat.ask('screens/kitchen', { dashboards: ['book', 'food'], dashboard: 'book' })
  await sees('the first page', hasBox(0))

  screen.press('right')
  screen.press('right')
  await sees('two pages further', hasBox(2))
  screen.press('right')
  await sees('the next dashboard', hasBox(4))
  screen.press('left')
  screen.press('left')
  await sees('two pages back', hasBox(1))
  const cleaned = aplat.lines()
  screen.press('green')
  await aplat.says(/kitchen: Cleaned/, cleaned)

  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.sees('Kitchen')
  await browser.open('screens/kitchen')
  await browser.press('Device')
  await browser.press('Clean the display')
  await browser.press('Show Food')
  await browser.sees('Saved')
  await browser.press('Previous dashboard')
  await browser.press('Start Film')
  await browser.sees('Saved')
  assert.deepEqual((await aplat.ask('screens'))[0].buttons, { left: { does: 'scene', from: 'house', id: 'scene.film', name: 'Film' }, right: { does: 'next' }, green: { does: 'dashboard', id: 'food' } })
  assert.deepEqual(await aplat.ask('scenes'), { house: [{ id: 'scene.film', name: 'Film' }] })
  const night = await aplat.get('api/screens/kitchen', { method: 'POST', body: JSON.stringify({ buttons: { right: { does: 'scene', from: 'house', id: 'scene.night', name: 'Night' } } }) })
  assert.deepEqual([night.status, /lock or an alarm/.test((await night.json()).problem)], [400, true])

  await aplat.startAgain()
  await aplat.until('the screen is back', () => screen.connections() === 2)
  await sees('a page', (glass) => !isWhite(glass))
  const from = aplat.lines()
  screen.press('left')
  screen.press('left')
  await aplat.says(/kitchen: Started "scene.film"/, from)
  assert.deepEqual(started(), [['scene', 'turn_on', { entity_id: 'scene.film' }]])
  screen.press('green')
  await sees('the dashboard of the button', hasBox(4))

  home.broken.add('call_service')
  screen.press('left')
  await aplat.says(/"scene.film" did not start: Home Assistant did not do it/)
  await sees('that it did not start', (glass) => !hasBox(4)(glass) && !isWhite(glass))
  screen.press('green')
  await sees('the dashboard again', hasBox(4))

  home.broken.clear()
  const again = aplat.lines()
  screen.press('left')
  await aplat.says(/kitchen: Started "scene.film"/, again)
  const before = started().length
  home.set('scene.film', 'x', { friendly_name: 'Film', entity_id: SCENES.night })
  assert.deepEqual(await aplat.ask('scenes'), { house: [] })
  await browser.open('screens/kitchen')
  await browser.press('Device')
  await browser.sees('Film is gone, so this does nothing')
  const gone = aplat.lines()
  screen.press('left')
  await aplat.says(/"scene.film" did not start: "house" has no scene/, gone)
  await sees('no message', hasBox(4))
  assert.equal(started().length, before)
  assert.deepEqual(browser.errors(), [])
})
