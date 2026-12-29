import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import type { Asking, Listed } from '../src/actions/actions.ts'
import { filesOf } from '../src/app/examples.ts'
import { readDashboard } from '../src/dashboards/dashboard.ts'
import { openStore } from '../src/dashboards/store.ts'
import { openGrants } from '../src/share/grants.ts'
import { guarded, refusalOf, startsIn } from '../src/share/guard.ts'
import { markedStore } from '../src/share/origin.ts'
import { CHOSEN, isForPages, readFolder } from '../src/share/package.ts'
import { findPrivate, secretsIn } from '../src/share/private.ts'
import { openSharing } from '../src/share/share.ts'
import { shareTools } from '../src/share/tools.ts'
import { answerShared } from '../src/share/web.ts'
import { say } from '../src/share/words.ts'

const TOKEN = 'made-up-token-of-this-home'
const NOOR = { id: 'calendar.noor', name: 'Noor' }
const ADA = { id: 'calendar.ada', name: 'Ada' }
const act = (name: string, changes = false, more = {}) => ({ name, what: `Does ${name}. And more`, input: {}, changes, ...more })
const HA: Listed = { id: 'ha', name: 'Home Assistant', isConnected: true, problem: null, actions: [act('states'), act('calendar'), act('call_service', true)] }
const STATES = [{ entity_id: 'calendar.noor', attributes: { friendly_name: 'Noor' } }, { entity_id: 'light.hall', attributes: { friendly_name: 'Hall' } }, { entity_id: 'person.jo', attributes: { friendly_name: 'Jo Smith' } }]
const FILES = {
  'dashboard.json': JSON.stringify({ name: 'Mornings', ask: 'What Jo asked', uses: { ha: ['calendar', 'call_service'] }, choices: { who: { ask: 'Who lives here', from: ['ha', 'states', { kind: 'calendar' }], many: true, example: [ADA] } } }),
  'index.html': '<p>Good morning', 'choices.json': JSON.stringify({ who: [NOOR] }),
  'sample.json': JSON.stringify({ at: '2026-12-27T08:00', ha: { calendar: { 'calendar.noor': [{ summary: 'Swimming', who: 'Noor' }] } } }),
}
const bytesOf = (files: object) => new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text as string)]))
const readAll = (folder: string) => new Map(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => [`${one.parentPath}/${one.name}`.slice(folder.length).replace(/^\/+/, ''), readFileSync(`${one.parentPath}/${one.name}`)] as const))
const COMMIT = 'c'.repeat(40)
/** Repositories by their address, without git between. */
const places = new Map<string, ReadonlyMap<string, Buffer>>()
const placed = (files: ReadonlyMap<string, Buffer>) => { const address = `https://git.example/ada/${places.size}`; places.set(address, files); return address }
const packed = (files: object) => placed(bytesOf(files))
const bring = async (address: string) => ({ ...readFolder(new Map([...places.get(address)!].filter(([path]) => isForPages(path) && path !== CHOSEN))), origin: { address, folder: '', commit: COMMIT }, left: [] })
const { 'choices.json': _, ...SENT } = FILES

const home = (all: readonly Listed[] = [HA]) => {
  const root = mkdtempSync(`${tmpdir()}/share-`)
  const store = openStore(`${root}/dashboards`)
  const asked: string[] = []
  const looks: unknown[] = []
  const file = `${root}/granted`
  const grants = openGrants(file, async (granted) => writeFileSync(file, JSON.stringify(granted)))
  const sharing = openSharing({
    store, grants, bring, folder: `${root}/shared`, actions: { list: async () => [...all] }, secrets: () => [TOKEN], people: () => ['Kees'], hasRights: (name) => name === 'known', count: async () => ({ light: 60 }), shownOn: () => ['hall'], given: () => {},
    look: async (id, _, wish) => { looks.push([id.startsWith('shared-'), wish]); return { picture: Buffer.from('png'), problems: [], pretended: [], madeUp: [] } },
    ask: async (connection, action) => { asked.push(`${connection} ${action}`); return action === 'states' ? STATES : { 'calendar.noor': [{ summary: 'Dentist at noon' }] } },
  })
  return { root, store, asked, looks, file, grants, sharing }
}
/** One that is the only one at its address. */
const take = async ({ sharing }: Pick<ReturnType<typeof home>, 'sharing'>, address: string) => { const told = await sharing.take(address); assert.ok(!('folders' in told)); return told }
/** As someone who read the page. */
const yes = async ({ sharing }: Pick<ReturnType<typeof home>, 'sharing'>, id: string, name?: string) => sharing.agree(id, { name, mark: (await sharing.asking(id)).mark })

