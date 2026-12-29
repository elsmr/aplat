import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { ELSEWHERE, startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen, openScreen } from './screen.ts'

/** Made up, and nobody is there. */
const HOUSE = { kind: 'home-assistant', access: 'screens.json.house.secret' }
const ACCESS = { url: 'http://127.0.0.1:9', token: 'made-up-token' }
const COPY = 'aplat.copy'

/** What someone sees of an Aplat, without what changes by itself. */
const allOf = async (aplat: Awaited<ReturnType<typeof startAplat>>) => {
  const { connections } = await aplat.ask('connections')
  return {
    screens: (await aplat.ask('screens')).map(({ id, name, dashboards }: any) => ({ id, name, dashboards })),
    versions: await aplat.ask('dashboards/count/versions'),
    connections: connections.map(({ name, kind, fields }: any) => ({ name, kind, fields })),
  }
}

test('a copy of one Aplat makes a new one the same, and the browser that brought it stays in', async () => {
  // As in the image, where Docker starts it again.
  process.env.APLAT_CONTAINER = 'yes'
  await using first = await startAplat({ connections: { house: HOUSE } })
  writeFileSync(`${first.folder}/${HOUSE.access}`, JSON.stringify(ACCESS))
  await first.startAgain()
  const { given } = await (async () => {
    using screen = await addScreen(first, 'Kitchen')
    const { version } = await first.ask('dashboards/count', { version: null, files: files('Count', box(0)) })
    await first.ask('screens/kitchen', { dashboard: 'count' })
    await screen.shows('the first version', hasBox(0))
    await first.ask('dashboards/count', { version, files: files('Count', box(2)) })
    await screen.shows('the second version', hasBox(2))
    return first.ask('screens/kitchen/installer', {})
  })()
  const { key } = await first.ask('devices', { name: 'An agent' })
  const before = await allOf(first)
  assert.equal((await fetch(first.at('api/copy'), { headers: { ...ELSEWHERE, authorization: `Bearer ${key}` } })).status, 401, 'an agent gets no copy')

  await using second = await startAplat({ isNew: true })
  const copy = `${second.folder}/${COPY}`
  writeFileSync(copy, Buffer.from(await (await first.get('api/copy')).arrayBuffer()))
  await first.stop()
  await using browser = await openBrowser(second)
  await browser.open('')
  await browser.press('Start')
  await browser.press('Settings')
  await browser.press('Backup and restore')
  await browser.sees('Stop that one first')
  await browser.choose(copy)
  await browser.press('Restore')
  await browser.sees('takes the place of everything')
  await browser.press('Restore')
  await browser.sees('Aplat starts again with the backup')
  await second.until('it ended by itself', () => fetch(second.at('')).then(() => false, () => true))
  await second.startAgain()
  await browser.sees('Set up Kitchen')

  assert.deepEqual(await allOf(second), before)
  const devices = await second.ask('devices')
  assert.deepEqual(devices.map(({ kind }: any) => kind).toSorted(), ['agent', 'browser', 'browser', 'browser'], 'the two of the first, this one, and the one of this test')
  const asked = await fetch(second.at('mcp'), { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', headers: { ...ELSEWHERE, authorization: `Bearer ${key}` } })
  assert.equal(asked.status, 200, 'and the agent still comes in')
  using screen = openScreen(second, given)
  await screen.shows('what it showed', hasBox(2))
  await browser.press('Settings')
  await browser.press('Backup and restore')
  await browser.sees('Everything from before you restored a backup')
  assert.deepEqual(browser.errors(), [])
})

test('an older Aplat shows one page for newer files, and is well again after the update', async () => {
  await using aplat = await startAplat()
  await aplat.ask('dashboards/count', { version: null, files: files('Count', box(0)) })
  const text = aplat.read('screens.json')
  await aplat.stop()
  writeFileSync(aplat.file, JSON.stringify({ ...JSON.parse(text), form: 99 }))
  await aplat.startAgain(/from a newer Aplat/)
  const page = await fetch(aplat.at(''))
  assert.equal(page.status, 503)
  assert.match(await page.text(), /Update Aplat/)
  writeFileSync(aplat.file, text)
  await aplat.startAgain()
  assert.equal((await aplat.ask('dashboards')).length, 1)
})
