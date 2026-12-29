import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes, verify } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { test } from 'node:test'
import { seal } from '../firmware/sign.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen } from './screen.ts'

const [OLD, NEW] = ['one 2026-01-01 10:00', 'two 2026-01-02 10:00']
const [PASSED, WRONG_SIGNATURE] = [1, 2]
const verdict = (which: number) => Buffer.of(16, which)
const wants = (at: number) => {
  const message = Buffer.of(15, 0, 0, 0, 0)
  message.writeUInt32LE(at, 1)
  return message
}

test('a screen refuses a firmware with a wrong signature, and takes the right one while its page goes on', async () => {
  await using aplat = await startAplat()
  const [owner, stranger] = [generateKeyPairSync('ed25519'), generateKeyPairSync('ed25519')]
  const body = randomBytes(40_000)
  const image = Buffer.concat([body, createHash('sha256').update(body).digest()])
  const release = (key: typeof owner.privateKey) => writeFileSync(`${aplat.file}.firmware`, seal(image, 2000, NEW, key))

  let got = Buffer.alloc(0)
  let isHalfway = false
  /** What the firmware does with an offer and its parts, see `protocol/src/release.rs`. */
  const hears = (data: Buffer) => {
    if (data[0] === 13) {
      const isOurs = verify(null, Buffer.concat([Buffer.from('reterminal-e1003'), data.subarray(65)]), owner.publicKey, data.subarray(1, 65))
      got = Buffer.alloc(0)
      return [isOurs ? wants(0) : verdict(WRONG_SIGNATURE)]
    }
    if (data[0] !== 14) return []
    assert.equal(data.readUInt32LE(1), got.length)
    got = Buffer.concat([got, data.subarray(5)])
    const isNow = !isHalfway && got.length > image.length / 2
    isHalfway ||= isNow
    return isNow ? [] : [wants(got.length)]
  }
  using screen = await addScreen(aplat, 'Kitchen', { firmware: OLD, hears })
  const { version } = await aplat.ask('dashboards/door', { version: null, files: files('Door', box(1)) })
  await aplat.ask('screens/kitchen', { dashboard: 'door' })
  await screen.shows('its page', hasBox(1))

  release(stranger.privateKey)
  await using browser = await openBrowser(aplat)
  await browser.comesIn()
  await browser.sees('Screens')
  await browser.open('screens/kitchen')
  await browser.press('Device')
  await browser.press('Update')
  await browser.sees('It is not signed with the key that this screen knows')
  assert.equal(got.length, 0)

  release(owner.privateKey)
  await browser.press('Try again')
  await aplat.until('half of it is there', () => isHalfway)
  await aplat.ask('dashboards/door', { version, files: files('Door', box(2)) })
  await screen.shows('a change meanwhile', hasBox(2))
  screen.send(wants(got.length))
  await aplat.says(/Version two 2026-01-02 10:00: starting/)
  assert.ok(got.equals(image))

  screen.startAgain(NEW)
  await aplat.says(/Version two 2026-01-02 10:00: trial/)
  screen.send(verdict(PASSED))
  await browser.sees('The new version works')
  await screen.shows('its page again', hasBox(2))
  assert.deepEqual(browser.errors(), [])
})
