/** The conversation over the cable, with a screen that is not there but speaks with the code of the firmware. */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { TestContext } from 'node:test'
import '../../server/test/temp.ts'
import { devices } from '../../devices/devices.ts'
import { answersIn, lineOf, linesTo } from '../src/cable.ts'
import { connectBy, greet, knownPort, reachedIn } from '../src/install.ts'
import type { Settings } from '../src/parts.ts'
import { REACHED } from '../src/stuck.ts'
import { pretendPort } from './pretend.ts'
import { pretendScreen } from './screen.ts'

const folder = mkdtempSync(join(tmpdir(), 'cable-'))
after(() => rmSync(folder, { recursive: true }))

const KEY = '0123456789abcdef'.repeat(4)
const link = { server: '192.168.1.10:4180', id: 'kitchen', key: KEY }
const old = { server: '10.0.0.1:80', id: 'attic', key: 'f'.repeat(64) }
const wifi = { name: 'Kastanje', password: 'under the tree' }
const cafe = { name: 'Café <De Linde>', password: 'two espressi' }

const written: string[] = []
for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) console[name] = (...all: unknown[]) => { written.push(all.join(' ')) }

type Damages = NonNullable<Parameters<typeof pretendPort>[1]>['damages']
let count = 0
const plugIn = async (t: TestContext, settings: Settings | null, damages: Damages = {}) => {
  const file = join(folder, `${count++}.bin`)
  const { port, unplug } = pretendPort('', { program: pretendScreen(file, settings), damages })
  t.after(unplug)
  const met = await greet(port)
  assert.ok(met)
  t.after(met.cable.close)
  return { ...met, port, unplug, kept: () => readFileSync(file, 'latin1').replaceAll('\xff', '') }
}
/** Does something to the first line with these words, and to no other. */
const once = (t: TestContext, words: string, change: (line: string) => string) => {
  let isDone = false
  t.after(() => assert.ok(isDone, `${words} was never said`))
  return (text: string) => text.replace(new RegExp(`^.*${words}.*\n`, 'm'), (line) => {
    if (isDone) return line
    isDone = true
    return change(line)
  })
}
const gone = () => ''
const wrong = (line: string) => line.replace(/(.)\n$/, '~\n')

test('a new screen gets its networks, says what is wrong, and works in the end', async (t) => {
  const { cable, ready, kept } = await plugIn(t, { ...link, wifi: null, hasBattery: false })
  assert.equal(ready, 'new')
  assert.deepEqual(await cable.networks(), [
    { name: 'Kastanje', dbm: -48, canJoin: true }, { name: 'Café <De Linde>', dbm: -67, canJoin: true },
    { name: 'Buren', dbm: -71, canJoin: false }, { name: 'Full house', dbm: -80, canJoin: true },
  ])
  const before = kept()
  assert.equal(await connectBy(cable, { link, wifi: { ...wifi, password: 'over the tree' } }), 'password')
  assert.equal(await connectBy(cable, { link, wifi: { ...wifi, name: 'Buren' } }), 'security')
  assert.equal(await connectBy(cable, { link, wifi: { ...wifi, name: 'Elsewhere' } }), 'not-found')
  assert.equal(await connectBy(cable, { link, wifi: { name: 'Full house', password: 'no room left' } }), 'no-address')
  assert.equal(kept(), before, 'nothing is written before the Wi-Fi works')
  assert.equal(await connectBy(cable, { link, wifi: cafe }), 'server')
  assert.match(Buffer.from(kept(), 'latin1').toString(), /^battery=none\nwifi=Café <De Linde>\npassword=two espressi\nserver=192/)
})

test('the log has what the screen says, and never a password or a key', async (t) => {
  const { port, unplug } = pretendPort('', { program: pretendScreen(join(folder, 'log.bin'), { ...old, wifi: cafe }) })
  t.after(unplug)
  const log: string[] = []
  const met = await greet(port, undefined, (text) => { log.push(text) })
  t.after(met!.cable.close)
  assert.equal(await connectBy(met!.cable, { link, wifi }), 'server')
  for (const line of ['noted password', 'tried joined 192.168.1.20', 'kept', 'connected']) assert.ok(log.includes(line), `${line} is not in ${log.join('\n')}`)
  for (const secret of [KEY, old.key, wifi.password, cafe.password]) assert.ok(!log.join('\n').includes(secret))
})

test('says which version runs, also when the screen started long ago', async (t) => {
  const { cable } = await plugIn(t, null)
  assert.equal(await cable.version(), 'pretend 2026-12-29 01:00')
  assert.equal(await cable.hello(), 'new')
})

test('the log has whole lines, each once, and no noise', () => {
  const said: string[] = []
  const tell = linesTo((text) => { said.push(text) })
  for (const log of ['\x1b[32mINFO - conn', '\x1b[32mINFO - connected\x1b[0m\r\n\ufffd\x02x\nINFO - <0badcafe re', '\x1b[32mINFO - connected\x1b[0m\r\n\ufffd\x02x\nINFO - <0badcafe ready 1 set\n']) tell(log)
  assert.deepEqual(said, ['connected', 'ready 1 set'])
})

