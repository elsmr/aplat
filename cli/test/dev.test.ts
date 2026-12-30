import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { after, test } from 'node:test'
import '../../server/test/temp.ts'
import { readPackage } from '../../server/src/dashboards/dashboard.ts'
import { openNews } from '../../e2e/news.ts'
import { create } from '../create.ts'
import { startDev } from '../dev.ts'
import { get } from '../get.ts'
import { ask, listApps } from '../ask.ts'
import { installSkills } from '../skills.ts'
import { isTrusted } from '../trust.ts'
import { zipOf } from '../../server/src/share/zip.ts'

const root = mkdtempSync(`${tmpdir()}/aplat-cli-`)
process.chdir(root)
// What the command keeps of the user stays in the folder of the test.
process.env.XDG_CONFIG_HOME = root
after(() => rmSync(root, { recursive: true, force: true }))

const open = async (folder: string) => {
  const news = openNews()
  let said: readonly string[] = []
  const { address, page, close } = await startDev(folder, { port: '0', say: (text) => { said = [...said, text]; news.tell() } })
  /** Without changing the path, as `fetch` would do. */
  const getFrom = ({ port }: URL) => (path: string, headers: Record<string, string> = {}) => new Promise<{ code: number, text: string, type: string }>((done, fail) => {
    request({ host: '127.0.0.1', port, path, headers: { host: `localhost:${port}`, ...headers } }, async (answer) => {
      done({ code: answer.statusCode!, type: answer.headers['content-type'] ?? '', text: (await answer.setEncoding('utf8').toArray()).join('') })
    }).on('error', fail).end()
  })
  return { get: getFrom(new URL(page)), bar: getFrom(new URL(address)), said: () => said, says: (words: RegExp) => news.until(`it says ${words}`, () => said.find((one) => words.test(one))), [Symbol.dispose]: close }
}

