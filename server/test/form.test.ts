import assert from 'node:assert/strict'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import './temp.ts'
import { FORM, bringUp, disk, formOf, renewed, showNewer } from '../src/form.ts'
import type { Disk, Step } from '../src/form.ts'
import { addScreen, readSettings } from '../src/settings.ts'

const KEY = 'ab'.repeat(32)
const SETTINGS = { port: 4180, screens: [{ id: 'kitchen', name: 'Kitchen', key: KEY, url: 'http://127.0.0.1/' }], connections: { house: { kind: 'home-assistant', access: 'home.json' } } }
/** Made up, in the form of before there was a number. */
const OLD = {
  'screens.json': JSON.stringify(SETTINGS), 'home.json': '{"url":"http://10.0.0.2","token":"secret"}',
  'screens.json.devices': '[{"id":"a"}]', 'screens.json.history': '{"kitchen":{}}', 'screens.json.used-keys': '["x"]',
}
/** Not read by us, or not ours. */
const OTHERS = { 'screens.json.firmware': 'signed', 'notes.txt': 'mine' }

/** One that changes a file, one that takes one away and adds one, and one that needs what the first two did. */
const STEPS: readonly Step[] = [
  (old) => new Map([...old, ['screens.json.devices', JSON.stringify({ all: JSON.parse(old.get('screens.json.devices')!) })]]),
  (old, settings) => new Map([...[...old].filter(([name]) => name !== `${settings}.used-keys`), [`${settings}.marks`, old.get(`${settings}.used-keys`)!]]),
  (old, settings) => new Map([...old, [settings, JSON.stringify({ ...JSON.parse(old.get(settings)!), count: JSON.parse(old.get(`${settings}.devices`)!).all.length })]]),
]
const NEW = {
  'screens.json': { form: 4, ...SETTINGS, count: 1 }, 'home.json': JSON.parse(OLD['home.json']),
  'screens.json.devices': { all: [{ id: 'a' }] }, 'screens.json.history': { kitchen: {} }, 'screens.json.marks': ['x'],
}

