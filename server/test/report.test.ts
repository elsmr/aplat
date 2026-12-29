import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keysIn, lately, remember, withoutKeys } from '../src/lately.ts'
import { reportOf } from '../src/report.ts'
import type { Facts } from '../src/report.ts'

const FACTS: Facts = {
  now: new Date('2026-12-29T12:00:00Z'), startedAt: new Date('2026-12-29T09:00:00Z'), aplat: '1.2.0', isContainer: true, memory: 187_000_000,
  screens: [
    { model: 'reterminal-e1003', panel: { width: 1872, height: 1404, shades: 2 }, isOnline: true, lastSeen: null, firmware: 'b5387e0 2026-12-28 22:10', battery: { power: 'charging', percent: 60 }, wifi: -61, troubles: { dentist: '"dentist" does not work.' } },
    { model: 'trmnl', panel: { width: 800, height: 480, shades: 2 }, isOnline: false, lastSeen: '2026-12-29T11:15:00Z', firmware: null, battery: null, wifi: null, troubles: {} },
  ],
  dashboards: [{ problem: null }, { problem: 'There is no index.html in "dentist".' }],
  connections: [{ kind: 'home-assistant', state: 'away' }],
  lines: [{ at: Date.parse('2026-12-29T11:59:30Z'), who: 'our-house', text: 'Home Assistant refuses the token' }],
}

test('it says what someone who helps has to know, and names nothing of the home but in the log', () => {
  const { about, log } = reportOf(FACTS)
  assert.match(about, /^Aplat 1\.2\.0 in Docker, started 3 h ago, 187 MB\n/)
  assert.ok(about.endsWith(`Screens
- reterminal-e1003 1872x1404, 2 greys, connected, firmware b5387e0 2026-12-28 22:10, charging 60%, Wi-Fi -61 dBm, a dashboard does not work
- trmnl 800x480, 2 greys, offline, last seen 45 min ago
Dashboards: 2, 1 cannot be shown
Connections
- home-assistant: offline`))
  assert.doesNotMatch(about, /dentist|our-house/)
  assert.match(log, /^\d\d:59:30 our-house: Home Assistant refuses the token$/)
})

test('no key gets into the log, whoever says it', () => {
  const keys = [
    { url: 'http://homeassistant.local:8123', token: 'eyJhbGciOiJIUzI1NiIs.made-up' }, { calendars: { Noor: 'webcal://calendar.example/ical/abc12.ics', Sam: 'https://calendar.example/ical/private-0123/basic.ics?key=a b' } },
    { address: 'https://api.example.org', key: 'sesame/open+now', send: 'X-Api-Key: {key}' }, { server: { issuer: 'https://login.example.org' }, client: { client_secret: 'client-secret-1' }, access: 'access-token-1', refresh: 'refresh-token-1' }, null,
  ].flatMap(keysIn)
  const quiet = (text: string) => withoutKeys(text, keys)
  assert.deepEqual([
    'Bearer eyJhbGciOiJIUzI1NiIs.made-up is wrong', 'webcal://calendar.example/ical/abc12.ics answered 404', 'GET /ical/private-0123/basic.ics?key=a%20b', 'wrong key: sesame/open+now', '?key=sesame%2Fopen%2Bnow', 'client-secret-1 access-token-1 refresh-token-1',
  ].map(quiet), ['Bearer … is wrong', '… answered 404', 'GET …', 'wrong key: …', '?key=…', '… … …'])
  const plain = 'Noor: http://homeassistant.local:8123 and https://api.example.org do not answer. X-Api-Key: {key}'
  assert.equal(quiet(plain), plain, 'names and addresses stay, as they were')
})

test('only the newest lines are remembered', () => {
  for (let i = 0; i < 250; i++) remember({ at: i, who: 'server', text: String(i) })
  assert.deepEqual([lately().length, lately()[0].text, lately().at(-1)!.text], [200, '50', '249'])
})