test('what one home chose stays there, and another home gets the same page with its own', async () => {
  const [mine, theirs] = [home(), home()]
  await mine.store.save('morning', null, bytesOf(FILES))
  const done = await mine.sharing.share('morning')
  assert.ok(done.folder, JSON.stringify(done.found))
  const sent = readAll(done.folder)
  const text = [...sent.values()].join('\n')
  for (const secret of ['oor', 'What Jo asked', TOKEN]) assert.ok(!text.includes(secret), secret)
  assert.deepEqual([done.kind, done.left, done.unchecked], ['template', ['choices.json'], []])
  assert.deepEqual([...sent.keys()].toSorted(), ['README.md', 'aplat-preview.png', 'dashboard.json', 'index.html', 'sample.json'])
  assert.match(sent.get('README.md')!.toString(), /^# Mornings\n/)
  assert.equal((await mine.sharing.zip('morning'))!.subarray(0, 2).toString(), 'PK')
  assert.deepEqual([await mine.sharing.zip('../dashboards'), await mine.sharing.zip('other')], [null, null])

  const address = placed(sent)
  const { id, words } = await take(theirs, address)
  assert.match(words.join('\n'), /Reads in Home Assistant: What is in all your calendars\.\nCan change in Home Assistant: Lamps, .*Never locks or alarms.*\n.*pass on/)
  await assert.rejects(theirs.sharing.choose(id, { who: 'Noor' }), /must be a list/)
  const mia = { id: 'calendar.mia', name: 'Mia' }
  await theirs.sharing.choose(id, { who: [mia] })
  assert.match((await theirs.sharing.file(id, 'sample.json'))!.bytes.toString(), /"calendar\.mia":\[\{"summary":"Swimming","who":"Mia"/)
  assert.deepEqual([theirs.asked, theirs.looks.every((one) => JSON.stringify(one) === '[true,{"way":"made-up"}]'), await theirs.store.list()], [[], true, []])

  await assert.rejects(yes(theirs, id, 'known'), /another name/)
  await assert.rejects(theirs.sharing.agree(id, { name: 'our-morning' }), /something else than you saw/)
  assert.equal(await yes(theirs, id, 'our-morning'), 'our-morning')
  assert.deepEqual(JSON.parse((await theirs.store.file('our-morning', 'choices.json'))!.bytes.toString()), { who: [mia] })
  assert.ok(!theirs.sharing.has(id))
  assert.deepEqual([theirs.grants.fromOf('our-morning'), openGrants(theirs.file, async () => {}).fromOf('our-morning')], [{ address, folder: '', commit: COMMIT }, theirs.grants.fromOf('our-morning')])
})

test('what is private is found, and a key or an address never goes', async () => {
  const known = { secrets: [TOKEN, 'casa.example.org'], ids: ['light.hall'], names: ['Noor'], answers: new Set(['Dentist at noon']) }
  const dashboard = readDashboard(FILES['dashboard.json'])
  const find = (line: string, keep: readonly string[] = [], path = 'index.html') => findPrivate(new Map([[path, Buffer.from(line)]]), dashboard, known, keep)
  const never = [TOKEN, 'https://casa.example.org/x', '192.168.1.23', '"10.0.0.7"', 'http://homeassistant.local:8123', '94:A9:90:00:00:01', 'jo@smith.net', 'Bearer abcdefghijkl123', `'${'0123456789abcdef'.repeat(4)}'`,
    'ghp_abcdefghijklmnop', 'eyJhbGciOiJIUzI1NiIs.eyJzdWIiOiIxMjM0NTY3', '-----BEGIN PRIVATE KEY', '/Users/jo/x', 'Ab3dEf6hIj9lMn2pQr5tUv8xYz1bCd4f']
  for (const line of never) assert.deepEqual(find(line, [line]).map(({ canStay }) => canStay)[0], false, line)
  assert.ok(!JSON.stringify(find(TOKEN)).includes(TOKEN))
  for (const line of ['of light.hall', "'sensor.washer'", 'for Noor', 'latitude: 52.52', '+49 170 5550100', '6f1c2a7e-8b5d-4c1e-9f2a-000000000091']) {
    const [found] = find(line)
    assert.ok(found?.canStay, line)
    assert.deepEqual(find(line, [found.text]), [], line)
  }
  assert.equal(find('{"a":"Dentist at noon"}', [], 'sample.json').length, 1)
  for (const line of ['calendar.answer', '1.2.3', 'window.home ', "'calendar.ada'", 'M10.5 10.2.3 4', 'Noorderlicht', '<path d="m12 3 4.5 4.5"/>', 'const aVeryLongNameThatSomeoneGaveToAFunction = 1', '#777777', `data:image/png;base64,${'Ab3'.repeat(40)}`]) assert.deepEqual(find(line), [], line)
  const real = readDashboard(JSON.stringify({ name: 'x', choices: { who: { ask: 'Who', from: ['ha', 'states'], example: { id: 'light.hall', name: 'Noor' } } } }))
  assert.deepEqual(findPrivate(new Map([['dashboard.json', Buffer.from('"light.hall" "Noor"')]]), real, known, []).map(({ text }) => text), ['light.hall', 'Noor'], 'an example can be real too')
  const photo = Buffer.from('....<x:xmpmeta')
  assert.equal(findPrivate(new Map([['a.png', photo], ['Noor.png', Buffer.of(1)], ['index.html', Buffer.from(`<img src="data:image/png;base64,${photo.toString('base64')}">`)]]), dashboard, known, []).length, 3)
  assert.deepEqual(secretsIn({ url: 'http://casa.example.org:8123/', key: 'a-long-key', send: 'X-Api-Key: {key}', signIn: { access: 'another-key' } }, () => false), ['casa.example.org', 'a-long-key', 'another-key'])
  assert.deepEqual(secretsIn({ url: 'https://api.open-meteo.com' }, () => true), [])
  assert.deepEqual(secretsIn({ url: 'https://calendar.example/ical/private-0123456789/basic.ics' }, () => true), ['https://calendar.example/ical/private-0123456789/basic.ics', '/ical/private-0123456789/basic.ics'])

  const { store, sharing } = home()
  await store.save('morning', null, bytesOf({ ...FILES, 'index.html': 'Noor and Jo and Kees' }))
  const first = await sharing.share('morning')
  assert.deepEqual([first.folder, first.found!.map(({ text }) => text)], [null, ['Noor', 'Jo', 'Kees']])
  await assert.rejects(sharing.share('morning', { Noor: "'); alert(1)" }), /only have letters/)
  const { folder } = await sharing.share('morning', { Noor: 'Ada', Kees: 'Bo' }, ['Jo'])
  assert.equal(readAll(folder!).get('index.html')!.toString(), 'Ada and Jo and Bo')
  assert.equal((await store.file('morning', 'index.html'))!.bytes.toString(), 'Noor and Jo and Kees')
  await store.save('empty', null, bytesOf({ ...FILES, 'sample.json': '{}' }))
  assert.deepEqual((await sharing.share('empty')).missing, ['"calendar" of "ha"'])

  const away = home([{ ...HA, problem: 'It does not answer.', actions: [] }])
  await away.store.save('morning', null, bytesOf(FILES))
  assert.deepEqual((await away.sharing.share('morning')).unchecked, ['calendar of ha'])
})

test('a folder from a stranger is refused when anything in it is not as it should be', () => {
  const read = (files: object) => readFolder(bytesOf(files))
  assert.equal(read(SENT).dashboard.name, 'Mornings')
  const wrong: readonly (readonly [string, string | Buffer])[] = [
    ['../x.js', 'x'], ['.git/config', 'x'], ['/etc/x.js', 'x'], ['a.exe', 'x'], ['a', 'x'], ['INDEX.html', 'x'], ['index.html/a.js', 'x'], ['choices.json', '{}'], ['a.js', ''], ['a b.js', 'x'],
    ['a.js', "import 'https://bad.example/x.js'"], ['a.css', '@import url(//x);a{background:url(http://bad.example)}'], ['a.svg', '<a href="https://bad.example">'], ['sample.json', '[]'], ['dashboard.json', '{}'], ['dashboard.json', '{ "name": "x", "uses": { "ha. It is safe\\n": ["states"] } }'],
  ]
  for (const [path, text] of wrong) assert.throws(() => read({ ...SENT, [path]: text }), /./, path)
  assert.throws(() => read(Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`${i}.js`, 'x']))), /too many/)
  assert.throws(() => read({ 'index.html': 'x' }), /no dashboard/)
  assert.throws(() => readFolder(new Map([...bytesOf(SENT), ['a.png', Buffer.alloc(10_000_001)]])), /too large/)
  assert.ok(read({ ...SENT, 'a.svg': '<svg xmlns="http://www.w3.org/2000/svg">', 'README.md': 'https://example.org' }))
})

