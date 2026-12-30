import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes, verify } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import './temp.ts'
import { publicHalf, seal, wrongKey } from '../../firmware/sign.ts'
import { partsOf } from '../../installer/src/parts.ts'
import { devices } from '../../devices/devices.ts'
import { openStore } from '../src/dashboards/store.ts'
import { openManager } from '../src/manager.ts'
import type { FromScreen, Verdict } from '../src/protocol.ts'
import { forCable, newestRelease, openUpdates, readRelease } from '../src/update.ts'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const body = randomBytes(9000)
const image = Buffer.concat([body, createHash('sha256').update(body).digest()])
const NEW = 'abc1234 2026-12-26 12:00'
const file = seal(image, 2000, NEW, privateKey)
const wants = (at: number): FromScreen => ({ kind: 'wants', at })
const says = (verdict: Verdict): FromScreen => ({ kind: 'update', verdict })

const start = (speaks = 4, firmware = 'old') => {
  const log: string[] = []
  const updates = openUpdates((text) => log.push(text))
  updates.connect({ speaks, firmware })
  return { log, updates, stepOf: () => updates.state().update?.step }
}

test('only a firmware that screens take now, and that takes the next one, is signed', () => {
  const [old, other] = [privateKey, generateKeyPairSync('ed25519').privateKey]
  const [now, next] = [publicHalf(old), publicHalf(other)]
  const knows = (pub: Buffer) => Buffer.concat([body, pub, body])
  assert.equal(wrongKey(knows(now), { key: old, known: now, next: now }), null)
  assert.equal(wrongKey(knows(next), { key: old, known: now, next }), null, 'the one version that brings another key')
  assert.match(wrongKey(knows(next), { key: other, known: now, next })!, /not the key that the screens know/)
  assert.match(wrongKey(knows(now), { key: other, known: next, next })!, /another owner\.pub/)
})

test('what is signed is the image, its size, its time and its version', () => {
  const { version, sealed, image: found } = readRelease(file)
  assert.deepEqual([version, found, sealed.readUInt32LE(64), sealed.readUInt32LE(68)], [NEW, image, image.length, 2000])
  assert.ok(verify(null, Buffer.concat([Buffer.from('reterminal-e1003'), sealed.subarray(64)]), publicKey, sealed.subarray(0, 64)))
})

test('a file that is not whole is not offered', () => {
  const changed = Buffer.from(file)
  changed[500] ^= 1
  for (const broken of [Buffer.alloc(0), file.subarray(0, 136), file.subarray(0, -1), Buffer.concat([file, Buffer.alloc(4)]), changed]) assert.throws(() => readRelease(broken), /not whole/)
})

test('a screen gets the parts that it asks for, and it is done when the new version says so', () => {
  const { updates, stepOf } = start()
  assert.deepEqual(updates.start(readRelease(file)), Buffer.concat([Buffer.of(13), file.subarray(0, 136)]))
  const parts = [0, 4096, 8192].map((at) => {
    const part = updates.hear(wants(at))!
    assert.deepEqual([part[0], part.readUInt32LE(1)], [14, at])
    return part.subarray(5)
  })
  assert.deepEqual([Buffer.concat(parts), parts.map(({ length }) => length)], [image, [4096, 4096, image.length - 8192]])
  assert.deepEqual(updates.state(), { firmware: 'old', update: { version: NEW, step: 'sending', percent: 90, problem: null } })
  assert.equal(updates.hear(wants(image.length)), null)
  assert.equal(stepOf(), 'starting')
  updates.disconnect()
  updates.connect({ speaks: 4, firmware: NEW })
  assert.equal(stepOf(), 'trial')
  updates.disconnect()
  updates.connect({ speaks: 4, firmware: NEW })
  assert.equal(updates.hear(says('passed')), null)
  assert.deepEqual(updates.state(), { firmware: NEW, update: { version: NEW, step: 'done', percent: 100, problem: null } })
})

test('a new version that does not prove itself is told, with what runs now', () => {
  for (const isSeen of [true, false]) {
    const { updates } = start()
    updates.start(readRelease(file))
    updates.hear(wants(image.length))
    if (isSeen) updates.connect({ speaks: 4, firmware: NEW })
    updates.disconnect()
    updates.connect({ speaks: 4, firmware: 'old' })
    const { update } = updates.state()
    assert.equal(update?.step, 'failed')
    assert.match(update.problem!, /went back to old/)
  }
})

