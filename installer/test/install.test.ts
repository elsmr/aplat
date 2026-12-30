/**
 * The whole way, on the emulator, see `pretend.ts`. Needs Espressif's QEMU (docs/08) and an image of the program
 * `trial`, because `screen` waits for its display:
 *
 *     QEMU=.../qemu-system-xtensa IMAGE=out/trial.bin pnpm test
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import type { TestContext } from 'node:test'
import '../../server/test/temp.ts'
import { devices } from '../../devices/devices.ts'
import { install, look } from '../src/install.ts'
import type { Found, Work } from '../src/install.ts'
import { partsOf } from '../src/parts.ts'
import { seeedFlash } from './flash.ts'
import { pretendPort } from './pretend.ts'

const { QEMU, IMAGE } = process.env
const folder = mkdtempSync(join(tmpdir(), 'installer-'))
after(() => rmSync(folder, { recursive: true }))

const PASSWORD = 'under the tree'
const KEY = '0123456789abcdef'.repeat(4)
const link = { server: '192.168.1.10:4180', id: 'kitchen', key: KEY }
/** The software writes here itself as soon as it runs. */
const CHOICE = 0xd000
const device = devices['reterminal-e1003'].cable
const why = (name: string) => ({ name: 'Stuck', why: name })

const newScreen = (name: string, start: Uint8Array = seeedFlash()) => {
  const file = join(folder, `${name}.bin`)
  const flash = new Uint8Array(16 << 20).fill(0xff)
  flash.set(start)
  writeFileSync(file, flash)
  return file
}
const portOn = (t: TestContext, ...given: Parameters<typeof pretendPort>) => {
  const { port, unplug } = pretendPort(...given)
  t.after(unplug)
  return port
}
const workFor = (found: Found, more: Partial<Work> = {}): Work => ({ image: new Uint8Array(readFileSync(IMAGE!)), found, link, device, ...more })
const isInstalled = async (file: string) => {
  const flash = readFileSync(file)
  const parts = await partsOf(new Uint8Array(readFileSync(IMAGE!)), { ...link, wifi: { name: 'Kastanje', password: PASSWORD } }, device)
  for (const { address, data } of parts.filter(({ address }) => address !== CHOICE)) assert.ok(flash.subarray(address, address + data.length).equals(data), `0x${address.toString(16)}`)
}

/** What the next try found after each cut. */
const stages: string[] = []
/** Everything that the page or the library writes to the console during these tests. */
const written: string[] = []
for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) console[name] = (...all: unknown[]) => { written.push(all.join(' ')) }

describe('with the emulator', { skip: QEMU && IMAGE ? false : 'needs QEMU and IMAGE', concurrency: 4 }, () => {
  test('from Seeed to Aplat, with the Wi-Fi that it knew', async (t) => {
    const file = newScreen('whole')
    const before = readFileSync(file)
    const port = portOn(t, file)
    const steps: string[] = []
    const tell = ({ step, done }: { step: string, done: number }) => {
      assert.ok(done >= 0 && done <= 1)
      if (steps.at(-1) !== step) steps.push(step)
    }
    const found = await look(port, device, tell)
    assert.deepEqual([found.runs, found.wifi], ['other', 'Kastanje'])
    assert.ok(readFileSync(file).equals(before), 'looking writes nothing')

    assert.ok(before.subarray(0, 0x90000).equals(found.copy))
    const { version, reached } = await install(port, workFor(found), tell)
    assert.match(version, /^\w+\+? \d{4}-\d\d-\d\d \d\d:\d\d$/)
    assert.equal(reached, 'server')
    assert.deepEqual(steps, ['find', 'copy', 'write', 'start', 'join'])
    await isInstalled(file)

    const again = await look(port, device)
    assert.deepEqual([again.runs, again.wifi], ['aplat', 'Kastanje'])
  })

  /** Looking takes about 11,000 bytes to the screen, getting ready to write as many again, and all of it about 230,000. */
  for (const cutAfter of [15_000, 23_000, 60_000, 150_000, 226_000, 229_000]) {
    test(`the cable is pulled out after ${cutAfter} bytes, and the next try works from a new page`, async (t) => {
      const file = newScreen(`cut-${cutAfter}`)
      const first = portOn(t, file, { cutAfter })
      const found = await look(first, device)
      await assert.rejects(install(first, workFor(found)), why(cutAfter < 20_000 ? 'silent' : 'cut-off'))

      const port = portOn(t, file)
      const next = await look(port, device)
      assert.equal(next.wifi, 'Kastanje')
      assert.ok(['half', 'other'].includes(next.runs), next.runs)
      const { reached } = await install(port, workFor(next))
      stages.push(next.runs)
      assert.equal(reached, 'server')
      await isInstalled(file)
      })
  }

  test('bytes get lost all the time, and nobody has to do anything', async (t) => {
    const file = newScreen('holes')
    const before = readFileSync(file)
    const { port, unplug, holes } = pretendPort(file, { losesEvery: 100_000, missesStart: true })
    t.after(unplug)
    const found = await look(port, device)
    assert.ok(before.subarray(0, 0x90000).equals(found.copy))
    assert.ok(holes() > 3, `${holes()} holes`)
    const { reached } = await install(port, workFor(found))
    assert.equal(reached, 'server')
    await isInstalled(file)
  })

  test('starts the chip again when it stops answering', async (t) => {
    const file = newScreen('hangs')
    const before = readFileSync(file)
    const found = await look(portOn(t, file, { hangsAfter: 200_000 }), device)
    assert.ok(before.subarray(0, 0x90000).equals(found.copy))
  })

  test('writes nothing to what is not an E1003 or may be another one', async (t) => {
    const small = newScreen('small')
    const one = portOn(t, small, { isSmall: true })
    await assert.rejects(look(one, device), why('other-device'))

    const file = newScreen('unknown', new Uint8Array(0))
    const before = readFileSync(file)
    const port = portOn(t, file)
    const found = await look(port, device)
    assert.deepEqual([found.runs, found.wifi], ['unknown', null])
    const wifi = { name: 'Kastanje', password: PASSWORD }
    await assert.rejects(install(port, workFor(found, { wifi })), why('unsure'))
    await assert.rejects(install(port, workFor({ ...found, mac: '11:22:33:44:55:66' }, { wifi, isSure: true })), why('another'))
    assert.ok(readFileSync(file).equals(before))
  })

  test('says when the port is taken and when nobody answers', async (t) => {
    const file = newScreen('mute')
    await assert.rejects(look(portOn(t, file, { isTaken: true }), device), why('taken'))
    await assert.rejects(look(portOn(t, file, { cutAfter: 0 }), device), why('silent'))
  })
})

test('the cable was pulled out before anything was written, and in the middle', { skip: !QEMU || !IMAGE }, () => {
  assert.deepEqual([...new Set(stages)].sort(), ['half', 'other'])
})

test('no password and no key was written to the console', () => {
  for (const secret of [PASSWORD, KEY]) assert.ok(!written.some((line) => line.includes(secret)))
})