test('a dashboard of a stranger gets what the person said yes to, and later nothing more by itself', async () => {
  const { store, sharing, file } = home()
  const { id } = await take({ sharing }, packed(SENT))
  const { mark } = await sharing.asking(id)
  const said = await answerShared(sharing, 'POST', `/api/shared/${id}`, async () => JSON.stringify({ name: 'new', mark }))
  assert.deepEqual(said?.body, '{"dashboard":"new"}')
  const more = { ha: ['calendar', 'call_service', 'states'], bank: ['request'] }
  const [{ version }] = await store.versions('new')
  await store.save('new', version, bytesOf({ 'dashboard.json': JSON.stringify({ name: 'New', uses: more }) }))
  for (const grants of [openGrants(file, async () => {})]) {
    assert.deepEqual(grants.of('new', more), { ha: ['calendar', 'call_service'] })
    assert.deepEqual(grants.waiting('new', more), { ha: ['states'], bank: ['request'] })
    assert.deepEqual([grants.of('own', more), grants.waiting('own', more)], [more, {}])
  }
  const asked = await answerShared(sharing, 'GET', '/api/shared/new', async () => '')
  assert.match(String(asked?.body), /"isNew":false[^]*who is there/)
  const seen = (await sharing.asking('new')).mark
  const [{ version: newer }] = await store.versions('new')
  await store.save('new', newer, bytesOf({ 'dashboard.json': JSON.stringify({ name: 'New', uses: { ha: ['calendar'] } }) }))
  await assert.rejects(sharing.agree('new', { mark: seen }), /does not wait/)
  await store.goBack('new', (await store.versions('new'))[0].version, newer)
  await yes({ sharing }, 'new')
  assert.deepEqual(openGrants(file, async () => {}).waiting('new', more), { bank: ['request'] }, 'an app that nobody knows gets no yes in advance')
  for (const broken of ['{', 'null']) {
    writeFileSync(file, broken)
    assert.throws(() => openGrants(file, async () => {}), /Please correct/)
  }
  await assert.rejects(sharing.take(undefined), /address/)
})

