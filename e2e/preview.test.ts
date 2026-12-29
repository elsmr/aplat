import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { files } from './pages.ts'

/** The whole glass is black while the first lamp is on, and a press switches it. */
const LAMP = `<script>
  let lamp
  home.listen(({ things }) => { lamp = Object.entries(things)[0]; document.body.style.background = lamp?.[1].isOn ? '#000' : '#fff' })
  addEventListener('click', () => home.act(lamp[0], 'switch', !lamp[1].isOn))
</script>`

test('a press on the preview happens in Live, and in Demo only there', async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  await using aplat = await startAplat()
  await aplat.ask('connections/house', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
  await aplat.ask('things', { mayChange: true })
  await aplat.ask('dashboards/lamp', { version: null, files: files('Lamp', LAMP, { things: { lights: { kind: 'light', can: ['switch'], many: true } } }) })
  const orders = () => home.heard.filter(({ type }) => type === 'call_service').map(({ service, target }) => [service, target])

  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.open('dashboards/lamp')
  await browser.sees('Your real data')
  /** Waits until the middle of the glass is black, or white, and gives where that is. */
  const glassIs = (colour: 'black' | 'white') => browser.run(`new Promise((done, fail) => {
    const end = performance.now() + 15_000
    const look = async () => {
      const glass = document.querySelector('canvas[aria-label="What it shows"]')
      const { opacity } = glass ? getComputedStyle(glass.parentElement.parentElement) : {}
      const [light] = glass?.getContext('2d').getImageData(glass.width / 2, glass.height / 2, 1, 1).data ?? []
      const { x, y, width, height } = glass?.getBoundingClientRect() ?? {}
      if (opacity === '1' && (light < 100 ? 'black' : 'white') === '${colour}') return done({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) })
      if (performance.now() > end) return fail(new Error('The glass is not ${colour}: ' + document.body.innerText))
      setTimeout(look, 30)
    }
    look()
  })`)

  await browser.pressAt(await glassIs('black'))
  while (!orders().length) await browser.run('new Promise((done) => setTimeout(done, 20))')
  assert.deepEqual(orders(), [['turn_off', { entity_id: 'light.lamp' }]])
  home.set('light.lamp', 'off')
  await glassIs('white')
  await browser.press('Demo')
  await browser.sees('Made-up data')
  await browser.pressAt(await glassIs('white'))
  await browser.pressAt(await glassIs('black'))
  await glassIs('white')
  assert.equal(orders().length, 1, 'the real home hears nothing of Demo')
  assert.deepEqual(browser.errors(), [])
})
