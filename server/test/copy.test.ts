import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import './temp.ts'
import { giveCopy, listBefore, putBack, takeCopy } from '../src/copy.ts'
import { openStore } from '../src/dashboards/store.ts'
import type { Known } from '../src/door.ts'
import { FORM, disk } from '../src/form.ts'
import type { Disk } from '../src/form.ts'
import { readSettings } from '../src/settings.ts'

/** All made up. */
const KEY = 'ab'.repeat(32)
const TOKEN = 'made-up-token'
const known = (id: string): Known => ({ id, name: `Browser ${id}`, kind: 'browser', since: '2026-12-29T10:00:00Z', hash: id.repeat(8) })
const FILES = {
  'screens.json': JSON.stringify({ port: 4180, screens: [{ id: 'kitchen', name: 'Kitchen', key: KEY, dashboard: 'clock' }], connections: { house: { kind: 'home-assistant', access: 'screens.json.house.secret' }, food: { kind: 'norish', access: 'food.json' } } }),
  'screens.json.house.secret': JSON.stringify({ url: 'http://10.0.0.2', token: TOKEN }), 'food.json': JSON.stringify({ url: 'http://10.0.0.3', key: 'x' }),
  'screens.json.house.messages': '{"hooks":{}}', 'screens.json.devices': JSON.stringify([known('a')]), 'screens.json.granted': '{"clock":{"uses":{},"starts":{},"ours":[]}}', 'screens.json.history': '{}',
}
const page = (words: string) => new Map([['dashboard.json', Buffer.from('{"name":"Clock"}')], ['index.html', Buffer.from(words)]])
const PORT = 5555

