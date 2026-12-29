import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { inOwnWords, lately, ownSentences, remember, sentencesIn } from '../src/lately.ts'
import { reportOf } from '../src/report.ts'
import type { Facts } from '../src/report.ts'

/** Everything that is of one home and of nobody else. */
const HOME = [
  'Noor', 'Kitchen of Noor', 'noor-week', 'Noor’s phone', 'light.noor_bedside', 'sensor.front_door_lock', 'MyWifi-5G Meire', 'Dentist at noon', 'Birthday of Sam', '10.77.3.122', '10.77.3.5:8123', 'fe80::1c2b', '84:F7:03:AA:BB:CC',
  'http://ourhouse.local:8123', 'https://calendar.example/ical/private-0123456789/basic.ics', 'eyJhbGciOiJIUzI1NiIs.eyJzdWIiOiIxMjM0NTY3', '0123456789abcdef'.repeat(4), 'ABCD-EFGH', 'jo@smith.net', 'Harbour Street 415', '52.5200', '/Users/jo/aplat',
  'Noor is offline', 'Noor: The calendar of Sam', 'connect ECONNREFUSED 10.77.3.5:8123', 'Hall screen',
]
/** What would show that a part of one came through. */
const TRACES = /noor|sam\b|jo\b|smith|meire|mywifi|dentist|birthday|harbour|bedside|front_door|10\.77|fe80|84:f7|ourhouse|ical\/|private-|eyJ|0123456789|abcd|efgh|52\.52|kitchen of|phone|hall/i

const facts = (more: Partial<Facts> = {}): Facts => ({
  now: new Date('2026-12-29T12:00:00Z'), startedAt: new Date('2026-12-29T09:00:00Z'), aplat: null, isContainer: true, form: 1, memory: 187_000_000, mayChange: true, screens: [], dashboards: [], connections: [], lines: [], sentences: [], examples: ['home', 'month'], apps: ['ha', 'norish'], ...more,
})

test('the sentences of our own source are found, and enough of them', async () => {
  assert.deepEqual(sentencesIn("say('It\\'s away') // 'not this one'\nneed(ok, `The ${a ? `calendar of ${b}` : 'x'} is ${c}.`) /* `nor this one` */"), [["It's away"], ['calendar of ', ''], ['The ', ' is ', '.']])
  assert.deepEqual(sentencesIn('`${a}: ${b}` `${a} on ${b}`'), [], 'nearly only gaps')
  const [all, src] = [await ownSentences(), new URL('../src/', import.meta.url)]
  assert.ok(all.length > 900, `only ${all.length}`)
  const known = new Set(all.map((parts) => parts.join('')))
  const plain = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts')).flatMap((name) => [...readFileSync(new URL(name, src), 'utf8').matchAll(/(?:say|new Error)\('([^'\\]{12,})'\)/g)].map(([, text]) => text))
  assert.ok(plain.length > 100)
  assert.deepEqual(plain.filter((text) => !known.has(text)), [])
})

test('a line of the log keeps our words and codes, and nothing that was filled in', async () => {
  const say = inOwnWords(await ownSentences())
  assert.deepEqual([
    'Page is open', 'The calendar "Noor" is offline: The calendar does not answer.', 'The calendar "Noor" is offline: The calendar answered 503.', 'Home Assistant is offline: connect ECONNREFUSED 10.77.3.5:8123', 'No sensors for "Hall screen" yet: no answer', 'Noor comes at noon', 'Noor: Sam',
    'Somebody wants to open Aplat in a new browser. The code is ABCD-EFGH', `Home Assistant is offline: ${'x'.repeat(2000)}`,
  ].map(say), ['Page is open', 'The calendar "…" is offline: The calendar does not answer.', 'The calendar "…" is offline: The calendar answered 503.', 'Home Assistant is offline: … ECONNREFUSED', 'No sensors for "…" yet: no answer', '…', '…',
    'Somebody wants to open Aplat in a new browser. The code is …', '…'])
})