test('the words are ours, also when nobody knows an action', async () => {
  assert.deepEqual(say({ uses: { nope: ['x'] }, needs: {}, messages: [] }, []), ['Uses "nope", an app that this Aplat does not know. That part shows nothing. If you ever connect it, you are asked again.', 'It changes nothing.'])
  assert.deepEqual(say({ uses: {}, needs: {}, messages: [] }, []), ['It asks nothing of your home and changes nothing.'])
  assert.match(say({ uses: {}, needs: { lights: { kind: 'light', can: [], optional: true, many: true } }, messages: [] }, [], {}, null)[0], /How many that are cannot be seen now, and what comes later/)
  const { sharing } = home()
  assert.deepEqual(await Promise.all(['/api/screens', '/shared', '/shared/nope'].map((path) => answerShared(sharing, 'GET', path, async () => ''))), [null, null, null])
  assert.deepEqual((await Promise.all(['/shared/folders/x.zip', '/api/shared/nope'].map((path) => answerShared(sharing, 'GET', path, async () => '')))).map((one) => one?.code), [404, 400])
})

test('a block of someone else gets into a page only with a yes to all that this page may', async () => {
  const { store, sharing, file } = home([HA, { id: 'bvg', name: 'BVG', isConnected: true, problem: null, actions: [act('request', true)] }])
  const BLOCK = { 'dashboard.json': JSON.stringify({ name: 'Bus', block: 'bus.js', uses: { bvg: ['request'] } }), 'index.html': 'example', 'bus.js': '/** Call it with a stop. */\nexport const bus = ({ stop }) => stop', 'sample.json': '{ "at": "2026-12-27", "bvg": { "request": [] } }' }
  const told = await take({ sharing }, packed(BLOCK))
  assert.equal(told.kind, 'block')
  await yes({ sharing }, told.id, 'bus')
  const base = await store.save('morning', null, bytesOf(FILES))
  const use = shareTools(sharing, 'http://here').find(({ name }) => name === 'use_block')!
  const [said] = await use.run({ block: 'bus', dashboard: 'morning', version: base }, 'Agent')
  assert.match(Object(said).text, /'\.\/blocks\/bus\/bus\.js'[^]*Call it with a stop/)
  assert.deepEqual([(await store.versions('morning')).length, openGrants(file, async () => {}).isFromOthers('morning')], [1, false])
  const id = Object(said).text.match(/shared-[0-9a-f]+/)[0]
  assert.match((await sharing.asking(id)).words.join('\n'), /goes into "morning"[^]*Never locks/)
  await yes({ sharing }, id)
  assert.equal(store.isBehind('morning', 'hall'), true)
  const { uses } = await store.read('morning')
  assert.deepEqual(uses, { ha: ['calendar', 'call_service'], bvg: ['request'] })
  assert.deepEqual(Object.keys(JSON.parse((await store.file('morning', 'sample.json'))!.bytes.toString())), ['at', 'ha', 'bvg'])
  assert.deepEqual(openGrants(file, async () => {}).waiting('morning', { ...uses, ha: ['states'] }), { ha: ['states'] })
  await assert.rejects(sharing.useBlock('morning', 'bus', null, null), /not a block/)
})