const folderWith = (t: TestContext, files: object = {}) => {
  const folder = mkdtempSync(join(tmpdir(), 'copy-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text, { mode: 0o600 })
  return { folder, file: join(folder, 'screens.json') }
}
/** An Aplat with a dashboard in two versions, of which a screen still shows the first, and one that is broken. */
const fullAplat = async (t: TestContext) => {
  const { folder, file } = folderWith(t, { ...FILES, 'screens.json.firmware': 'signed', 'notes.txt': 'mine' })
  mkdirSync(join(folder, 'screens.json.speech'))
  const store = openStore(join(folder, 'dashboards'))
  const first = await store.save('clock', null, page('one'))
  await store.works('clock', 'kitchen', first)
  await store.save('clock', first, page('two'), { asked: 'Larger', by: 'Ada', keepFor: ['kitchen'] })
  mkdirSync(join(folder, 'dashboards', 'broken'))
  writeFileSync(join(folder, 'dashboards', 'broken', 'dashboard.json'), 'not JSON')
  writeFileSync(join(folder, 'dashboards', 'clock', 'index.html'), 'three, by hand')
  return { folder, file, store }
}
const save = async (t: TestContext, file: string, store: Pick<ReturnType<typeof openStore>, 'bundle'>) => {
  const server = createServer((_, response) => { giveCopy(file, store, response).catch(() => response.destroy()) }).listen(0)
  t.after(() => server.close())
  await once(server, 'listening')
  const answer = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  assert.match(answer.headers.get('content-disposition')!, /^attachment; filename="aplat-\d{4}-\d\d-\d\d\.copy"$/)
  return Buffer.from(await answer.arrayBuffer())
}
/** In pieces, as it comes over a network. */
async function* inPieces(bytes: Buffer, size = 1000) {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size)
}
const take = (file: string, bytes: Buffer, me: Known | null = known('b')) => takeCopy(file, inPieces(bytes), { port: PORT, me })
const filesIn = (folder: string) => readdirSync(folder, { withFileTypes: true }).filter((one) => one.isFile()).map(({ name }) => name).toSorted()
const contentsOf = (folder: string) => Object.fromEntries(filesIn(folder).map((name) => [name, readFileSync(join(folder, name), 'utf8')]))

test('a copy into a new Aplat is the same Aplat: screens, connections, who may come in, and all versions', async (t) => {
  const from = await fullAplat(t)
  const copy = await save(t, from.file, from.store)
  const { folder, file } = folderWith(t, { 'screens.json': JSON.stringify({ port: PORT, screens: [] }), 'screens.json.devices': JSON.stringify([known('b')]) })
  const before = contentsOf(folder)

  assert.deepEqual(await take(file, copy), { screens: ['Kitchen'], dashboards: ['broken', 'Clock'], broken: ['broken'] })
  assert.deepEqual(contentsOf(folder), before, 'nothing changes before the next start')
  putBack(file)
  const now = contentsOf(folder)
  assert.deepEqual(JSON.parse(now['screens.json']), { form: FORM, ...JSON.parse(FILES['screens.json']), port: PORT })
  assert.deepEqual(JSON.parse(now['screens.json.devices']), [known('a'), known('b')])
  for (const name of ['screens.json.house.secret', 'food.json', 'screens.json.house.messages', 'screens.json.granted', 'screens.json.history'] as const) assert.equal(now[name], FILES[name], name)
  assert.deepEqual(filesIn(folder), Object.keys(FILES).toSorted(), 'and no firmware, notes or bundle')
  assert.equal(readSettings(now['screens.json'], folder).things.connections.size, 2)
  for (const name of filesIn(folder)) assert.equal(statSync(join(folder, name)).mode & 0o777, 0o600, name)

  const store = openStore(join(folder, 'dashboards'))
  const [there, here] = [await from.store.versions('clock'), await store.versions('clock')]
  assert.deepEqual(here, there)
  assert.deepEqual(here.map(({ text, asked }) => [text, asked]), [['Changed clock by hand', null], ['Saved clock', 'Larger'], ['Saved clock', null]])
  assert.equal(store.keptOn('clock', 'kitchen'), here[2].version)
  assert.equal((await store.on('kitchen').file('clock', 'index.html'))?.bytes?.toString(), 'one')
  assert.equal((await store.file('clock', 'index.html'))?.bytes?.toString(), 'three, by hand')
  assert.deepEqual((await store.list()).map(({ id, problem }) => [id, problem !== null]), [['broken', true], ['clock', false]])

  assert.deepEqual(contentsOf(join(folder, 'before-copy')), before)
  assert.equal(statSync(join(folder, 'before-copy')).mode & 0o777, 0o700)
  assert.deepEqual((await listBefore(file)).map((one) => one.folder), ['before-copy'])
  putBack(file)
  assert.deepEqual(contentsOf(folder), now)
})

test('the power can go at any moment while a copy takes its place, also twice', async (t) => {
  const from = await fullAplat(t)
  const copy = await save(t, from.file, from.store)
  const cutAfter = (most: number): Disk => {
    let count = 0
    const cut = <T extends (...given: never[]) => unknown>(does: T) => ((...given: Parameters<T>) => {
      if (++count > most) throw new Error('The power is gone')
      return does(...given)
    }) as unknown as T
    return { ...disk, mkdirSync: cut(disk.mkdirSync), renameSync: cut(disk.renameSync), rmSync: cut(disk.rmSync) }
  }
  const cutOnce = (file: string, most: number) => {
    try {
      putBack(file, cutAfter(most))
      return true
    } catch (error) {
      assert.match((error as Error).message, /The power is gone/)
      return false
    }
  }
  const old = { ...FILES, 'screens.json': FILES['screens.json'].replace('Kitchen', 'Old kitchen'), 'screens.json.pockets': '{}' }
  let moments = 0
  for (let first = 0, isWhole = false; !isWhole; first++) for (const second of [1, 4]) {
    const { folder, file } = folderWith(t, old)
    mkdirSync(join(folder, 'before-copy'))
    writeFileSync(join(folder, 'before-copy', 'older'), '')
    mkdirSync(join(folder, 'dashboards'))
    writeFileSync(join(folder, 'dashboards', 'old'), '')
    await take(file, copy)
    isWhole = cutOnce(file, first)
    cutOnce(file, second)
    putBack(file)
    const what = `after ${first} and ${second}`
    assert.deepEqual(contentsOf(join(folder, 'before-copy')), old, what)
    assert.ok(existsSync(join(folder, 'before-copy', 'dashboards', 'old')), what)
    assert.deepEqual(filesIn(folder), Object.keys(FILES).toSorted(), what)
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).screens[0].name, 'Kitchen')
    assert.deepEqual(readdirSync(folder).filter((one) => /^(put-back|before)/.test(one)), ['before-copy'], what)
    moments++
  }
  assert.ok(moments > 30, `${moments} moments`)
})