const folderWith = (t: TestContext, files: object) => {
  const folder = mkdtempSync(join(tmpdir(), 'form-'))
  t.after(() => rmSync(folder, { recursive: true }))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text, { mode: 0o600 })
  return { folder, file: join(folder, 'screens.json') }
}
const read = (folder: string) => Object.fromEntries(readdirSync(folder, { withFileTypes: true }).filter((one) => one.isFile()).map(({ name }) => [name, readFileSync(join(folder, name), 'utf8')]))
const parsed = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).filter(([name]) => !Object.hasOwn(OTHERS, name)).map(([name, text]) => [name, JSON.parse(text)]))
const foldersIn = (folder: string) => readdirSync(folder, { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => name)

test('settings without a number are the first form, and every change writes it', () => {
  assert.equal(formOf(OLD['screens.json']), 1)
  assert.equal(readSettings(OLD['screens.json'], '/x').screens[0].id, 'kitchen')
  assert.equal(formOf(addScreen(OLD['screens.json'], { id: 'hall', name: 'Hall', key: 'cd'.repeat(32) })), FORM)
  for (const form of [0, 1.5, '1', null]) assert.throws(() => formOf(JSON.stringify({ form })), /"form" must be a number/)
})

test('what has the right form is not touched', (t) => {
  const { folder, file } = folderWith(t, { ...OLD, ...OTHERS })
  assert.equal(bringUp(file, []), 'ready')
  assert.deepEqual([read(folder), foldersIn(folder)], [{ ...OLD, ...OTHERS }, []])
})

test('who skipped versions gets all steps, and the files from before stay beside it, as secret as they were', (t) => {
  const { folder, file } = folderWith(t, { ...OLD, ...OTHERS })
  assert.equal(bringUp(file, STEPS), 'ready')
  const now = read(folder)
  assert.deepEqual(parsed(now), NEW)
  for (const [name, text] of Object.entries(OTHERS)) assert.equal(now[name], text)
  assert.deepEqual([foldersIn(folder), read(join(folder, 'before-1'))], [['before-1'], OLD])
  assert.equal(statSync(join(folder, 'before-1')).mode & 0o777, 0o700)
  for (const path of [...Object.keys(OLD).map((name) => `before-1/${name}`), ...Object.keys(NEW)]) assert.equal(statSync(join(folder, path)).mode & 0o777, 0o600, path)

  assert.equal(bringUp(file, STEPS), 'ready')
  assert.deepEqual(read(folder), now)
  assert.equal(bringUp(file, [...STEPS, (old) => old]), 'ready')
  assert.deepEqual(foldersIn(folder), ['before-4'], 'only the newest of them stays')
})

test('the files from before, put over the new ones, are right for the older Aplat again', (t) => {
  const { folder, file } = folderWith(t, OLD)
  bringUp(file, STEPS)
  assert.equal(bringUp(file, []), 'newer')
  cpSync(join(folder, 'before-1'), folder, { recursive: true })
  assert.equal(bringUp(file, []), 'ready')
  const now = read(folder)
  for (const [name, text] of Object.entries(OLD)) assert.equal(now[name], text)
})

test('since dashboards are packages the files have another form, so that an Aplat from before leaves them alone', (t) => {
  const { folder, file } = folderWith(t, OLD)
  assert.equal(bringUp(file), 'ready')
  assert.deepEqual([FORM, JSON.parse(read(folder)['screens.json']), read(join(folder, 'before-1'))], [2, { form: 2, ...SETTINGS }, OLD])
  assert.equal(bringUp(file, []), 'newer')
})

test('the power can go at any moment, also more than once', (t) => {
  /** Does `most` things to the disk, and of the last one only half. */
  const cutAfter = (most: number): Disk => {
    let count = 0
    const cut = <Given extends readonly unknown[]>(does: (...given: Given) => unknown, half: (...given: Given) => void = () => {}) => (...given: Given) => {
      if (++count > most) {
        half(...given)
        throw new Error('The power is gone')
      }
      return does(...given)
    }
    return {
      copyFileSync: cut(disk.copyFileSync, (_, to) => writeFileSync(to, 'half')), mkdirSync: cut(disk.mkdirSync as (path: string, how: object) => void), renameSync: cut(disk.renameSync), rmSync: cut(disk.rmSync),
      writeFileSync: cut(disk.writeFileSync, (to) => writeFileSync(to, '{"ha')),
    } as Disk
  }
  /** Whether it came to the end. */
  const cutOnce = (file: string, most: number) => {
    try {
      return bringUp(file, STEPS, cutAfter(most)) === 'ready'
    } catch (error) {
      assert.match((error as Error).message, /The power is gone/)
      return false
    }
  }
  let moments = 0
  for (let first = 0, isWhole = false; !isWhole; first++) for (let second = 0, isRepaired = false; !isRepaired; second += 4) {
    const { folder, file } = folderWith(t, { ...OLD, ...OTHERS })
    isWhole = cutOnce(file, first)
    isRepaired = cutOnce(file, second)
    assert.equal(bringUp(file, STEPS), 'ready')
    assert.deepEqual([parsed(read(folder)), foldersIn(folder), read(join(folder, 'before-1'))], [NEW, ['before-1'], OLD], `after ${first} and ${second}`)
    moments++
  }
  assert.ok(moments > 60, `${moments} moments`)
})

test('files of a newer Aplat are not touched, and one page says what to do', async (t) => {
  const probe = createServer().listen(0)
  await once(probe, 'listening')
  const { port } = probe.address() as AddressInfo
  await new Promise((resolve) => probe.close(resolve))
  const newer = { 'screens.json': JSON.stringify({ form: FORM + 1, port, screens: 'something else' }), 'screens.json.devices': '{"new":true}' }
  const { folder, file } = folderWith(t, newer)
  assert.equal(bringUp(file), 'newer')
  const server = showNewer(file)
  t.after(() => server.close())
  await once(server, 'listening')
  for (const path of ['', 'api/screens', 'screens/kitchen']) {
    const answer = await fetch(`http://127.0.0.1:${port}/${path}`, { headers: { connection: 'close' } })
    assert.equal(answer.status, 503)
    assert.match(await answer.text(), /These settings are from a newer Aplat.*Nothing was changed\. Update Aplat, and all is as it was\.<\/p>/s)
  }
  assert.deepEqual([read(folder), foldersIn(folder)], [newer, []])
  server.close()
  await once(server, 'close')

  mkdirSync(join(folder, `before-${FORM}`))
  const other = showNewer(file)
  t.after(() => other.close())
  await once(other, 'listening')
  assert.match(await (await fetch(`http://127.0.0.1:${port}/`)).text(), new RegExp(`The folder "before-${FORM}" beside the settings has the files from before`))
})

test('the settings of all steps are in one place', () => {
  const next = renewed(new Map(Object.entries(OLD)), 'screens.json', STEPS)
  assert.deepEqual(parsed(Object.fromEntries(next)), NEW)
})