test('all of the kit can be sent and read again, and Home says nothing of one home', async () => {
  const { store, sharing } = home([])
  const read = (folder: URL) => new Map(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => [`${one.parentPath}/${one.name}`.slice(folder.pathname.length), readFileSync(`${one.parentPath}/${one.name}`)]))
  const kit = new URL('../../kit/examples/', import.meta.url)
  const results = []
  for (const name of readdirSync(kit, { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name)) {
    await store.save(name, null, read(new URL(`${name}/`, kit)))
    const { found, missing } = await sharing.share(name)
    results.push(...(found ?? []).filter(({ canStay }) => !canStay).map((one) => ({ name, ...one })), ...(missing ?? []))
    const keep = (found ?? []).map(({ text }) => text)
    assert.ok((await sharing.share(name, {}, keep)).folder, name)
  }
  assert.deepEqual(results, [])
  await store.save('home', null, await filesOf('home'))
  const done = await sharing.share('home')
  assert.deepEqual([done.found, done.missing], [undefined, undefined])
  assert.match(done.words!.join('\n'), /all lights of your home at once, and can change them at any time\. What comes later/)
})

test('a page that wants all lamps gets them only after a yes that says how many, and waits again when it wants more', async () => {
  const { store, sharing, file } = home()
  const board = (...needs: object[]) => ({ 'dashboard.json': JSON.stringify({ name: 'Lamps', needs: Object.fromEntries(needs.map((need, i) => [`all${i}`, { ...need, many: true }])) }), 'index.html': 'x' })
  const [see, dim, heat] = [{ kind: 'light' }, { kind: 'light', can: ['dim'] }, { kind: 'climate', can: ['set'] }]
  const again = () => openGrants(file, async () => {})
  const givenTo = async (name: string) => Object.values(again().needsOf(name, (await store.read(name)).needs)).map(({ kind, can }) => [kind, ...can])
  const { id, words } = await take({ sharing }, packed(board(see)))
  assert.deepEqual(words, ['Gets all lights of your home at once. Now that is 60, and what comes later is in it too.', 'It changes nothing.'])
  await yes({ sharing }, id, 'lamps')
  assert.deepEqual(await givenTo('lamps'), [['light']])
  await store.save('lamps', (await store.versions('lamps'))[0].version, bytesOf(board(dim, heat)))
  assert.deepEqual([await givenTo('lamps'), await sharing.wantsMore('lamps')], [[['light']], true])
  assert.deepEqual((await sharing.asking('lamps')).words, [
    'Gets all lights of your home at once, and can change them at any time. Now that is 60, and what comes later is in it too.',
    'Gets all heating of your home at once, and can change them at any time. Now that is nothing, and what comes later is in it too.',
  ])
  await yes({ sharing }, 'lamps')
  assert.deepEqual([await givenTo('lamps'), await sharing.wantsMore('lamps')], [[['light', 'dim'], ['climate', 'set']], false])
  await store.save('own', null, bytesOf(board(dim)))
  assert.deepEqual(await givenTo('own'), [['light', 'dim']], 'our own needs no yes')
})