test('what is not a whole copy, or could reach out of the folder, changes nothing', async (t) => {
  const from = await fullAplat(t)
  const copy = await save(t, from.file, from.store)
  const end = copy.indexOf('\n')
  const line = JSON.parse(copy.subarray(0, end).toString())
  const withLine = (more: object) => Buffer.concat([Buffer.from(JSON.stringify({ ...line, ...more })), copy.subarray(end)])
  const withFile = (name: string, text: unknown) => withLine({ files: { ...line.files, [name]: text } })
  const settings = JSON.parse(FILES['screens.json'])
  const { folder, file } = folderWith(t, { 'screens.json': JSON.stringify({ port: PORT, screens: [] }) })
  const wrong: readonly [Buffer, RegExp][] = [
    [Buffer.alloc(0), /not a copy/], [Buffer.from('PK zip'), /not a copy/], [Buffer.from('{"port": 4180}\n'), /not a copy/], [Buffer.from('{'.repeat(3000)), /not a copy/],
    [copy.subarray(0, copy.length - 40), /damaged/], [copy.subarray(0, end + 1), /damaged/], [copy.subarray(0, end - 10), /not a copy/],
    [withLine({ copy: 2 }), /newer Aplat/], [withFile('screens.json', JSON.stringify({ ...settings, form: FORM + 1 })), /newer Aplat/],
    [withFile('../out', '{}'), /damaged/], [withFile('screens.json./../../out', '{}'), /damaged/], [withFile('notes.txt', '{}'), /damaged/], [withFile('screens.json.firmware', '{}'), /damaged/],
    [withFile('screens.json.granted', 'x'), /"screens.json.granted" in it cannot be read/], [withFile('screens.json.devices', 5), /damaged/],
    [withLine({ files: { ...line.files, 'screens.json': JSON.stringify({ ...settings, connections: { house: { kind: 'home-assistant', access: 'dashboards' } } }), dashboards: '{}' } }), /damaged/],
    [withFile('screens.json', JSON.stringify({ ...settings, screens: [{ id: 'kitchen' }] })), /needs a "name"/],
  ]
  for (const [bytes, why] of wrong) await assert.rejects(take(file, bytes), (error: Error) => why.test(error.message) && !error.message.includes(TOKEN) && !error.message.includes(KEY), String(why))
  assert.deepEqual(readdirSync(folder), ['screens.json'])
  putBack(file)
  assert.deepEqual(readdirSync(folder), ['screens.json'])
})

test('git takes no settings, programs or links from a copy', async (t) => {
  const { folder } = folderWith(t)
  const evil = join(folder, 'evil')
  const git = (...args: string[]) => execFileSync('git', ['-C', evil, '-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgSign=false', ...args])
  mkdirSync(join(evil, 'clock'), { recursive: true })
  git('init', '-q')
  symlinkSync('/etc/passwd', join(evil, 'clock', 'index.html'))
  writeFileSync(join(evil, 'clock', 'dashboard.json'), '{"name":"Clock"}')
  writeFileSync(join(evil, '.gitattributes'), '* filter=evil\n')
  git('add', '-A')
  git('commit', '-qm', 'one')
  git('update-ref', 'refs/heads/other', 'HEAD')
  git('config', 'filter.evil.smudge', `touch ${folder}/ran`)
  const from = folderWith(t, FILES)
  const bundle = git('bundle', 'create', '-q', '-', '--all')
  const copy = await save(t, from.file, { bundle: async () => Object.assign((await import('node:stream')).Readable.from([bundle]), { isWhole: Promise.resolve(true) }) as never })
  const to = folderWith(t, { 'screens.json': JSON.stringify({ port: PORT, screens: [] }) })
  await take(to.file, copy)
  putBack(to.file)
  const root = join(to.folder, 'dashboards')
  assert.equal(readFileSync(join(root, 'clock', 'index.html'), 'utf8'), '/etc/passwd', 'the words of the link, not what it leads to')
  assert.deepEqual([existsSync(join(folder, 'ran')), existsSync(join(root, '.git', 'hooks'))], [false, false])
  assert.ok(!readFileSync(join(root, '.git', 'config'), 'utf8').includes('evil'))
  assert.equal(execFileSync('git', ['-C', root, 'for-each-ref', '--format=%(refname)']).toString().trim(), 'refs/heads/main')
})
