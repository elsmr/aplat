import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { after, test } from 'node:test'
import { readPackage } from '../../server/src/dashboards/dashboard.ts'
import { openNews } from '../../e2e/news.ts'
import { create } from '../create.ts'
import { startDev } from '../dev.ts'
import { get } from '../get.ts'
import { zipOf } from '../../server/src/share/zip.ts'

const root = mkdtempSync(`${tmpdir()}/aplat-cli-`)
process.chdir(root)
after(() => rmSync(root, { recursive: true, force: true }))

const open = async (folder: string) => {
  const news = openNews()
  let said: readonly string[] = []
  const { address, close } = await startDev(folder, { port: '0', say: (text) => { said = [...said, text]; news.tell() } })
  const { port } = new URL(address)
  /** Without changing the path, as `fetch` would do. */
  const get = (path: string, headers: Record<string, string> = {}) => new Promise<{ code: number, text: string, type: string }>((done, fail) => {
    request({ host: '127.0.0.1', port, path, headers: { host: `localhost:${port}`, ...headers } }, async (answer) => {
      done({ code: answer.statusCode!, type: answer.headers['content-type'] ?? '', text: (await answer.setEncoding('utf8').toArray()).join('') })
    }).on('error', fail).end()
  })
  return { get, said: () => said, says: (words: RegExp) => news.until(`it says ${words}`, () => said.find((one) => words.test(one))), [Symbol.dispose]: close }
}

test('a new dashboard is a package with the rules in it, and never takes the place of something', () => {
  assert.match(create('bus-times'), /cd bus-times/)
  const { name, uses } = readPackage(readFileSync('bus-times/package.json', 'utf8'))
  assert.deepEqual([name, uses], ['Bus times', { calendar: ['list_events'] }])
  assert.match(readFileSync('bus-times/AGENTS.md', 'utf8'), /^# A dashboard for Aplat[^]*^### Black, white and grey/m)
  assert.throws(() => create('bus-times'), /already/)
  for (const wrong of [undefined, '../up', 'Bus Times']) assert.throws(() => create(wrong))
})

test('one that somebody made is put in a folder to go on with', async () => {
  assert.match(await get('month'), /cd month/)
  assert.equal(readPackage(readFileSync('month/package.json', 'utf8')).name, 'Month')
  await assert.rejects(get('month'), /already/)
  writeFileSync('bus.zip', zipOf('bus', new Map(['package.json', 'index.html'].map((name) => [name, readFileSync(`month/${name}`, 'utf8').replace('aplat-month', '@ada/bus')]).map(([name, text]) => [name, Buffer.from(text)]))))
  assert.match(await get('bus.zip'), /cd bus\n/)
  await assert.rejects(get('../month'), /There is no "\.\.\/month"/)
})

test('a page gets the bridge before its own scripts, and the choices of Demo', async () => {
  create('one')
  using dev = await open('one')
  assert.match((await dev.get('/')).text, /^<!doctype html><script src="\/aplat\/bridge\.js"><\/script>\n<html/)
  const bridge = await dev.get('/aplat/bridge.js')
  assert.doesNotThrow(() => new Function(bridge.text))
  assert.deepEqual(JSON.parse((await dev.get('/choices.json')).text), {})
  assert.equal((await dev.get('/kit/blocks.js')).type, 'text/javascript; charset=utf-8')
})

test('it gives only this folder, and only to this computer', async () => {
  create('two')
  mkdirSync('secret')
  writeFileSync('secret/key.txt', 'secret')
  using dev = await open('two')
  for (const path of ['/../secret/key.txt', '/%2e%2e/secret/key.txt', '/..%2fsecret/key.txt', '/aplat/emulator/..%2fserver/src/main.ts', '/kit/..%2fLICENSE']) assert.equal((await dev.get(path)).code, 404, path)
  assert.equal((await dev.get('/', { host: 'evil.example' })).code, 403)
  assert.equal((await dev.get('/', { origin: 'https://evil.example' })).code, 403)
})

test('it says what is wrong in the package, again after each save', async () => {
  create('three')
  using dev = await open('three')
  assert.deepEqual(dev.said(), [])
  const save = () => writeFileSync('three/package.json', '{ "aplat": { "title": "Three", } }')
  save()
  // macOS tells of nothing that happens in the first moment that someone watches a folder.
  const again = setInterval(save, 300)
  await dev.says(/not valid JSON/).finally(() => clearInterval(again))
  assert.match(JSON.parse((await dev.get('/aplat/about.json')).text).problem, /not valid JSON/)
})
