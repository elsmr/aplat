import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import './temp.ts'
import { firstSettings } from '../src/manager.ts'
import { readSettings } from '../src/settings.ts'
import { baseIn, connectOwnHome, isThroughHome, withoutToken } from '../src/supervisor.ts'

const homeWith = (token: string) => ({ url: 'http://supervisor/core', token })

test('a new Aplat has the home that it runs in, with a new token at each start, and who took it away stays without', (t) => {
  const folder = mkdtempSync(`${tmpdir()}/supervisor-`)
  t.after(() => rmSync(folder, { recursive: true }))
  const file = `${folder}/screens.json`
  const saved = () => JSON.parse(readFileSync(file, 'utf8'))
  const secret = () => JSON.parse(readFileSync(`${file}.ha.secret`, 'utf8'))
  writeFileSync(file, firstSettings(file))
  connectOwnHome(file, homeWith('one'))
  assert.deepEqual(saved().connections, { ha: { kind: 'home-assistant', access: 'screens.json.ha.secret' } })
  assert.deepEqual([secret(), statSync(`${file}.ha.secret`).mode & 0o777], [homeWith('one'), 0o600])
  const settings = readSettings(readFileSync(file, 'utf8'), folder)
  assert.deepEqual([settings.isNew, [...settings.things.connections.keys()]], [false, ['ha']])
  const before = readFileSync(file, 'utf8')
  connectOwnHome(file, homeWith('two'))
  assert.deepEqual([secret(), readFileSync(file, 'utf8')], [homeWith('two'), before])

  assert.deepEqual(readdirSync(folder).toSorted(), ['screens.json', 'screens.json.ha.secret'])
  const copied = withoutToken(readFileSync(`${file}.ha.secret`, 'utf8'))
  assert.deepEqual(JSON.parse(copied), { url: 'http://supervisor/core' })
  writeFileSync(`${file}.ha.secret`, copied)
  connectOwnHome(file, homeWith('after a copy was put back'))
  assert.equal(secret().token, 'after a copy was put back')
  const other = JSON.stringify({ url: 'http://192.168.0.7:8123', token: 'mine' })
  assert.deepEqual([withoutToken(other), withoutToken('no JSON')], [other, 'no JSON'])

  writeFileSync(`${file}.ha.secret`, JSON.stringify({ url: 'http://192.168.0.7:8123', token: 'mine' }))
  connectOwnHome(file, homeWith('three'))
  assert.equal(secret().token, 'mine', 'another home stays as it is')
  writeFileSync(file, JSON.stringify({ port: 4180, screens: [] }))
  connectOwnHome(file, homeWith('three'))
  assert.equal(saved().connections, undefined)
})

test('only Home Assistant says who signed in there, and only an admin comes in', () => {
  const asked = (remoteAddress: string, groups: string | undefined = 'system-users,system-admin', isHere = true) => isThroughHome({ socket: { remoteAddress }, headers: { 'x-remote-user-groups': groups } }, isHere)
  assert.deepEqual([asked('172.30.32.2'), asked('::ffff:172.30.32.2')], [true, true])
  assert.deepEqual([asked('172.30.32.1'), asked('172.30.33.4'), asked('127.0.0.1'), asked('172.30.32.2', 'system-users'), asked('172.30.32.2', ''), asked('172.30.32.2', undefined, false)], Array(6).fill(false))
  assert.equal(isThroughHome({ socket: { remoteAddress: '172.30.32.2' }, headers: {} }, true), false)
})

test('the pages have the address that Home Assistant gives them', () => {
  assert.deepEqual(['/api/hassio_ingress/abc_D-1', undefined, '//elsewhere', '/"><script>', '/a/'].map((path) => baseIn({ 'x-ingress-path': path })), ['/api/hassio_ingress/abc_D-1/', '/', '/', '/', '/'])
})
