import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { pretendGit } from '../packages/aplat-dashboard/test/pretend-git.ts'
import { PHOTO } from '../server/test/pretend-home.ts'
import { entriesOf } from '@elsmr/aplat-dashboard/zip'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files } from './pages.ts'

const folderWith = (n: number) => Object.fromEntries(Object.entries(files('Wall', box(n), { choices: { photos: { ask: 'Your pictures', files: 'image' } } })).map(([path, text]) => [`wall/${path}`, text]))

test('the pictures that someone adds are theirs: in no zip, and still there after an update and the way back', async (t) => {
  const host = await pretendGit()
  t.after(host.stop)
  process.env.GIT_SSL_CAINFO = host.ca
  host.commit('ada/walls', folderWith(1), { tag: 'v1.0.0' })
  await using aplat = await startAplat()
  const { id } = await aplat.ask('shared', { address: `${host.url}/ada/walls` })
  const { mark, suggested } = await aplat.ask(`shared/${id}`)
  await aplat.ask(`shared/${id}`, { name: suggested, mark })
  host.commit('ada/walls', folderWith(2), { tag: 'v1.1.0' })
  /** What someone chose, with whether each of them is really there. */
  const pictures = async () => {
    const { chosen } = await aplat.ask('dashboards/wall/choices')
    const { version } = (await aplat.ask('dashboards'))[0]
    return { names: chosen.photos as string[], version }
  }
  const inZip = async () => entriesOf(Buffer.from(await (await aplat.get('shared/wall.zip')).arrayBuffer())).map(({ path }) => path.replace(/^wall\//, '')).toSorted()

  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.open('dashboards/wall/configure')
  await browser.sees('Your pictures')
  // As a phone calls each of them.
  const picture = `${aplat.folder}/image.jpg`
  writeFileSync(picture, PHOTO)
  for (const says of ['1 of yours', '2 of yours']) {
    await browser.run(`new Promise((done) => { const look = () => (document.querySelector('input[type=file]:disabled') ? setTimeout(look, 16) : done(true)); look() })`)
    await browser.choose(picture)
    await browser.sees(says)
  }
  const { names } = await pictures()
  assert.ok(names.length === 2 && new Set(names).size === 2 && names.every((name) => /^own\/image-[a-z0-9]+\.jpg$/.test(name)), String(names))
  assert.deepEqual(await inZip(), ['index.html', 'package.json'])

  await browser.press('v1.0.0')
  await browser.press('v1.1.0, newest')
  await browser.sees('Wall is another version now')
  assert.deepEqual((await pictures()).names, names)
  await browser.press('Go back')
  await browser.sees('Back to an older version')
  assert.deepEqual((await pictures()).names, names)
  assert.deepEqual(await inZip(), ['index.html', 'package.json'])
  assert.deepEqual(browser.errors(), [])
})
