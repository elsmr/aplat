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

test('a card is as high before its picture is there as after, and says until then that it loads', async () => {
  await using aplat = await startAplat()
  await aplat.ask('dashboards', { example: 'month' })
  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.run(`(() => {
    const real = fetch
    const held = new Promise((resolve) => { globalThis.letGo = resolve })
    globalThis.fetch = async (address, options) => { if (String(address).startsWith('drawings/')) await held; return real(address, options) }
  })()`)
  await browser.press('Dashboards')
  await browser.sees('Month')
  const card = (isThere: boolean) => browser.run(`new Promise((done, fail) => {
    const end = performance.now() + 15_000
    const look = () => {
      const picture = document.querySelector('[aria-label="Dashboards"] li img')
      if (picture?.complete && picture.src.startsWith('data:image/png') === ${isThere}) return done({ height: picture.getBoundingClientRect().height, isLoading: picture.matches('.loading-paper') })
      if (performance.now() > end) return fail(new Error('No such picture: ' + picture?.src.slice(0, 60)))
      setTimeout(look, 16)
    }
    look()
  })`)
  const before = await card(false)
  await browser.run('letGo()')
  const after = await card(true)
  assert.deepEqual([before, after], [{ height: after.height, isLoading: true }, { height: after.height, isLoading: false }])
  assert.deepEqual(browser.errors(), [])
})

test('an error stays while the page tries again by itself, and goes when Aplat answers', async () => {
  await using aplat = await startAplat()
  await aplat.ask('dashboards', { example: 'month' })
  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.open('settings/appearance')
  await browser.sees('Appearance')
  await browser.run(`(() => {
    const real = fetch
    globalThis.isAway = true
    globalThis.fetch = (address, options) => (isAway && String(address).startsWith('api/') ? Promise.reject(new Error()) : real(address, options))
  })()`)
  await browser.press('Data')
  await browser.sees('Could not load apps')
  const lost = await browser.run(`new Promise((done) => {
    const end = performance.now() + 6000
    const look = () => (!document.body.innerText.includes('Could not load apps') ? done(true) : performance.now() > end ? done(false) : setTimeout(look, 16))
    look()
  })`)
  assert.equal(lost, false)
  await browser.run('isAway = false')
  await browser.sees('Nothing is connected yet')
})
