import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { firstSettings } from '../src/manager.ts'
import { readSettings } from '../src/settings.ts'
import { connectOwnHome, throughHome } from '../src/supervisor.ts'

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

  writeFileSync(`${file}.ha.secret`, JSON.stringify({ url: 'http://192.168.0.7:8123', token: 'mine' }))
  connectOwnHome(file, homeWith('three'))
  assert.equal(secret().token, 'mine', 'another home stays as it is')
  writeFileSync(file, JSON.stringify({ port: 4180, screens: [] }))
  connectOwnHome(file, homeWith('three'))
  assert.equal(saved().connections, undefined)
})

test('only Home Assistant says who signed in there, and only an admin comes in', () => {
  const headers = { 'x-ingress-path': '/api/hassio_ingress/abc_D-1', 'x-remote-user-groups': 'system-users,system-admin' }
  const asked = (remoteAddress: string, more = {}, isHere = true) => throughHome({ socket: { remoteAddress }, headers: { ...headers, ...more } }, isHere)
  assert.deepEqual([asked('172.30.32.2'), asked('::ffff:172.30.32.2')], [headers['x-ingress-path'], headers['x-ingress-path']])
  for (const one of [
    asked('172.30.32.1'), asked('172.30.33.4'), asked('127.0.0.1'), asked('172.30.32.2', {}, false),
    asked('172.30.32.2', { 'x-remote-user-groups': 'system-users' }), asked('172.30.32.2', { 'x-remote-user-groups': undefined }),
    asked('172.30.32.2', { 'x-ingress-path': undefined }), asked('172.30.32.2', { 'x-ingress-path': '/"><script>' }),
  ]) assert.equal(one, null)
})