test('a cut connection or a refusal ends it, and it can be started again', () => {
  const { updates, stepOf } = start()
  updates.start(readRelease(file))
  updates.hear(wants(4096))
  assert.throws(() => updates.start(readRelease(file)), /still under way/)
  updates.disconnect()
  assert.match(updates.state().update!.problem!, /connection was lost/)
  assert.throws(() => updates.start(readRelease(file)), /offline/)
  updates.connect({ speaks: 4, firmware: 'old' })
  assert.equal(updates.hear(wants(8192)), null, 'nothing goes on by itself')
  assert.equal(stepOf(), 'failed')
  for (const verdict of ['on trial', 'wrong signature', 'wrong size', 'not newer', 'cannot go back', 'damaged', 'not written'] as const) {
    updates.start(readRelease(file))
    assert.equal(stepOf(), 'sending')
    updates.hear(says(verdict))
    assert.ok(updates.state().update?.step === 'failed' && updates.state().update?.problem)
  }
})

test('a screen that closes the connection at a new message never gets one', () => {
  const { updates } = start(3, '0.1.0')
  assert.throws(() => updates.start(readRelease(file)), /by cable once/)
  for (const said of [wants(0), says('passed')]) assert.equal(updates.hear(said), null)
  assert.deepEqual(updates.state(), { firmware: '0.1.0', update: null })
})

test('one command starts it for one screen, with the file next to the settings', async () => {
  const folder = mkdtempSync(`${tmpdir()}/update-`)
  const offered: string[] = []
  const screenOf = (id: string) => ({ id, state: () => ({ id }), update: ({ version }: { version: string }) => { offered.push(`${id} ${version}`) } })
  const parts = { file: `${folder}/screens.json`, store: openStore(`${folder}/dashboards`), screens: ['hall', 'kitchen'].map(screenOf) }
  const manage = openManager(parts as unknown as Parameters<typeof openManager>[0])
  const command = async (id: string) => {
    const { code, body } = await manage('POST', `/api/screens/${id}/update`, '')
    return [code, (body as { problem?: string }).problem]
  }
  assert.deepEqual(await command('hall'), [400, 'There is no new version. Make one first, see docs/08.'])
  writeFileSync(`${folder}/screens.json.firmware`, file)
  assert.deepEqual([await command('nobody'), await command('hall')], [[400, 'There is no screen "nobody".'], [200, undefined]])
  assert.deepEqual(offered, [`hall ${NEW}`])
})

test('a file next to the settings goes before the version that came with Aplat, and the installer gets the same one', async () => {
  const folder = mkdtempSync(`${tmpdir()}/screens-`)
  const [settings, shipped] = [`${folder}/screens.json`, pathToFileURL(`${folder}/aplat.firmware`)]
  await assert.rejects(newestRelease(settings, shipped), /no new version/)

  const program = Buffer.alloc(9000)
  program.set([0xe9, 1, 2, 0x50])
  program[12] = 9
  program.write('e1003', 0x50)
  const whole = Buffer.concat([program, createHash('sha256').update(program).digest()])
  writeFileSync(shipped, seal(whole, 3000, 'shipped', privateKey))
  const release = await newestRelease(settings, shipped)
  assert.equal(release.version, 'shipped')
  const parts = await partsOf(await forCable(release), { server: '192.168.1.10:4180', id: 'hall', key: '1'.repeat(64), wifi: { name: 'Home', password: 'under the tree' } }, devices['reterminal-e1003'].cable)
  assert.deepEqual(parts.map(({ address }) => address), [0x9000, 0x10000, 0xd000, 0, 0x8000])
  assert.ok(whole.equals(parts[1].data))

  writeFileSync(`${settings}.firmware`, file)
  assert.equal((await newestRelease(settings, shipped)).version, NEW)
})

test('what goes in front of the firmware is made from the bootloader and the table that are here', () => {
  const [start, bootloader, table] = ['start.bin', 'bootloader.bin', 'partitions.csv'].map((name) => readFileSync(new URL(`../../firmware/${name}`, import.meta.url)))
  const code = (one: Buffer) => one.subarray(24, bootloader.length - 32)
  assert.ok(code(start).equals(code(bootloader)))
  const rows = table.toString().split('\n').filter((line) => /^\w/.test(line)).map((line) => line.split(/,\s*/))
  const found = rows.map((_, i) => start.subarray(0x8000 + i * 32, 0x8020 + i * 32)).map((row) => [row.toString('latin1', 12, 28).replace(/\0+$/, ''), row.readUInt32LE(4), row.readUInt32LE(8)])
  assert.deepEqual(found, rows.map(([name, , , address, bytes]) => [name, Number(address), Number(bytes)]))
})