test('a screen that has Aplat already gets another one without an installation, and keeps the rest', async (t) => {
  const { cable, ready, kept } = await plugIn(t, { ...old, wifi, hasBattery: false })
  assert.equal(ready, 'set')
  const steps: string[] = []
  assert.equal(await connectBy(cable, { link }, ({ step }) => { if (steps.at(-1) !== step) steps.push(step) }), 'server')
  assert.deepEqual(steps, ['join', 'reach'])
  for (const line of ['wifi=Kastanje', 'password=under the tree', 'battery=none', `key=${KEY}`]) assert.ok(kept().includes(`${line}\n`), line)
})

test('says when Aplat does not answer or does not know the screen', async (t) => {
  const { cable } = await plugIn(t, null)
  assert.equal(await connectBy(cable, { link: { ...link, server: '192.168.1.99:4180' }, wifi }), 'no-server')
  assert.equal(await connectBy(cable, { link: { ...link, id: 'attic' } }), 'refused')
  assert.equal(await connectBy(cable, { link }), 'server')
})

test('a line that got lost or damaged, in either direction, is said again', async (t) => {
  for (const change of [gone, wrong]) {
    for (const words of ['ready', 'networks 4', 'network -67', 'noted password', 'tried', 'kept']) {
      const { cable } = await plugIn(t, null, { fromScreen: once(t, words, change) })
      assert.equal((await cable.networks()).length, 4, words)
      assert.equal(await connectBy(cable, { link, wifi }), 'server', words)
    }
    for (const words of ['hello', 'networks', 'set password', 'try', 'keep']) {
      const { cable } = await plugIn(t, null, { toScreen: once(t, words, change) })
      assert.equal((await cable.networks()).length, 4, words)
      assert.equal(await connectBy(cable, { link, wifi }), 'server', words)
    }
  }
})

test('nobody gets stuck when an answer never comes', async (t) => {
  const { cable } = await plugIn(t, null, { fromScreen: (text) => text.replace(/^.*(networks \d|noted).*\n/gm, '') })
  assert.equal((await cable.networks()).length, 4, 'what was heard is shown')
  await assert.rejects(connectBy(cable, { link, wifi }), { name: 'Stuck', why: 'not-kept' })
})

test('older firmware and other software do not answer, and the port is free again', async (t) => {
  for (const program of [['cat', '/dev/null'], ['cat']] as const) {
    const { port, unplug } = pretendPort('', { program })
    t.after(unplug)
    assert.equal(await greet(port, 2), null)
    assert.equal(port.readable, null)
  }
})

test('a password that cannot be right is not even sent, and a cable that is pulled out is said', async (t) => {
  const { cable, unplug } = await plugIn(t, null)
  await assert.rejects(connectBy(cable, { link, wifi: { ...wifi, password: 'short' } }), { name: 'Stuck', why: 'wifi-password' })
  unplug()
  await assert.rejects(cable.networks(), { name: 'Stuck', why: 'cut-off' })
})

test('the log says why there is no Wi-Fi, and waits until the whole network was looked through', () => {
  const said = (words: string) => `INFO - ${lineOf(words).replace('>', '<')}`
  const lost = 'WARN - no connection: NoServer\n'
  assert.deepEqual(answersIn(`${said('ready 1 set')}${said('wifi password').replace('pass', 'pasS')}\x1b[0m${said('kept').trim()}`), ['ready 1 set'])
  assert.equal(reachedIn(said('wifi password')), 'password')
  assert.equal(reachedIn(said('wifi not-found') + said('wifi joined 192.168.0.20')), null)
  assert.equal(reachedIn(said('ready 1 set') + lost + lost), null)
  assert.equal(reachedIn(`${said('ready 1 set')}${lost}${lost}INFO - knocks at [1]\nINFO - knocks at [2]\n`), null)
  assert.equal(reachedIn(`${said('ready 1 set')}${lost}${lost}INFO - knocks at [1]\n${lost}`), 'no-server')
  assert.equal(reachedIn(lost + lost), 'no-server')
})

test('the page and the glass use the same words', () => {
  const glass = readFileSync(new URL('../../protocol/src/notice.rs', import.meta.url), 'utf8')
  const wordsOf = (name: string) => glass.match(new RegExp(`Self::${name} => \\[\\s*"([^"]+)",\\s*"([^"]+)"`))!.slice(1)
  for (const [reached, name] of [['not-found', 'NotFound'], ['security', 'Security'], ['no-address', 'NoAddress'], ['no-server', 'Server'], ['refused', 'Stranger']] as const) assert.deepEqual([...REACHED[reached]], wordsOf(name))
  for (const [reached, name] of [['no-wifi', 'Wifi'], ['password', 'Password']] as const) assert.equal(REACHED[reached][0], wordsOf(name)[0])
})

test('goes on by itself only with one screen that the browser knows', async (t) => {
  const port = (usbVendorId: number, usbProductId: number) => ({ getInfo: () => ({ usbVendorId, usbProductId }) })
  const [screen, other] = [port(0x1a86, 0x7522), port(0x303a, 0x1001)]
  let known: object[] = []
  Object.defineProperty(navigator, 'serial', { configurable: true, value: { getPorts: async () => known } })
  t.after(() => { delete (navigator as { serial?: unknown }).serial })
  for (const [ports, one] of [[[], null], [[other], null], [[other, screen], screen], [[screen, port(0x1a86, 0x7522)], null]] as const) {
    known = [...ports]
    assert.equal(await knownPort(devices['reterminal-e1003'].cable), one)
  }
})

test('no password and no key was written to the console', () => {
  for (const secret of [wifi.password, cafe.password, KEY]) assert.ok(!written.some((line) => line.includes(secret)))
})