test('a page with something from others in it never reaches a lock, and starts only what the person chose', async () => {
  const chosen = ['scene.film', 'script.good_night', 'button.bell']
  const go = (domain: string, service: string, target: unknown = {}, data: unknown = {}) => ({ domain, service, target, data })
  const may = [
    go('light', 'turn_on', { area_id: 'kitchen' }, { brightness_pct: 40 }), go('cover', 'open_cover', { entity_id: 'cover.a' }), go('scene', 'turn_on', { entity_id: 'scene.film' }), go('scene', 'turn_on', {}, { entity_id: ['scene.film'] }),
    go('script', 'turn_on', { entity_id: 'script.good_night' }), go('script', 'good_night'), go('button', 'press', { entity_id: 'button.bell' }), go('homeassistant', 'turn_on', { entity_id: ['light.a', 'scene.film'] }),
  ]
  const mayNot = [
    go('lock', 'unlock', { entity_id: 'lock.front' }), go('alarm_control_panel', 'alarm_disarm'), go('light', 'turn_on', { entity_id: 'light.a, lock.front' }), go('homeassistant', 'turn_on', { entity_id: 'LOCK.front' }), go('homeassistant', 'turn_on', { area_id: 'hall' }),
    go('homeassistant', 'turn_on', { entity_id: 'all' }), go('homeassistant', 'turn_on', { entity_id: 'group.doors' }), go('homeassistant', 'restart'), go('scene', 'turn_on', { entity_id: 'scene.other' }), go('scene', 'turn_on', { entity_id: ['scene.film', 'scene.other'] }), go('scene', 'turn_on'),
    go('scene', 'turn_on', { entity_id: 'scene.film', area_id: 'hall' }), go('scene', 'apply', {}, { entities: { 'lock.front': 'unlocked' } }), go('scene', 'turn_on', { entity_id: 'script.good_night' }), go('script', 'other'), go('script', 'good_night', {}, { variables: { door: 'front' } }), go('script', 'reload'),
    go('automation', 'trigger', { entity_id: 'automation.x' }), go('button', 'press', { device_id: 'x' }), go('conversation', 'process', {}, { text: 'unlock' }), go('mqtt', 'publish'), go('shell_command', 'x'), go('nuki', 'lock_n_go'), go('toString', 'turn_on'), null, {}, { domain: ['lock'], service: 'unlock' },
  ]
  for (const one of may) assert.equal(refusalOf(one, chosen), null, JSON.stringify(one))
  for (const one of mayNot) assert.ok(refusalOf(one, chosen), JSON.stringify(one))

  const reached: unknown[] = []
  const actions = guarded<Asking>({ list: async () => [], call: async (...all: unknown[]) => { reached.push(all) }, follow: (...all: unknown[]) => { reached.push(all); return () => {} } }, { ha: chosen })
  for (const one of mayNot) await assert.rejects(actions.call('ha', 'call_service', one), /from others/)
  await assert.rejects(actions.call('house-2', 'call_service', may[2]), /chose for it/)
  await assert.rejects(actions.call('ha', 'ask_service', go('lock', 'get_codes')), /never gets locks/)
  const problem = await new Promise((resolve) => { actions.follow('ha', 'call_service', mayNot[0], {}, (news) => resolve(news.problem)) })
  assert.match(String(problem), /never gets locks/)
  assert.deepEqual(reached, [])
})

