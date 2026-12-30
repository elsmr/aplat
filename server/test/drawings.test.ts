import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import './temp.ts'
import { openDrawings } from '../src/app/preview.ts'
import { panels } from '@elsmr/aplat-dashboard/panel'

const [ONE, TWO] = ['1'.repeat(40), '2'.repeat(40)]

test('each version of a dashboard is drawn once, also after a start, and the pictures of older ones go', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'aplat-drawings-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const folder = join(home, 'pictures')
  let looks: readonly string[] = []
  let versions: Readonly<Record<string, string | null>> = { month: ONE, week: ONE }
  const start = () => openDrawings({
    folder, newest: async (id) => versions[id] ?? null,
    look: async (what) => { looks = [...looks, what]; return { picture: Buffer.from(`${what} ${looks.length}`), problems: [], pretended: [], madeUp: [] } },
  })
  const first = start()
  const see = async (drawings: typeof first, what: string, panel = panels.trmnl) => String(await drawings.of(what, panel))
  assert.deepEqual(await Promise.all([see(first, `${ONE}.month`), see(first, `${ONE}.month`)]), Array(2).fill(`${ONE}.month 1`), 'two lists at once are one page')
  assert.equal(await see(first, 'month'), `${ONE}.month 1`)
  await see(first, `${ONE}.month`, panels['reterminal-e1003'])
  await see(first, `${ONE}.week`)
  assert.equal(looks.length, 3, 'one for each kind of screen')

  const second = start()
  assert.equal(await see(second, `${ONE}.month`), `${ONE}.month 1`)
  assert.equal(looks.length, 3, 'and none after a start')
  versions = { month: TWO, week: null }
  await second.become(`${TWO}.month`, panels.trmnl, Buffer.from('live'))
  assert.equal(await see(second, `${TWO}.month`), 'live')
  assert.deepEqual(readdirSync(folder).map((name) => name.split('.').slice(0, 2)), [['month', TWO]])
  await second.become(`${ONE}.month`, panels.trmnl, Buffer.from('late'))
  assert.equal(readdirSync(folder).length, 1, 'nothing is kept of an older one')
  await second.forget()
  assert.equal(await see(second, `${TWO}.month`), `${TWO}.month 4`)
})
