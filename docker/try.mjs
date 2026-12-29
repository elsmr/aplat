/**
 * For `docker/try`, beside an Aplat that runs.
 *
 * node try.mjs begin     as someone who starts: opens the app, adds a screen and a dashboard, and saves a copy in /copy
 * node try.mjs same      all of that is still there, and the screen gets its picture
 * node try.mjs back      puts the copy back in a new Aplat, and waits until it started again
 */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { connect } from './measure.mjs'

const { PORT = 4180, COPY = '/copy' } = process.env
const at = (path) => `http://127.0.0.1:${PORT}${path}`
const KEY = '5a'.repeat(32)
const LONGEST = 30_000

const ask = async (path, body) => {
  const answer = await fetch(at(`/api/${path}`), body && { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })
  const told = await answer.json()
  assert.ok(answer.ok, `${path}: ${told.problem}`)
  return told
}
const inTime = (what, work) => Promise.race([work, wait(LONGEST, null, { ref: false }).then(() => { throw new Error(`It took too long: ${what}`) })])
/** What has to stay the same, whatever version it is. */
const seen = async () => ({
  screens: (await ask('screens')).map(({ id, name, dashboard }) => ({ id, name, dashboard })),
  dashboards: (await ask('dashboards')).map(({ id, name, version, problem }) => ({ id, name, version, problem })),
})
const picture = async (id) => { await inTime('a picture for the screen', connect(id, Buffer.from(KEY, 'hex')).then((screen) => screen.picture)); console.log('✔ the screen gets its picture') }

const DO = {
  begin: async () => {
    const page = await (await fetch(at('/'), { headers: { accept: 'text/html' } })).text()
    const parts = [...page.matchAll(/(?:src|href)="([^":]+\.(?:js|css))"/g)].map(([, path]) => new URL(path, at('/')).href)
    assert.ok(parts.length, 'the app has no code')
    for (const one of parts) assert.equal((await fetch(one)).status, 200, one)
    console.log('✔ the app opens')
    const { id: dashboard } = await ask('dashboards', { example: 'week' })
    const { id } = await ask('screens', { name: 'Hall', model: 'reterminal-e1003', key: KEY })
    await ask(`screens/${id}`, { dashboard })
    await picture(id)
    writeFileSync(`${COPY}/aplat.copy`, Buffer.from(await (await fetch(at('/api/copy'))).arrayBuffer()))
    writeFileSync(`${COPY}/seen.json`, JSON.stringify(await seen()))
    console.log('✔ a copy is saved')
  },
  same: async () => {
    const before = JSON.parse(readFileSync(`${COPY}/seen.json`, 'utf8'))
    assert.deepEqual(await seen(), before)
    assert.deepEqual(before.dashboards.filter(({ problem }) => problem), [])
    console.log('✔ screens and dashboards are as they were')
    await picture(before.screens[0].id)
  },
  back: async () => {
    const { startedAt } = await ask('aplat')
    const answer = await fetch(at('/api/copy'), { method: 'POST', body: readFileSync(`${COPY}/aplat.copy`) })
    assert.equal(answer.status, 200, await answer.text())
    const isAgain = async () => (await ask('aplat').catch(() => ({ startedAt }))).startedAt !== startedAt
    await inTime('it starts again with the copy', (async () => { while (!await isAgain()) await wait(300) })())
    console.log('✔ the copy is back')
  },
}
const [, , what] = process.argv
if (!DO[what]) throw new Error(`Say one of: ${Object.keys(DO).join(', ')}`)
await DO[what]()
process.exit(0)
