import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { devices } from '../../devices/devices.ts'
import { TABLE, firmwareAt, givenIn, hasBatteryOn, partsOf, runsOn, settingsPart, wifiOn } from '../src/parts.ts'
import { reachedIn } from '../src/install.ts'
import { nvsWith, seeedFlash } from './flash.ts'

const KEY = '0123456789abcdef'.repeat(4)
const link = { server: '192.168.1.10:4180', id: 'kitchen', key: KEY }
const wifi = { name: 'Zuhause 2,4 GHz é', password: 'a=b#c d!' }
const good = { ...link, wifi }
const linesOf = ({ data }: { data: Uint8Array }) => data.subarray(0, data.indexOf(0xff))
const device = devices['reterminal-e1003'].cable
const why = (name: string) => ({ name: 'Stuck', why: name })

const protocol = fileURLToPath(new URL('../../protocol', import.meta.url))
execFileSync('cargo', ['build', '--quiet', '--example', 'settings_image'], { cwd: protocol })
/** The code that makes the settings today checks them with the same `Settings::parse` as the firmware. */
const inRust = (lines: Uint8Array | string) => spawnSync(`${protocol}/target/debug/examples/settings_image`, { input: lines })

test('the firmware reads the settings, and they are what Rust would write', () => {
  const part = settingsPart(good)
  const { status, stdout } = inRust(linesOf(part))
  assert.equal(status, 0)
  assert.equal(part.address, 0x9000)
  assert.deepEqual(new Uint8Array(stdout), part.data)
})

test('what we refuse and what Rust refuses is the same', () => {
  const names = ['a', 'a'.repeat(32), 'a'.repeat(33), 'é'.repeat(16), 'é'.repeat(17), '']
  const passwords = ['1234567', '12345678', '1'.repeat(63), '1'.repeat(64)]
  const servers = ['ink.local:80', 'ink.local', ':80', 'a:0x50', 'a:65535', 'a:65536', `${'a'.repeat(64)}:1`, `${'a'.repeat(65)}:1`]
  const keys = [KEY, KEY.toUpperCase(), KEY.slice(1), KEY.replace('a', 'g')]
  const all = [
    ...names.map((name) => ({ ...good, wifi: { ...wifi, name } })), ...passwords.map((password) => ({ ...good, wifi: { ...wifi, password } })),
    ...servers.map((server) => ({ ...good, server })), ...keys.map((key) => ({ ...good, key })),
  ]
  for (const one of all) {
    const isTaken = inRust(`wifi=${one.wifi.name}\npassword=${one.wifi.password}\nserver=${one.server}\nid=${one.id}\nkey=${one.key}\n`).status === 0
    if (isTaken) settingsPart(one)
    else assert.throws(() => settingsPart(one), JSON.stringify(one))
  }
})

test('nothing can smuggle in a line', () => {
  assert.throws(() => settingsPart({ ...good, id: 'a\nserver=evil:1' }), why('link'))
  assert.throws(() => settingsPart({ ...good, wifi: { ...wifi, name: 'a\nserver=evil:1' } }), why('wifi-name'))
  assert.throws(() => settingsPart({ ...good, wifi: { ...wifi, password: '12345678\rid=x' } }), why('wifi-password'))
})

test('what Aplat gives is whole, or an error that does not show it', () => {
  const given = { ...link, version: '1.2.0' }
  assert.deepEqual(givenIn({ aplat: 'screen', ...given }), given)
  for (const wrong of [null, 'text', {}, { ...given, id: undefined }, { ...given, key: 5 }, { ...given, version: '../x' }, { ...given, server: 'http://a:1' }]) assert.throws(() => givenIn(wrong), why('link'))
  assert.throws(() => givenIn({ ...given, id: '' }), (error: Error) => !`${error.stack}${error.cause}`.includes(KEY))
})

test('finds the Wi-Fi of the old software, the newest one, and only a usable one', () => {
  assert.deepEqual(wifiOn(seeedFlash(nvsWith([wifi]))), wifi)
  assert.deepEqual(wifiOn(seeedFlash(nvsWith([{ name: 'old', password: 'old-password' }, wifi]))), wifi)
  assert.equal(wifiOn(seeedFlash(nvsWith([{ name: 'open', password: '' }]))), null)
  assert.equal(wifiOn(seeedFlash(new Uint8Array(0x7d000).fill(0xff))), null)
  assert.equal(wifiOn(new Uint8Array(0x90000).fill(0xff)), null)
  assert.equal(wifiOn(seeedFlash(crypto.getRandomValues(new Uint8Array(0x4000)))), null)
})

test('finds the Wi-Fi in our own settings, also when they are all that was written', () => {
  const flash = seeedFlash(nvsWith([{ name: 'old', password: 'old-password' }]))
  flash.set(settingsPart(good).data, 0x9000)
  assert.deepEqual(wifiOn(flash), wifi)
  assert.equal(runsOn(flash, flash.subarray(0x90000), device), 'half')
})

test('a screen without a battery stays one when it is installed again', () => {
  const flash = seeedFlash()
  assert.equal(hasBatteryOn(flash), true)
  const part = settingsPart({ ...good, hasBattery: false })
  assert.equal(inRust(linesOf(part)).status, 0)
  flash.set(part.data, 0x9000)
  assert.equal(hasBatteryOn(flash), false)
})

test('knows what runs, and guesses nothing', () => {
  const flash = seeedFlash()
  const software = flash.subarray(0x90000)
  assert.equal(firmwareAt(flash.subarray(TABLE), device), 0x90000)
  assert.equal(runsOn(flash, software, device), 'other')
  assert.equal(runsOn(flash, new TextEncoder().encode('.pio/libdeps/reterminal_e1002/'), device), 'unknown')
  assert.equal(runsOn(new Uint8Array(0x90000).fill(0xff), software, device), 'other')
  assert.equal(runsOn(new Uint8Array(0x90000).fill(0xff), new Uint8Array(0x10000).fill(0xff), device), 'unknown')
})

test('refuses an image that is not ours', async () => {
  await assert.rejects(partsOf(new Uint8Array(0x20000), good, device), why('image'))
  await assert.rejects(partsOf(seeedFlash(), good, device), why('image'))
})

test('the log says how far the screen got', () => {
  assert.equal(reachedIn('INFO - Wi-Fi joined\n'), null)
  assert.equal(reachedIn('INFO - Wi-Fi joined\nINFO - connected\n'), 'server')
  assert.equal(reachedIn('WARN - the battery is empty\n'), 'empty')
  assert.equal(reachedIn('WARN - no connection: NoWifi\n'), null)
  assert.equal(reachedIn('WARN - no connection: NoWifi\nWARN - no connection: NoWifi\n'), 'no-wifi')
  assert.equal(reachedIn('WARN - no connection: NoWifi\nWARN - no connection: WrongKey\n'), 'refused')
  assert.equal(reachedIn('WARN - no connection: Silent\nWARN - no connection: Closed\n'), 'no-server')
})