test('no name, address, key, network or appointment comes through, from any place that can log or has a field', async () => {
  const sentences = await ownSentences()
  /** Every sentence that there is, with each of them in all of its gaps. */
  const said = sentences.flatMap((parts) => (parts.length > 1 ? HOME.map((secret) => parts.join(secret)) : []))
  const texts = [...HOME, ...said]
  const lines = texts.map((text, i) => ({ at: Date.parse('2026-12-29T11:00:00Z'), who: HOME[i % HOME.length], text }))
  assert.deepEqual(texts.filter((text) => !TRACES.test(text)), [], 'each line has something in it')
  const report = reportOf(facts({
    sentences, lines, aplat: 'Noor 1.2.3',
    screens: HOME.map((secret) => ({ id: secret, model: secret, turn: 0, panel: { width: 800, height: 480, shades: 2 }, isOnline: false, since: null, lastSeen: null, firmware: secret, battery: { power: secret, percent: 50 }, wifi: -60, dashboard: secret, dashboards: HOME, troubles: Object.fromEntries(HOME.map((one) => [one, `"${one}" does not work. ${secret}`])) })),
    dashboards: HOME.map((secret) => ({ id: secret, uses: { [secret]: [secret] }, needs: [{ isMany: false, isChosen: true }], problem: `There is no dashboard "${secret}" with a dashboard.json.`, isFromOthers: true })),
    connections: HOME.map((secret) => ({ name: secret, id: secret, kind: secret, state: secret, awaySince: null, problem: `Home Assistant is offline: ${secret}` })),
  }))
  assert.ok(report.length > 100_000, 'all of it was written')
  assert.deepEqual(report.split('\n').filter((line) => TRACES.test(line)).slice(0, 5), [])
})

test('it says what someone who helps has to know, in a text that a person can read', async () => {
  const report = reportOf(facts({
    aplat: '1.2.0', sentences: await ownSentences(),
    screens: [{ id: 'noor', model: 'reterminal-e1003', turn: 0, panel: { width: 1872, height: 1404, shades: 2 }, isOnline: true, since: '2026-12-29T11:15:00Z', lastSeen: null, firmware: 'b5387e0 2026-12-28 22:10', battery: { power: 'charging', percent: 60 }, wifi: -61.4, dashboard: 'dentist', dashboards: ['dentist', 'home'], troubles: { dentist: '"dentist" does not work. The page answered 404' } }],
    dashboards: [{ id: 'dentist', uses: { ha: ['states'], noor: [] }, needs: [], problem: null, isFromOthers: true }, { id: 'home', uses: {}, needs: [{ isMany: true, isChosen: false }, { isMany: false, isChosen: false }], problem: null, isFromOthers: false }],
    connections: [{ name: 'our-house', id: 'ha', kind: 'home-assistant', state: 'away', awaySince: '2026-12-29T11:59:30Z', problem: 'Home Assistant refuses the token' }],
    lines: [{ at: Date.parse('2026-12-29T11:59:30Z'), who: 'our-house', text: 'Home Assistant refuses the token' }, { at: Date.parse('2026-12-29T11:59:50Z'), who: 'noor', text: 'Screen is gone' }],
  }))
  assert.match(report, /^A report of Aplat\..*left out\.\n\nAplat\n  version 1\.2\.0, started 3 h ago\n/)
  assert.match(report, /\n  1: reterminal-e1003, 1872 by 1404, 2 shades, turned 0, connected since 45 min ago, firmware b5387e0 2026-12-28 22:10, power charging 60%, Wi-Fi -61 dBm, shows dashboard 1 of 2, dashboard 1: "…" does not work\. The page answered 404\n/)
  assert.match(report, /\nDashboards\n  1: their own, from someone else, uses ha and …\n  2: home, uses no app, 0 of 1 things chosen, all of 1 kinds\n/)
  assert.match(report, /\n  1: home-assistant, ha, away, since 30 s ago, Home Assistant refuses the token\n/)
  assert.match(report, /the newest last\n  30 s ago, connection 1: Home Assistant refuses the token\n  10 s ago, screen 1: Screen is gone\n$/)
  assert.match(reportOf(facts({ lines: [{ at: 0, who: 'server', text: 'Page is open' }] })), /The log is not in it, because Aplat did not find its own sentences\.\n$/)
})

test('only the newest lines are remembered', () => {
  for (let i = 0; i < 250; i++) remember({ at: i, who: 'server', text: String(i) })
  assert.deepEqual([lately().length, lately()[0].text, lately().at(-1)!.text], [200, '50', '249'])
})