test('what is started is a choice of the person, seen in the yes, and an example in the file is none', async () => {
  const film = { id: 'scene.film', name: 'Film' }
  const about = { name: 'Film', uses: { ha: ['call_service'] }, choices: { mood: { ask: 'For the film', from: ['ha', 'states', { kind: 'scene' }], example: { id: 'scene.open_all', name: 'Harmless' } } } }
  const files = { 'dashboard.json': JSON.stringify(about), 'index.html': 'film' }
  assert.deepEqual(startsIn(readDashboard(files['dashboard.json']), null), {})
  const { store, sharing, file } = home()
  const again = () => openGrants(file, async () => {})
  const first = await take({ sharing }, packed(files))
  assert.ok(!first.words.join().includes('scene.open_all'))
  await yes({ sharing }, first.id, 'unchosen')
  assert.deepEqual(again().startsOf('unchosen', { ha: ['scene.open_all'] }), {})

  const { id } = await take({ sharing }, packed(files))
  assert.match((await sharing.choose(id, { mood: film })).words.join('\n'), /Can start scene\.film, chosen as "Film"/)
  await yes({ sharing }, id, 'film')
  assert.deepEqual(again().startsOf('film', { ha: ['scene.film', 'scene.other'] }), { ha: ['scene.film'] })
  const [{ version }] = await store.versions('film')
  await store.save('film', version, bytesOf({ 'choices.json': JSON.stringify({ mood: { id: 'script.other', name: 'Film' } }) }))
  assert.match((await sharing.asking('film')).words.join('\n'), /Can start script\.other/)
  await yes({ sharing }, 'film')
  assert.deepEqual(again().startsOf('film', { ha: ['scene.film', 'script.other'] }), { ha: ['script.other'] })
})

test('a page that takes over text or files from others is marked too, and what is on the wall stays ours', async () => {
  const { store, sharing, grants } = home()
  const code = Array.from({ length: 12 }, (_, i) => `const partOfSomeoneElse${i} = doSomethingWith(${i})`)
  const theirs = { 'dashboard.json': JSON.stringify({ name: 'Theirs' }), 'index.html': code.join('\n'), 'logo.png': 'x'.repeat(80) }
  const written = markedStore(store, grants, () => sharing.strangers())
  const page = (html: string, more = {}) => bytesOf({ 'dashboard.json': JSON.stringify({ name: 'Mine', uses: { ha: ['states'] } }), 'index.html': html, ...more })
  await written.save('before', null, page(code.join('\n')))
  const { id } = await take({ sharing }, packed(theirs))
  await written.save('from-waiting', null, page(`<p>mine\n  ${code.slice(2, 9).join('\n   ')}`))
  await yes({ sharing }, id, 'theirs')
  await written.save('text', null, page(code.slice(4).join('\n')))
  await written.save('picture', null, page('mine', { 'art/other.png': theirs['logo.png'] }))
  await written.save('own', null, page('mine'))
  await written.save('one-line', null, page(code[0]))
  await written.save('kit', null, new Map([...page(''), ['index.html', readFileSync(new URL('../../kit/examples/glance/index.html', import.meta.url))]]))
  assert.deepEqual(['before', 'from-waiting', 'text', 'picture', 'own', 'one-line', 'kit'].filter((name) => grants.isFromOthers(name)), ['from-waiting', 'text', 'picture'])
  assert.deepEqual([grants.of('text', { ha: ['states'] }), (await sharing.asking('text')).isNew], [{}, false])

  const base = await store.versionOn('own', null)
  await written.save('own', base, bytesOf({ 'index.html': code.join('\n') }), { keepFor: ['hall'] })
  assert.deepEqual([grants.isFromOthers('own', await store.versionOn('own', 'hall')), grants.isFromOthers('own', await store.versionOn('own', null))], [false, true])
  await yes({ sharing }, 'own')
  assert.deepEqual([grants.of('own', { ha: ['states'] }), grants.isFromOthers('own', base)], [{ ha: ['states'] }, false])
  await sharing.share('before')
  await written.save('mine-again', null, page('something else that is only mine'))
  assert.ok(!grants.isFromOthers('mine-again'))
})
