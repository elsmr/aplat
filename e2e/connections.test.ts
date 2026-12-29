import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen } from './screen.ts'

/** Which of two homes answers a call, 2 for a call that is refused, and 3 beside it when the thing is there. */
const PAGE = `<div id="call"></div><div id="thing"></div><script>
  const boxes = ${JSON.stringify([0, 1, 2, 3].map(box))}
  const show = (id, html) => { document.querySelector(id).innerHTML = html }
  aplat.call('ha', 'states', { ids: ['light.lamp'] }).then(([lamp]) => show('#call', boxes[lamp.state === 'on' ? 0 : 1]), () => show('#call', boxes[2]))
  home.listen(({ things }) => show('#thing', things.lamp ? boxes[3] : ''))
</script>`

test('a dashboard gets the home that was chosen for it, and with none nothing, by a call or as a thing', async (t) => {
  const [house, cabin] = [await pretendHome(), await pretendHome()]
  t.after(house.stop)
  t.after(cabin.stop)
  cabin.set('light.lamp', 'off', { friendly_name: 'Lamp' })
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  await aplat.ask('connections/house', { kind: 'home-assistant', fields: { url: house.url, token: TOKEN } })
  await aplat.ask('dashboards/lamps', { version: null, files: files('Lamps', PAGE, { things: { lamp: { kind: 'light', can: [], optional: true } }, connections: { ha: { actions: ['states'] } } }) })
  await aplat.ask('dashboards/lamps/need', { need: 'lamp', from: 'house', thing: 'light.lamp' })
  await aplat.ask('screens/kitchen', { dashboard: 'lamps' })
  await screen.shows('the first home, as nobody chose', hasBox(0, 3))

  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.open('data')
  await browser.sees('Used by Lamps')
  await browser.press('Connect')
  await browser.press('Connect another, Home Assistant')
  await browser.fill('What you call it', 'Cabin')
  await browser.fill('Where Home Assistant is', cabin.url)
  await browser.fill('Token', TOKEN)
  await browser.run(`document.querySelector('main form').requestSubmit()`)
  await browser.sees('Cabin')
  await browser.sees('Not used yet')
  await browser.open('dashboards/lamps/configure')
  await browser.press('Home Assistant')
  await browser.press('Cabin')
  await screen.shows('the other home, without the thing of the first', hasBox(1))
  await browser.press('Cabin')
  await browser.press('Do not use')
  await screen.shows('that it is refused, and no thing', hasBox(2))
  await aplat.ask('dashboards/lamps/connections', { ha: 'house' })
  await screen.shows('the first home again', hasBox(0, 3))
  await browser.open('data')
  await browser.press('More about Home Assistant')
  await browser.press('Disconnect')
  await browser.sees('Lamps gets nothing from it then.')
  await browser.press('Disconnect')
  await screen.shows('nothing, and never the other home by itself', hasBox(2))
  assert.deepEqual((await aplat.ask('connections')).connections.map(({ title }: { title: string }) => title), ['Cabin'])
  assert.deepEqual(browser.errors(), [])
})