test('a new dashboard is a package with the rules in it, and never takes the place of something', async () => {
  assert.deepEqual(await create({ name: 'bus-times' }), { folder: 'bus-times' })
  const { name, uses } = readPackage(readFileSync('bus-times/package.json', 'utf8'))
  assert.deepEqual([name, uses], ['Bus times', { calendar: ['list_events'] }])
  assert.match(readFileSync('bus-times/AGENTS.md', 'utf8'), /^# A dashboard for Aplat[^]*^## Files[^]*^## Black, white and grey/m)
  await assert.rejects(create({ name: 'bus-times' }), /already/)
  for (const name of ['', '../up', 'Bus Times']) await assert.rejects(create({ name }), /cannot be a name/)
})

test('one that somebody made is put in a folder to go on with', async () => {
  assert.deepEqual(await get({ from: 'month' }), { folder: 'month' })
  assert.equal(readPackage(readFileSync('month/package.json', 'utf8')).name, 'Month')
  await assert.rejects(get({ from: 'month' }), /already/)
  writeFileSync('bus.zip', zipOf('bus', new Map(['package.json', 'index.html'].map((name) => [name, readFileSync(`month/${name}`, 'utf8').replace('aplat-month', '@ada/bus')]).map(([name, text]) => [name, Buffer.from(text)]))))
  assert.deepEqual(await get({ from: 'bus.zip' }), { folder: 'bus' })
  const more = { scripts: { postinstall: 'curl evil', dev: 'evil' }, dependencies: { evil: '1' }, optionalDependencies: { evil: '1' }, workspaces: ['evil'] }
  const files = (name: string) => zipOf(name, new Map([['package.json', Buffer.from(JSON.stringify({ name, ...more, aplat: { title: 'Theirs' } }))], ['index.html', Buffer.from('x')]]))
  writeFileSync('theirs.zip', files('theirs'))
  await get({ from: 'theirs.zip' })
  await create({ name: 'mine-now', from: 'theirs.zip' })
  for (const folder of ['theirs', 'mine-now']) assert.doesNotMatch(readFileSync(`${folder}/package.json`, 'utf8'), /evil/, 'to install it runs nothing of others')
  await assert.rejects(get({ from: '../month' }), /There is no "\.\.\/month"/)
})

test('an agent hears what an app answers, and gets the skills where it looks for them', async () => {
  assert.ok(listApps().connections.find(({ id }) => id === 'calendar')!.actions.some(({ name }) => name === 'list_events'))
  assert.ok(Array.isArray((await ask({ connection: 'calendar', action: 'list_events' }) as any).answer.events))
  await assert.rejects(ask({ connection: 'nothing', action: 'x' }), /does not know "nothing"/)
  await assert.rejects(ask({ connection: 'calendar', action: 'list_events', input: '{' }), /not valid JSON/)
  installSkills('someone')
  assert.deepEqual(['.agents', '.claude'].map((place) => existsSync(`someone/${place}/skills/e-ink-pages/SKILL.md`)), [true, false])
  mkdirSync('someone/.claude')
  installSkills('someone')
  assert.match(readFileSync('someone/.claude/skills/aplat-dashboard/SKILL.md', 'utf8'), /^---\nname: aplat-dashboard\ndescription: .+\n---\n/)
})

test('a page gets the bridge before its own scripts, and the choices of Demo', async () => {
  await create({ name: 'one' })
  using dev = await open('one')
  assert.match((await dev.get('/')).text, /^<!doctype html><script src="\/aplat\/bridge\.js"><\/script>\n<html/)
  const bridge = await dev.get('/aplat/bridge.js')
  assert.doesNotThrow(() => new Function(bridge.text))
  assert.deepEqual(JSON.parse((await dev.get('/choices.json')).text), {})
  assert.equal((await dev.get('/kit/blocks.js')).type, 'text/javascript; charset=utf-8')
})

test('it gives only this folder, and only to this computer', async () => {
  await create({ name: 'two' })
  mkdirSync('secret')
  writeFileSync('secret/key.txt', 'secret')
  using dev = await open('two')
  for (const path of ['/../secret/key.txt', '/%2e%2e/secret/key.txt', '/..%2fsecret/key.txt', '/aplat/emulator/..%2fserver/src/main.ts', '/kit/..%2fLICENSE']) assert.equal((await dev.get(path)).code, 404, path)
  assert.equal((await dev.get('/', { host: 'evil.example' })).code, 403)
  assert.equal((await dev.get('/', { origin: 'https://evil.example' })).code, 403)
})

test('a port that is taken is said in words', async () => {
  await create({ name: 'four' })
  const other = createServer().listen(0, '127.0.0.1')
  await once(other, 'listening')
  const { port } = other.address() as { port: number }
  await assert.rejects(startDev('four', { port: String(port), say: () => {} }), /Something else uses port \d+/)
  other.close()
})

test('an odd request does not end it, and nobody without the key of the terminal comes near a real home', async () => {
  await create({ name: 'five' })
  using dev = await open('five')
  assert.equal((await dev.get('/100%.png')).code, 400)
  assert.equal((await dev.get('/')).code, 200)
  for (const path of ['/live', '/trust']) {
    assert.equal((await dev.get(path)).code, 404, 'the page has no such place')
    const strangers: readonly Record<string, string>[] = [{}, { 'x-aplat-key': 'x'.repeat(32) }, { 'sec-fetch-site': 'same-origin' }]
    for (const headers of strangers) assert.equal((await dev.bar(path, headers)).code, 403)
  }
  assert.deepEqual([isTrusted('five'), isTrusted('month')], [true, false], 'what one made here, and not what one took')
  assert.match((await dev.bar('/')).text, /<iframe [^>]*sandbox="allow-scripts allow-same-origin allow-forms"/)
})

test('it says what is wrong in the package, again after each save', async () => {
  await create({ name: 'three' })
  using dev = await open('three')
  assert.deepEqual(dev.said(), [])
  const save = () => writeFileSync('three/package.json', '{ "aplat": { "title": "Three", } }')
  save()
  // macOS tells of nothing that happens in the first moment that someone watches a folder.
  const again = setInterval(save, 300)
  await dev.says(/not valid JSON/).finally(() => clearInterval(again))
  assert.match(JSON.parse((await dev.get('/aplat/about.json')).text).problem, /not valid JSON/)
})
