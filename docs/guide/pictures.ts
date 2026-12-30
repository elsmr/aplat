/**
 * Makes the pictures of this guide again, from an Aplat of its own with a home that does not exist. In the root of the project:
 *
 *     node docs/guide/pictures.ts
 *
 * It needs the packages of `server/`, and the app built with `pnpm build` in `app/`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { pretendGit } from '../../packages/aplat-dashboard/test/pretend-git.ts'
import { startAplat } from '../../e2e/aplat.ts'
import { openAgent } from '../../e2e/agent.ts'
import { openBrowser } from '../../e2e/browser.ts'
import { openScreen } from '../../e2e/screen.ts'
import { TOKEN, pretendHome } from '../../server/test/pretend-home.ts'

/** Numbers of a home that nobody lives in. */
const [APLAT, HOME] = ['192.168.1.10:4180', '192.168.1.20:8123']
const WIDE = 1200
const WISH = 'Say below it how many days until our holiday'
/** What an agent could make of that. */
const withHoliday = readFileSync(new URL('../../kit/examples/month/index.html', import.meta.url), 'utf8')
  .replace('auto minmax(0, 1fr) / minmax(0, 1fr)', 'auto minmax(0, 1fr) auto / minmax(0, 1fr)')
  .replace("hasWeeks: choices.weeks === 'Yes' })}`", "hasWeeks: choices.weeks === 'Yes' })}\n    <h1>14 days until our holiday</h1>`")

const home = await pretendHome()
const others = await pretendGit()
process.env.GIT_SSL_CAINFO = others.ca
await using aplat = await startAplat({ isNew: true })
await using browser = await openBrowser(aplat, 'browser', { host: APLAT, given: ['--blink-settings=preferredColorScheme=1'] })
const { open, press, fill, sees, resize, run } = browser

/** What Aplat would say in that home: where it is, and where the page is that installs. The real answers are of the computer that makes the pictures. */
const inThatHome = () => run(`(() => {
  const real = window.fetch
  const known = { 'api/reach': { address: '${APLAT}', isProven: true, others: [] }, 'api/screens/kitchen/installer': { installer: 'https://example.com/', given: {} } }
  window.fetch = (what, how) => {
    const answer = known[String(what).split('?')[0]]
    return answer ? Promise.resolve(Response.json(answer)) : real(what, how)
  }
  window.open = () => window
})()`)
const settled = () => run(`(async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  await document.fonts.ready
  for (let i = 0; i < 100 && [...document.images].some((one) => !one.complete || !one.naturalWidth || one.src.startsWith('data:image/svg')); i++) await wait(100)
  document.activeElement?.blur()
  await wait(1500)
  scrollTo({ top: 0, behavior: 'instant' })
  await wait(300)
})()`)
const save = (name: string, picture: Buffer) => {
  writeFileSync(new URL(`pictures/${name}.png`, import.meta.url), picture)
  console.log(name)
}
const take = async (name: string, height = 760) => {
  await resize(WIDE, height)
  await settled()
  save(name, await browser.picture())
}
/** Only the screen that a page shows, with its housing. */
const takeScreen = async (name: string) => {
  await resize(1700, 1000)
  await settled()
  save(name, await browser.picture(await run(`(() => {
    const { x, y, width, height } = document.querySelector('canvas[aria-label="What it shows"]').closest('span.ring-1').getBoundingClientRect()
    return { x: Math.floor(x) - 1, y: Math.floor(y) - 1, width: Math.ceil(width) + 2, height: Math.ceil(height) + 2 }
  })()`)))
}

await open('')
await sees('This Aplat is new')
await take('new', 420)
await press('Start')
await sees('No screens yet')
await take('first-screen')
await inThatHome()
await press('Add a screen')
await fill('Name', 'Kitchen')
await take('which-screen')
await press('Connect')
await sees('Waiting for Kitchen')
await take('connect-screen')

const { given } = await aplat.ask('screens/kitchen/installer', {})
using screen = openScreen(aplat, given)
await screen.shows('a first page', () => true)
await aplat.ask('dashboards', { example: 'month' })
await aplat.ask('screens/kitchen', { dashboard: 'month' })
await open('dashboards/month')
await sees('On 1 screen')
await take('dashboard', 860)

await open('data/connect')
await sees('Connect an app')
await fill('Search apps', 'google')
await settled()
await press('Connect')
await fill('Whose calendar', 'Noor')
await take('calendar', 700)
await open('data/connect')
await fill('Search apps', 'home assistant')
await settled()
await press('Connect')
await fill('Where Home Assistant is', HOME)
await take('home-assistant', 700)
home.set('scene.film', 'unknown', { friendly_name: 'Film', entity_id: ['light.lamp'] })
await aplat.ask('connections/home-assistant', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
// Home follows more of it now, and until it does a question can get lost.
await settled()
await aplat.ask('screens/kitchen', { buttons: { left: { does: 'scene', from: 'home-assistant', id: 'scene.film', name: 'Film' } } })
await open('')
await sees('Kitchen')
await take('kitchen', 620)
await open('screens/kitchen')
await press('Schedule')
await press('Custom')
await sees('07:00')
await take('shows', 820)
await press('Device')
await take('buttons', 1000)
await aplat.ask('screens/kitchen', { turns: null })
await open('dashboards/home')
await press('Demo')
await take('home', 860)
await takeScreen('screen')

await open('dashboards/by/you')
await run(`document.execCommand = () => true`)
await press('Copy for your agent')
await sees('Copied')
await press('Close toast')
const agent = await openAgent(aplat, 'Claude Code')
await run(`new Promise((done) => {
  const look = () => {
    const key = [...document.querySelectorAll('b')].filter(({ textContent }) => /Bearer [\\w-]+/.test(textContent))
    for (const one of key) one.textContent = 'Authorization: Bearer your-key'
    if (key.length) done(0); else setTimeout(look, 50)
  }
  look()
})`)
await take('agent', 800)
await press('Make it on your computer')
await sees('See it while you work')
await take('computer', 1300)
const [{ version }] = await aplat.ask('dashboards/month/versions')
await agent.use('dashboard_write', { dashboard: 'month', version, files: { 'index.html': withHoliday }, asked: WISH })
await open('dashboards/month/configure')
await sees(WISH)
await take('configure')

await open('settings/backup')
await sees('Download a backup')
await take('copies', 500)
const example = new URL('../../kit/examples/glance/', import.meta.url)
others.commit('ada/walls', Object.fromEntries(['package.json', 'index.html'].map((name) => [name, readFileSync(new URL(name, example))])))
await open('dashboards/by/others')
await fill('Address of a repository', `${others.url}/ada/walls`)
await press('Look')
await sees('If you say yes')
await run(`(() => { for (const one of document.querySelectorAll('main a')) one.textContent = one.textContent.replace(/127[.]0[.]0[.]1:\\d+/, 'git.example.org') })()`)
await take('from-others', 820)
await home.stop()
others.stop()
