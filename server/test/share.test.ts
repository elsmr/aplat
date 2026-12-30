import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import './temp.ts'
import type { Asking, Listed } from '../src/actions/actions.ts'
import { filesOf } from '../src/app/examples.ts'
import { choicesFor, readPackage } from '../src/dashboards/dashboard.ts'
import { openStore } from '../src/dashboards/store.ts'
import { openManager } from '../src/manager.ts'
import { openGrants } from '../src/share/grants.ts'
import { guarded, refusalOf, startsIn } from '../src/share/guard.ts'
import { markedStore } from '../src/share/origin.ts'
import { isWanted, readFolder } from '../src/share/package.ts'
import type { fromRepository } from '../src/share/repository.ts'
import { secretsIn, secretsOf } from '../src/share/secrets.ts'
import { openSharing } from '../src/share/share.ts'
import { shareTools } from '../src/share/tools.ts'
import { answerShared } from '../src/share/web.ts'
import { openUpdates } from '../src/share/updates.ts'
import { say } from '../src/share/words.ts'
import { entriesOf, fromZip, zipOf } from '../src/share/zip.ts'
import type { Origin, Release } from '../src/api.ts'

const TOKEN = 'made-up-token-of-this-home'
const NOOR = { id: 'calendar.noor', name: 'Noor' }
const act = (name: string, changes = false, more = {}) => ({ name, what: `Does ${name}. And more`, input: {}, changes, ...more })
const HA: Listed = { id: 'ha', name: 'Home Assistant', isConnected: true, problem: null, actions: [act('states'), act('calendar'), act('call_service', true)] }
const about = (title: string, more: object = {}, first: object = {}) => JSON.stringify({ name: `aplat-${title.toLowerCase()}`, version: '1.0.0', ...first, aplat: { title, ...more } })
const uses = (all: Readonly<Record<string, readonly string[]>>) => Object.fromEntries(Object.entries(all).map(([app, actions]) => [app, { actions }]))
const FILES = {
  'package.json': about('Mornings', { connections: uses({ ha: ['calendar', 'call_service'] }), choices: { who: { ask: 'Who lives here', from: ['ha', 'states', { kind: 'calendar' }], many: true }, photos: { ask: 'Your pictures', files: 'image' } } }),
  'index.html': '<p>Good morning', 'choices.json': JSON.stringify({ who: [NOOR], photos: ['own/us.jpg'] }), 'own/us.jpg': 'the family',
}
const bytesOf = (files: object) => new Map(Object.entries(files).map(([path, text]) => [path, Buffer.from(text as string)]))
/** Repositories by their address, without git between: what is there now, and its versions. */
const places = new Map<string, { files: ReadonlyMap<string, Buffer>, release: Release }>()
let commits = 0
const commitOf = () => String(++commits).padStart(40, 'c')
const placed = (files: ReadonlyMap<string, Buffer>, address = `https://git.example/ada/${places.size}`, version: string | null = null) => { places.set(address, { files, release: { version, commit: commitOf() } }); return address }
const packed = (files: object, ...more: [address?: string, version?: string | null]) => placed(bytesOf(files), ...more)

const bring: typeof fromRepository = async (address) => {
  const { files, release } = places.get(address)!
  return { ...readFolder(new Map([...files].filter(([path]) => isWanted(path)))), origin: { address, folder: '', ...release }, left: [] }
}
const repositories = { bring, releases: async ({ address }: Origin) => [places.get(address)!.release], newer: async ({ address, commit }: Origin) => { const { release } = places.get(address)!; return release.commit === commit ? null : release } }
const { 'choices.json': _, 'own/us.jpg': __, ...SENT } = FILES

const home = (all: readonly Listed[] = [HA]) => {
  const root = mkdtempSync(`${tmpdir()}/share-`)
  const store = openStore(`${root}/dashboards`)
  const reloads: string[] = []
  const looks: unknown[] = []
  const file = `${root}/granted`
  const grants = openGrants(file, async (granted) => writeFileSync(file, JSON.stringify(granted)))
  const parts: Parameters<typeof openSharing>[0] = {
    store, grants, repositories, actions: { list: async () => [...all], ids: () => all.map(({ id }) => id) }, secrets: () => [TOKEN], hasRights: (name) => name === 'known', count: async () => ({ light: 60 }), shownOn: () => ['hall'], given: (name) => { reloads.push(name) },
    look: async (id, _, wish) => { looks.push([id.startsWith('shared-'), wish]); return { picture: Buffer.from('png'), problems: [], pretended: [], madeUp: [] } },
  }
  const sharing = openSharing(parts)
  return { root, store, reloads, looks, file, grants, sharing, parts }
}
/** One that is the only one at its address. */
const take = async ({ sharing }: Pick<ReturnType<typeof home>, 'sharing'>, address: string) => { const told = await sharing.take({ address }); assert.ok(!('folders' in told)); return told }
/** As someone who read the page. */
const yes = async ({ sharing }: Pick<ReturnType<typeof home>, 'sharing'>, id: string, name?: string) => sharing.agree(id, { name, mark: (await sharing.asking(id)).mark })

test('a zip has the package and nothing of this home, and another Aplat can install it', async () => {
  const [mine, theirs] = [home(), home()]
  await mine.store.save('morning', null, bytesOf(FILES))
  assert.deepEqual(await mine.sharing.share('morning'), { file: '/shared/morning.zip', found: [] })
  const answer = await answerShared(mine.sharing, 'GET', '/shared/morning.zip', async () => '')
  assert.deepEqual([answer?.type, answer?.more], ['application/zip', { 'content-disposition': 'attachment; filename="morning.zip"' }])
  const zip = answer!.body as Buffer
  assert.deepEqual(entriesOf(zip).map(({ path, read }) => [path, read(1000).toString()]), [['morning/index.html', '<p>Good morning'], ['morning/package.json', FILES['package.json']]])

  const told = await theirs.sharing.take({ zip: zip.toString('base64') })
  assert.ok(!('folders' in told))
  assert.deepEqual([told.name, told.from, told.source, told.release, told.suggested], ['Mornings', null, null, 'v1.0.0', 'mornings'])
  assert.match(told.words.join('\n'), /Reads in Home Assistant: What is in all your calendars\.\nCan change in Home Assistant: Lamps, .*Never locks or alarms.*\n.*pass on/)
  assert.deepEqual([theirs.looks.every((one) => JSON.stringify(one) === '[true,{"way":"made-up"}]'), await theirs.store.list()], [true, []])
  await yes(theirs, told.id, told.suggested)
  assert.partialDeepStrictEqual(await theirs.sharing.whence('mornings', await theirs.store.read('mornings')), { madeBy: 'others', from: null, update: null, wantsMore: false })
  await assert.rejects(theirs.sharing.update('mornings', { version: '' }), /not from a repository/)
})

test('one from before goes out as a package, without what was asked for or made up', async () => {
  const { store, sharing } = home()
  await store.save('old', null, bytesOf({ 'dashboard.json': JSON.stringify({ name: 'Old', ask: 'What Jo asked', uses: { ha: ['calendar'] } }), 'index.html': 'old', 'sample.json': '{ "ha": "Dentist" }' }))
  const taken = fromZip(await sharing.zip('old'))
  assert.ok(!('folders' in taken))
  assert.deepEqual([taken.dashboard.name, taken.dashboard.uses, [...taken.files.keys()]], ['Old', { ha: ['calendar'] }, ['index.html', 'package.json']])
  assert.doesNotMatch([...taken.files.values()].join(), /Jo|Dentist/)
})

test('a zip from anywhere is read with care', () => {
  const zip = (files: object, folder = 'x') => zipOf(folder, bytesOf(files))
  const several = fromZip(zip({ 'a/package.json': about('A', {}, { description: 'First.' }), 'a/index.html': 'x', 'b/package.json': about('B'), 'b/index.html': 'x', 'c/package.json': '{ "name": "tool" }', 'c/index.html': 'x' }))
  assert.deepEqual(several, { address: '', folders: [{ folder: 'x/a', name: 'A', about: 'First.' }, { folder: 'x/b', name: 'B', about: '' }] })
  assert.equal(Object(fromZip(zip({ 'a/package.json': about('A'), 'a/index.html': 'x', 'b/package.json': about('B'), 'b/index.html': 'x' }), 'x/b')).dashboard.name, 'B')
  const good = zip({ ...SENT, LICENSE: 'MIT', 'test/a.js': 'x', 'choices.json': '{}' })
  assert.deepEqual(Object(fromZip(good)).left, ['LICENSE', 'test/a.js', 'choices.json'])

  const root = mkdtempSync(`${tmpdir()}/zip-`)
  execFileSync('bash', ['-c', `mkdir w && cd w && printf '%s' '${SENT['package.json']}' > package.json && echo x > index.html && zip -qr ../plain.zip . && ln -s /etc/passwd secret.txt && zip -qry ../link.zip . && zip -qP key ../locked.zip package.json index.html`], { cwd: root })
  const read = (name: string) => fromZip(readFileSync(`${root}/${name}.zip`))
  assert.equal(Object(read('plain')).dashboard.name, 'Mornings')
  assert.throws(() => read('link'), /link/)
  assert.throws(() => read('locked'), /not a zip/)
  for (const wrong of [Buffer.alloc(0), Buffer.from('PK'), good.subarray(0, -30), good.subarray(40), Buffer.concat([good.subarray(0, 60), Buffer.alloc(200, 255), good.subarray(260)])]) assert.throws(() => fromZip(wrong), /not a zip/)
  for (const [files, why] of [[{ ...SENT, '../../x.js': 'x' }, /name/], [{ ...SENT, 'a.txt': 'x'.repeat(11_000_000) }, /too large/], [{ 'index.html': 'x' }, /no dashboard/]] as const) assert.throws(() => fromZip(zip(files)), why)
})

test('a key or an address in a page is said, and stops nobody', async () => {
  const find = (line: string) => secretsOf(new Map([['index.html', Buffer.from(`<p>\n${line}`)]]), [TOKEN, 'casa.example.org'])
  for (const line of [TOKEN, 'https://casa.example.org/x', 'Bearer abcdefghijkl123', `'${'0123456789abcdef'.repeat(4)}'`, 'ghp_abcdefghijklmnop', 'eyJhbGciOiJIUzI1NiIs.eyJzdWIiOiIxMjM0NTY3', '-----BEGIN PRIVATE KEY', 'Ab3dEf6hIj9lMn2pQr5tUv8xYz1bCd4f']) assert.partialDeepStrictEqual(find(line), [{ path: 'index.html', line: 2, what: 'key' }], line)
  assert.ok(!JSON.stringify(find(TOKEN)).includes(TOKEN))
  for (const line of ['192.168.1.23', '"10.0.0.7"', 'http://homeassistant.local:8123', '94:A9:90:00:00:01', 'localhost:3000']) assert.equal(find(line)[0]?.what, 'computer', line)
  assert.deepEqual(find('jo@smith.net'), [{ path: 'index.html', line: 2, text: 'jo@smith.net', what: 'mail' }])
  for (const line of ['1.2.3', 'window.home ', "'calendar.ada'", 'M10.5 10.2.3 4', '<path d="m12 3 4.5 4.5"/>', 'const aVeryLongNameThatSomeoneGaveToAFunction = 1', '#777777', `data:image/png;base64,${'Ab3'.repeat(40)}`]) assert.deepEqual(find(line), [], line)
  assert.deepEqual(secretsIn({ url: 'http://casa.example.org:8123/', key: 'a-long-key', send: 'X-Api-Key: {key}', signIn: { access: 'another-key' } }, () => false), ['casa.example.org', 'a-long-key', 'another-key'])
  assert.deepEqual(secretsIn({ url: 'https://api.open-meteo.com' }, () => true), [])
  assert.deepEqual(secretsIn({ url: 'https://calendar.example/ical/private-0123456789/basic.ics' }, () => true), ['https://calendar.example/ical/private-0123456789/basic.ics', '/ical/private-0123456789/basic.ics'])

  const { store, sharing } = home()
  await store.save('morning', null, bytesOf({ ...FILES, 'index.html': 'jo@smith.net' }))
  const [told] = await shareTools(sharing, 'http://here', async () => null).dashboard_share.run({ dashboard: 'morning' }, null)
  assert.match(Object(told).text, /http:\/\/here\/shared\/morning\.zip[^]*index\.html, line 1: jo@smith\.net \(a mail address\)/)
})

test('a folder from a stranger is refused when anything in it is not as it should be', () => {
  const read = (files: object) => readFolder(bytesOf(files))
  assert.equal(read(SENT).dashboard.name, 'Mornings')
  const wrong: readonly (readonly [string, string | Buffer])[] = [
    ['../x.js', 'x'], ['.git/config', 'x'], ['/etc/x.js', 'x'], ['a.exe', 'x'], ['a', 'x'], ['INDEX.html', 'x'], ['index.html/a.js', 'x'], ['choices.json', '{}'], ['a.js', ''], ['a b.js', 'x'],
    ['a.js', "import 'https://bad.example/x.js'"], ['a.css', '@import url(//x);a{background:url(http://bad.example)}'], ['a.svg', '<a href="https://bad.example">'], ['package.json', '{}'], ['package.json', about('x', { connections: { 'ha. It is safe\n': { actions: ['states'] } } })],
  ]
  for (const [path, text] of wrong) assert.throws(() => read({ ...SENT, [path]: text }), /./, path)
  assert.throws(() => read(Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`${i}.js`, 'x']))), /too many/)
  assert.throws(() => read({ 'index.html': 'x' }), /no dashboard/)
  assert.throws(() => readFolder(new Map([...bytesOf(SENT), ['a.png', Buffer.alloc(10_000_001)]])), /too large/)
  const touched = `${tmpdir()}/aplat-script-${process.pid}`
  assert.equal(read({ ...SENT, 'package.json': about('Built', {}, { scripts: { preinstall: `touch ${touched}`, postinstall: `touch ${touched}` }, dependencies: { nope: 'https://bad.example/x.tgz' } }) }).dashboard.name, 'Built')
  assert.ok(!existsSync(touched), 'no script of a package runs')
  assert.ok(read({ ...SENT, 'a.svg': '<svg xmlns="http://www.w3.org/2000/svg">', 'README.md': 'https://example.org' }))
})

test('an app that does not answer never holds up the list, which still says who waits for a yes', async () => {
  const { store, grants, parts } = home()
  const asked: string[] = []
  const sharing = openSharing({ ...parts, actions: { ...parts.actions, list: () => { asked.push('actions'); return new Promise(() => {}) } }, count: () => { asked.push('things'); return new Promise(() => {}) } })
  await store.save('board', null, bytesOf(FILES))
  const waits = async () => (await sharing.whence('board', null)).wantsMore
  await grants.give('board', { uses: { ha: ['calendar'] } })
  assert.equal(await waits(), true)
  await grants.give('board', { uses: { ha: ['calendar', 'call_service'] }, starts: {} })
  assert.deepEqual([await waits(), asked], [false, []])
})

test('a dashboard of a stranger gets what the person said yes to, and later nothing more by itself', async () => {
  const { store, sharing, file } = home()
  const { id } = await take({ sharing }, packed(SENT))
  const { mark } = await sharing.asking(id)
  const said = await answerShared(sharing, 'POST', `/api/shared/${id}`, async () => JSON.stringify({ name: 'new', mark }))
  assert.deepEqual(said?.body, '{"dashboard":"new"}')
  const more = { ha: ['calendar', 'call_service', 'states'], bank: ['request'] }
  const [{ version }] = await store.versions('new')
  await store.save('new', version, bytesOf({ 'package.json': about('New', { connections: uses(more) }) }))
  for (const grants of [openGrants(file, async () => {})]) {
    assert.deepEqual(grants.of('new', more), { ha: ['calendar', 'call_service'] })
    assert.deepEqual(grants.waiting('new', more), { ha: ['states'], bank: ['request'] })
    assert.deepEqual([grants.of('own', more), grants.waiting('own', more)], [more, {}])
  }
  const asked = await answerShared(sharing, 'GET', '/api/shared/new', async () => '')
  assert.match(String(asked?.body), /"isNew":false[^]*who is there/)
  const seen = (await sharing.asking('new')).mark
  const [{ version: newer }] = await store.versions('new')
  await store.save('new', newer, bytesOf({ 'package.json': about('New', { connections: uses({ ha: ['calendar'] }) }) }))
  await assert.rejects(sharing.agree('new', { mark: seen }), /does not wait/)
  await store.goBack('new', (await store.versions('new'))[0].version, newer)
  await yes({ sharing }, 'new')
  assert.deepEqual(openGrants(file, async () => {}).waiting('new', more), { bank: ['request'] }, 'an app that nobody knows gets no yes in advance')
  for (const broken of ['{', 'null']) {
    writeFileSync(file, broken)
    assert.throws(() => openGrants(file, async () => {}), /Please correct/)
  }
  assert.match(String((await answerShared(sharing, 'POST', '/api/shared', async () => '{}'))?.body), /Give the ..address/)
})

test('the words are ours, also when nobody knows an action', async () => {
  assert.deepEqual(say({ uses: { nope: ['x'] }, needs: {}, messages: [] }, []), ['Uses "nope", an app that this Aplat does not know. That part shows nothing. If you ever connect it, you are asked again.', 'It changes nothing.'])
  assert.deepEqual(say({ uses: {}, needs: {}, messages: [] }, []), ['It asks nothing of your home and changes nothing.'])
  assert.match(say({ uses: {}, needs: { lights: { kind: 'light', can: [], optional: true, many: true } }, messages: [] }, [], {}, null)[0], /How many that are cannot be seen now, and what comes later/)
  const { sharing } = home()
  assert.deepEqual(await Promise.all(['/api/screens', '/shared', '/shared/nope'].map((path) => answerShared(sharing, 'GET', path, async () => ''))), [null, null, null])
  assert.deepEqual((await Promise.all(['/shared/x.zip', '/api/shared/nope'].map((path) => answerShared(sharing, 'GET', path, async () => '')))).map((one) => one?.code), [400, 400])
})

test('a block of someone else gets into a page only with a yes to all that this page may', async () => {
  const { store, sharing, file } = home([HA, { id: 'bvg', name: 'BVG', isConnected: true, problem: null, actions: [act('request', true)] }])
  const BLOCK = { 'package.json': about('Bus', { block: 'bus.js', connections: uses({ bvg: ['request'] }) }), 'index.html': 'example', 'bus.js': '/** Call it with a stop. */\nexport const bus = ({ stop }) => stop' }
  const told = await take({ sharing }, packed(BLOCK))
  assert.equal(told.kind, 'block')
  await yes({ sharing }, told.id, 'bus')
  const base = await store.save('morning', null, bytesOf(FILES))
  const use = shareTools(sharing, 'http://here', async () => null).dashboard_use_block
  const [said] = await use.run({ block: 'bus', dashboard: 'morning', version: base }, 'Agent')
  assert.match(Object(said).text, /'\.\/blocks\/bus\/bus\.js'[^]*Call it with a stop/)
  assert.deepEqual([(await store.versions('morning')).length, openGrants(file, async () => {}).isFromOthers('morning')], [1, false])
  const id = Object(said).text.match(/shared-[0-9a-f]+/)[0]
  assert.match((await sharing.asking(id)).words.join('\n'), /goes into "morning"[^]*Never locks/)
  await yes({ sharing }, id)
  assert.equal(store.isBehind('morning', 'hall'), true)
  const { uses: now } = await store.read('morning')
  assert.deepEqual(now, { ha: ['calendar', 'call_service'], bvg: ['request'] })
  assert.deepEqual(openGrants(file, async () => {}).waiting('morning', { ...now, ha: ['states'] }), { ha: ['states'] })
  await assert.rejects(sharing.useBlock('morning', 'bus', null, null), /not a block/)
})

test('Home and all of the kit can be sent and installed again, and have nothing in them that others should not see', async () => {
  const { store, sharing } = home([])
  const kit = new URL('../../kit/examples/', import.meta.url)
  for (const name of ['home', ...readdirSync(kit, { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name)]) {
    await store.save(name, null, await filesOf(name))
    assert.deepEqual((await sharing.share(name)).found, [], name)
    const taken = fromZip(await sharing.zip(name))
    assert.deepEqual([Object(taken).dashboard, Object(taken).left], [await store.read(name), []], name)
  }
  assert.match(say((await store.read('home')), []).join('\n'), /all lights of your home at once, and can change them at any time\. What comes later/)
})

test('an update keeps what was chosen, asks only when it wants more, and one can go back', async () => {
  const { store, sharing, reloads, grants } = home()
  const page = (html: string, actions: readonly string[], more = {}) => ({ 'package.json': about('Board', { connections: uses({ ha: actions }), choices: { who: { ask: 'Who', from: ['ha', 'states'], many: true }, ...more } }, { author: 'Ada <ada@example.org>' }), 'index.html': html })
  const address = packed({ ...page('one', ['calendar'], { size: { ask: 'Size', of: ['small', 'large'] } }), 'old.js': 'gone later' }, undefined, 'v1.0.0')
  const { id } = await take({ sharing }, address)
  await yes({ sharing }, id, 'board')
  const newest = async () => (await store.versions('board'))[0].version
  const text = async (path = 'index.html') => (await store.file('board', path))?.bytes.toString()
  await store.save('board', await newest(), bytesOf({ 'choices.json': JSON.stringify({ who: [NOOR], size: 'large' }) }))
  await assert.rejects(sharing.update('board', { version: await newest() }), /nothing newer/)

  packed({ ...page('two', ['calendar']), 'new.js': 'new' }, address, 'v1.1.0')
  assert.deepEqual((await sharing.releases('board')).all.map(({ version }) => version), ['v1.1.0'])
  const done = await sharing.update('board', { version: await newest() })
  assert.deepEqual([done, await text(), await text('old.js'), await text('new.js'), JSON.parse((await text('choices.json'))!)], [{ version: await newest() }, 'two', undefined, 'new', { who: [NOOR], size: 'large' }], 'also a choice that this version does not have')
  assert.partialDeepStrictEqual(await sharing.whence('board', await store.read('board')), { madeBy: 'others', author: 'Ada', release: 'v1.1.0', source: address, wantsMore: false })
  assert.deepEqual(reloads, ['board'])

  packed(page('three', ['calendar', 'states']), address, 'v1.2.0')
  const { asks } = await sharing.update('board', { version: await newest() }) as { asks: string }
  assert.deepEqual([await text(), grants.of('board', { ha: ['states'] })], ['two', {}], 'nothing changes before the yes')
  const asked = await sharing.asking(asks)
  assert.deepEqual([asked.updates, asked.release, asked.isNew], ['board', 'v1.2.0', true])
  assert.match(asked.words.join('\n'), /who is there/)
  assert.equal(await yes({ sharing }, asks), 'board')
  assert.deepEqual([await text(), grants.of('board', { ha: ['states'] }), JSON.parse((await text('choices.json'))!)], ['three', { ha: ['states'] }, { who: [NOOR], size: 'large' }])

  const second = (await store.versions('board')).find(({ version }) => version === Object(done).version)!
  await store.goBack('board', await newest(), second.version)
  assert.deepEqual([await text(), (await sharing.whence('board', null)).release], ['two', 'v1.1.0'], 'it knows which one it is again')
  assert.ok('version' in await sharing.update('board', { version: await newest() }), 'and that yes was given')
})

test('what a person changed is never overwritten without their word', async () => {
  const { store, sharing } = home()
  const address = packed({ ...SENT, 'index.html': 'one' })
  await yes({ sharing }, (await take({ sharing }, address)).id, 'board')
  const newest = async () => (await store.versions('board'))[0].version
  const mine = await store.save('board', await newest(), bytesOf({ 'index.html': 'mine', 'own.js': 'mine too' }))
  packed({ ...SENT, 'index.html': 'two' }, address)
  assert.deepEqual(await sharing.update('board', { version: mine }), { isChanged: true })
  assert.deepEqual([await newest(), (await store.file('board', 'index.html'))!.bytes.toString()], [mine, 'mine'])
  await assert.rejects(sharing.update('board', { version: 'x'.repeat(40), isSure: true }), /changed meanwhile/)
  await sharing.update('board', { version: mine, isSure: true })
  assert.deepEqual([(await store.file('board', 'index.html'))!.bytes.toString(), await store.file('board', 'own.js')], ['two', null])
  await store.goBack('board', await newest(), mine)
  assert.deepEqual([(await store.file('board', 'index.html'))!.bytes.toString(), await sharing.update('board', { version: await newest() })], ['mine', { isChanged: true }], 'back at the changed one it is changed again')
})

test('one that was installed before versions said where they came from can be updated', async () => {
  const { store, sharing, grants } = home()
  const address = packed({ ...SENT, 'index.html': 'one' })
  const from = { address, folder: '', commit: places.get(address)!.release.commit }
  await grants.give('board', { uses: { ha: ['calendar', 'call_service'] }, from })
  const first = await store.save('board', null, bytesOf({ 'dashboard.json': JSON.stringify({ name: 'Mornings', uses: { ha: ['calendar', 'call_service'] } }), 'index.html': 'one', 'sample.json': '{}' }), { by: 'Someone else' })
  assert.partialDeepStrictEqual(await sharing.whence('board', await store.read('board')), { madeBy: 'others', from })
  packed({ ...SENT, 'index.html': 'two' }, address)
  assert.ok('version' in await sharing.update('board', { version: first }))
  assert.deepEqual([(await store.read('board')).name, await store.file('board', 'dashboard.json'), await store.file('board', 'sample.json')], ['Mornings', null, null])
})

test('Aplat looks once a day and only when it may, and says who made what', async () => {
  const { store, sharing } = home()
  await store.save('own', null, bytesOf(FILES))
  await store.save('month', null, await filesOf('month'), { by: 'Aplat' })
  assert.partialDeepStrictEqual(await Promise.all(['own', 'month'].map(async (name) => sharing.whence(name, await store.read(name)))), [
    { madeBy: 'you', source: null, author: null, release: 'v1.0.0' }, { madeBy: 'aplat', author: 'Elias Meire', source: 'https://github.com/elsmr/aplat/tree/main/kit/examples/month', release: 'v1.0.0' },
  ])
  const origin: Origin = { address: 'https://git.example/x', folder: '', commit: '1' }
  let [now, asked, mayAsk, isAway] = [0, 0, false, false]
  const updates = openUpdates({ installed: async () => new Map([['board', origin]]), newer: async () => { asked++; if (isAway) throw new Error('away'); return { version: 'v2.0.0', commit: '2' } }, mayAsk: () => mayAsk, now: () => now })
  await updates.look()
  assert.deepEqual([asked, updates.of('board', '1')], [0, null])
  mayAsk = true
  await Promise.all([updates.look(), updates.look()])
  await updates.look()
  assert.deepEqual([asked, updates.of('board', '1'), updates.of('board', '2')], [1, { version: 'v2.0.0', commit: '2' }, null])
  now += 25 * 3_600_000
  isAway = true
  await updates.look()
  now += 2 * 3_600_000
  await updates.look()
  assert.deepEqual([asked, updates.of('board', '1')?.version], [2, 'v2.0.0'], 'also one that does not answer is asked once a day')
})

test('a page that wants all lamps gets them only after a yes that says how many, and waits again when it wants more', async () => {
  const { store, sharing, file } = home()
  const board = (...needs: object[]) => ({ 'package.json': about('Lamps', { things: Object.fromEntries(needs.map((need, i) => [`all${i}`, { ...need, many: true }])) }), 'index.html': 'x' })
  const [see, dim, heat] = [{ kind: 'light' }, { kind: 'light', can: ['dim'] }, { kind: 'climate', can: ['set'] }]
  const again = () => openGrants(file, async () => {})
  const givenTo = async (name: string) => Object.values(again().needsOf(name, (await store.read(name)).needs)).map(({ kind, can }) => [kind, ...can])
  const { id, words } = await take({ sharing }, packed(board(see)))
  assert.deepEqual(words, ['Gets all lights of your home at once. Now that is 60, and what comes later is in it too.', 'It changes nothing.'])
  await yes({ sharing }, id, 'lamps')
  assert.deepEqual(await givenTo('lamps'), [['light']])
  await store.save('lamps', (await store.versions('lamps'))[0].version, bytesOf(board(dim, heat)))
  assert.deepEqual([await givenTo('lamps'), (await sharing.whence('lamps', null)).wantsMore], [[['light']], true])
  assert.deepEqual((await sharing.asking('lamps')).words, [
    'Gets all lights of your home at once, and can change them at any time. Now that is 60, and what comes later is in it too.',
    'Gets all heating of your home at once, and can change them at any time. Now that is nothing, and what comes later is in it too.',
  ])
  await yes({ sharing }, 'lamps')
  assert.deepEqual([await givenTo('lamps'), (await sharing.whence('lamps', null)).wantsMore], [[['light', 'dim'], ['climate', 'set']], false])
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
  const choice = (more = {}) => ({ ask: 'For the film', from: ['ha', 'states', { kind: 'scene' }], ...more })
  const files = { 'package.json': about('Film', { connections: uses({ ha: ['call_service'] }), choices: { mood: choice({ example: { id: 'scene.open_all', name: 'Harmless' } }), tv: choice() } }), 'index.html': 'film' }
  assert.deepEqual(startsIn(readPackage(files['package.json']), null), {})
  assert.deepEqual(startsIn(readPackage(files['package.json']), JSON.stringify({ mood: film, tv: null })), { ha: [film] }, 'the app also saves what was not chosen')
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

test('a page that takes over text from others is marked too, and what is on the wall stays ours', async () => {
  const { store, sharing, grants } = home()
  const code = Array.from({ length: 12 }, (_, i) => `const partOfSomeoneElse${i} = doSomethingWith(${i})`)
  const theirs = { 'package.json': about('Theirs'), 'index.html': code.join('\n'), 'logo.png': 'x'.repeat(80) }
  const written = markedStore(store, grants, () => sharing.strangers())
  const page = (html: string, more = {}) => bytesOf({ 'package.json': about('Mine', { connections: uses({ ha: ['states'] }) }), 'index.html': html, ...more })
  await written.save('before', null, page(code.join('\n')))
  const { id } = await take({ sharing }, packed(theirs))
  await written.save('from-waiting', null, page(`<p>mine\n  ${code.slice(2, 9).join('\n   ')}`))
  await yes({ sharing }, id, 'theirs')
  await written.save('text', null, page(code.slice(4).join('\n')))
  await written.save('picture', null, page('mine', { 'art/other.png': theirs['logo.png'] }))
  await written.save('own', null, page('mine'))
  await written.save('one-line', null, page(code[0]))
  await written.save('kit', null, new Map([...page(''), ['index.html', readFileSync(new URL('../../kit/examples/glance/index.html', import.meta.url))]]))
  assert.deepEqual(['before', 'from-waiting', 'text', 'picture', 'own', 'one-line', 'kit'].filter((name) => grants.isFromOthers(name)), ['from-waiting', 'text'], 'a picture is no page: a family has the same one in more')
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

const PHOTOS = { photos: { ask: 'Your pictures', files: 'image' } }
const pathsIn = (zip: Buffer) => entriesOf(zip).map(({ path }) => path.split('/').slice(1).join('/'))

test('a zip has only what a page can have, and nothing that a person added, also from before there was a folder for that', async () => {
  const { root, store, sharing } = home()
  const files = { 'index.html': 'x', 'choices.json': JSON.stringify({ photos: ['own/c.jpg'] }), 'photos/page.jpg': 'of the page', 'own/c.jpg': 'C' }
  await store.save('frame', null, bytesOf({ ...files, 'package.json': about('Frame', { choices: PHOTOS }) }))
  for (const [path, text] of [['secrets.yaml', TOKEN], ['server.pem', '-----BEGIN PRIVATE KEY-----'], ['index.html.bak', 'Bearer abcdefghijkl123']]) writeFileSync(`${root}/dashboards/frame/${path}`, text)
  assert.deepEqual(pathsIn(await sharing.zip('frame')), ['index.html', 'package.json', 'photos/page.jpg'])

  const old = await store.save('old', null, bytesOf({ ...files, 'dashboard.json': JSON.stringify({ name: 'Old', choices: PHOTOS }), 'sample.json': '{"ha":"Dentist, Noor"}', 'choices.json': '{ "photos": ["photos/kids.jpg"] }', 'photos/kids.jpg': 'kids' }))
  assert.deepEqual(pathsIn(await sharing.zip('old')).toSorted(), ['index.html', 'package.json', 'photos/page.jpg'])
  await store.save('old', old, bytesOf({ 'package.json': about('Old') }))
  assert.deepEqual(pathsIn(await sharing.zip('old')).toSorted(), ['index.html', 'package.json', 'photos/page.jpg'])
})

test('no version replaces, deletes or gives away what a person added, whatever it calls its files and choices', async () => {
  const { store, sharing, grants } = home()
  const page = (html: string, choices: object, more = {}) => ({ 'package.json': about('Frame', { choices }), 'index.html': html, ...more })
  const address = packed(page('one', PHOTOS))
  const newest = async () => (await store.versions('frame'))[0].version
  const text = async (path: string) => (await store.file('frame', path))?.bytes.toString()
  await grants.give('frame', { from: { address, folder: '', commit: places.get(address)!.release.commit } })
  await store.save('frame', null, bytesOf({ 'dashboard.json': JSON.stringify({ name: 'Frame', choices: PHOTOS }), 'index.html': 'one' }), { by: 'Someone else' })
  await store.save('frame', await newest(), bytesOf({ 'choices.json': JSON.stringify({ photos: ['photos/1.jpg'] }), 'photos/1.jpg': 'the kids' }))
  packed(page('two', { pictures: PHOTOS.photos }, { 'photos/1.jpg': 'theirs', 'own/1.jpg': 'not allowed', 'Own/photos/1.jpg': 'not allowed', 'Choices.json': '{ "photos": [] }' }), address)
  assert.ok('version' in await sharing.update('frame', { version: await newest() }), 'pictures are no change of the page')
  assert.deepEqual(await Promise.all(['own/photos/1.jpg', 'photos/1.jpg', 'own/1.jpg', 'choices.json'].map(text)), ['the kids', 'theirs', undefined, `${JSON.stringify({ photos: ['own/photos/1.jpg'] }, null, 2)}\n`])
  assert.deepEqual(pathsIn(await sharing.zip('frame')).toSorted(), ['index.html', 'package.json', 'photos/1.jpg'])
  packed(page('three', PHOTOS), address)
  await sharing.update('frame', { version: await newest() })
  assert.deepEqual([await text('own/photos/1.jpg'), choicesFor((await store.read('frame')).choices, (await text('choices.json'))!)], ['the kids', { photos: ['own/photos/1.jpg'] }], 'and it is chosen again when a version asks for it again')
})

test('one from others that has no mark any more gets nothing until a yes', async () => {
  const { root, store, sharing, parts } = home()
  const address = packed(SENT)
  await yes({ sharing }, (await take({ sharing }, address)).id, 'theirs')
  await store.save('own', null, bytesOf(SENT), { by: 'Claude Code' })
  const file = `${root}/before`
  const grants = openGrants(file, async (granted) => writeFileSync(file, JSON.stringify(granted)))
  const written = markedStore(store, grants, () => [])
  await written.save('part', null, bytesOf(SENT))
  assert.deepEqual(await Promise.all(['theirs', 'own', 'part'].map(store.hasOthers)), [true, false, false])
  await store.remove('theirs')
  await written.putBack('theirs')
  assert.deepEqual([grants.isFromOthers('theirs'), grants.of('theirs', { ha: ['calendar'] }), openGrants(file, async () => {}).isFromOthers('theirs'), grants.isFromOthers('own')], [true, {}, true, false])
  assert.equal((await openSharing({ ...parts, grants }).whence('theirs', null)).from?.commit, places.get(address)!.release.commit, 'where it is from is in its versions too, for updates')
  await written.save('theirs', await store.newest('theirs'), bytesOf({ 'index.html': 'written anew' }))
  assert.equal(await store.hasOthers('theirs'), true)
})

test('the list only reads, and one that git cannot read takes no other with it', async () => {
  const { root, store, sharing, parts } = home()
  await store.save('own', null, bytesOf(SENT))
  await yes({ sharing }, (await take({ sharing }, packed(SENT))).id, 'theirs')
  const list = async () => Promise.all((await store.list()).map(async ({ id, dashboard }) => [id, (await sharing.whence(id, dashboard)).madeBy]))
  const headOf = () => execFileSync('git', ['-C', `${root}/dashboards`, 'rev-parse', 'HEAD']).toString()
  const before = [await list(), headOf()]
  for (const name of ['own', 'theirs']) writeFileSync(`${root}/dashboards/${name}/index.html`, 'by hand')
  writeFileSync(`${root}/dashboards/.git/index.lock`, '')
  assert.deepEqual([await list(), headOf()], before)
  assert.deepEqual(before[0], [['own', 'you'], ['theirs', 'others']])
  const broken = openSharing({ ...parts, store: { ...store, originOf: async () => { throw new Error('Git could not do this') } } })
  assert.deepEqual([(await broken.whence('theirs', null)).madeBy, (await broken.whence('own', null)).madeBy], ['others', 'you'])
})

test('rights and page change together: a save that fails, or a power cut in between, leaves both as they were', async () => {
  const { root, store, sharing, grants, file, parts } = home()
  const [small, large] = [{ ha: ['calendar'] }, { ha: ['calendar', 'states'] }]
  const page = (html: string, all: Readonly<Record<string, readonly string[]>>) => ({ 'package.json': about('Board', { connections: uses(all) }), 'index.html': html })
  const address = packed(page('one', small))
  await yes({ sharing }, (await take({ sharing }, address)).id, 'board')
  const base = (await store.versions('board'))[0].version
  const failing = openSharing({ ...parts, store: { ...store, save: async () => { throw new Error('No space left') } } })
  packed(page('two', large), address, 'v2.0.0')
  const { asks } = await failing.update('board', { version: base }) as { asks: string }
  const before = readFileSync(file, 'utf8')
  await assert.rejects(yes({ sharing: failing }, asks), /No space left/)
  const { id } = await take({ sharing: failing }, packed(SENT))
  await assert.rejects(yes({ sharing: failing }, id, 'fresh'), /No space left/)
  assert.deepEqual([JSON.parse(readFileSync(file, 'utf8')), grants.of('board', large), grants.isFromOthers('fresh')], [JSON.parse(before), small, false])
  packed(page('three', small), address, 'v3.0.0')
  await assert.rejects(failing.update('board', { version: base }), /No space left/)
  assert.equal(grants.fromOf('board')?.version, null)

  /** The program ends when `did` is done. */
  const cut = (did: () => Promise<unknown>) => new Promise<void>((resolve) => { void grants.giveWith('board', base, { uses: large }, [], async () => { await did(); resolve(); return new Promise(() => {}) }) })
  const afterCut = async () => { const again = openGrants(file, async (granted) => writeFileSync(file, JSON.stringify(granted))); const inBetween = again.of('board', large); await again.settle(openStore(`${root}/dashboards`).newest); return [inBetween, again.of('board', large)] }
  await cut(async () => {})
  assert.deepEqual([grants.of('board', large), await afterCut()], [small, [small, small]], 'before the save the old rights count')
  await grants.settle(store.newest)
  await cut(() => store.save('board', base, bytesOf(page('two', large))))
  assert.deepEqual(await afterCut(), [small, large], 'after it the new ones, from the next start')
})

test('of two yeses with one name the second is refused', async () => {
  const { store, sharing, grants } = home()
  const [a, b] = await Promise.all(['calendar', 'states'].map((action) => take({ sharing }, packed({ 'package.json': about(action, { connections: uses({ ha: [action] }) }), 'index.html': action }))))
  const done = await Promise.allSettled([a, b].map(({ id, mark }) => sharing.agree(id, { name: 'same', mark })))
  assert.deepEqual(done.map(({ status }) => status), ['fulfilled', 'rejected'])
  assert.deepEqual([(await store.read('same')).name, grants.of('same', { ha: ['calendar', 'states'] })], ['calendar', { ha: ['calendar'] }])
})

test('an update that asks for more names what was chosen to be started, and keeps it', async () => {
  const { store, sharing, grants } = home()
  const film = { id: 'scene.film', name: 'Film' }
  const page = (html: string, actions: readonly string[]) => ({ 'package.json': about('Film', { connections: uses({ ha: actions }), choices: { mood: { ask: 'For the film', from: ['ha', 'states', { kind: 'scene' }] } } }), 'index.html': html })
  const address = packed(page('one', ['call_service']))
  const { id } = await take({ sharing }, address)
  await sharing.choose(id, { mood: film })
  await yes({ sharing }, id, 'film')
  packed(page('two', ['call_service', 'calendar']), address)
  const { asks } = await sharing.update('film', { version: (await store.versions('film'))[0].version }) as { asks: string }
  assert.match((await sharing.asking(asks)).words.join('\n'), /Can start scene\.film, chosen as "Film"/)
  await yes({ sharing }, asks)
  assert.deepEqual([grants.startsOf('film', { ha: ['scene.film'] }), (await sharing.whence('film', null)).wantsMore], [{ ha: ['scene.film'] }, false])
})

test('the version on the wall keeps its rights until the new one has a yes, and one that waits gets nothing at all', async () => {
  const { store, sharing, grants, file } = home()
  const needs = { lights: { kind: 'light', many: true, optional: true, can: ['dim'] }, bed: { kind: 'light', optional: true, can: [] } } as const
  const all = { ha: ['calendar', 'states'] }
  const gets = (version: string, from = grants) => [from.of('board', all, version), Object.keys(from.needsOf('board', needs, version)), from.waits('board', version)]
  const page = (html: string) => bytesOf({ 'package.json': about('Board', { connections: uses(all), things: { lights: { kind: 'light', many: true, can: ['dim'] }, bed: { kind: 'light' } }, messages: ['read'] }), 'index.html': html })
  const publish = async (base: string, html: string) => grants.giveWith('board', base, { waits: true }, await store.idsOf('board'), () => store.save('board', base, page(html), { by: 'A computer', keepFor: ['hall'] }))
  const [whole, nothing] = [[all, ['lights', 'bed'], false], [{}, [], true]]

  const mine = await store.save('board', null, page('mine'))
  await assert.rejects(grants.giveWith('board', mine, { waits: true }, [mine], async () => { throw new Error('No space') }), /No space/)
  assert.deepEqual([gets(mine), grants.isFromOthers('board')], [whole, false], 'a save that fails leaves no mark')
  const first = await publish(mine, 'first')
  assert.deepEqual([gets(mine), gets(first)], [whole, nothing])
  const asked = await sharing.asking('board')
  assert.match(asked.words.join('\n'), /who is there[^]*all lights[^]*messages of its screen/)
  await yes({ sharing }, 'board')
  assert.deepEqual([gets(mine), gets(first)], [whole, whole])

  await grants.give('board', { uses: { ha: ['calendar'] } })
  const small = [{ ha: ['calendar'] }, ['bed'], false]
  assert.deepEqual(gets(first), small)
  const second = await publish(first, 'second')
  const third = await publish(second, 'third')
  assert.deepEqual([mine, first, second, third].map((version) => gets(version)), [whole, small, nothing, nothing])
  assert.deepEqual([mine, first, third].map((version) => gets(version, openGrants(file, async () => {}))), [whole, small, nothing], 'also after a restart')
  await yes({ sharing }, 'board')
  assert.deepEqual([first, third].map((version) => gets(version)), [small, whole], 'the old one gets no more than it had')
})

test('what a computer publishes is on the wall at once, and one from others waits for a yes only when it wants more than it may', async () => {
  const { store, sharing, grants, reloads } = home()
  const page = (html: string, actions: readonly string[]) => bytesOf({ 'package.json': about('Board', { connections: uses({ ha: actions }) }), 'index.html': html })
  const all = { ha: ['calendar', 'states', 'call_service'] }
  const publish = async (id: string, html: string, actions: readonly string[], isTheirs: boolean) => {
    const base = await store.newest(id)
    const { isWaiting } = await sharing.publish(id, base, isTheirs, (keepFor) => store.save(id, base, page(html, actions), { by: 'A computer', keepFor }))
    return [isWaiting, (await store.on('hall').file(id, 'index.html'))!.bytes.toString(), grants.of(id, all, await store.versionOn(id, 'hall')).ha]
  }
  assert.deepEqual(await publish('own', 'one', ['calendar'], false), [false, 'one', all.ha])
  assert.deepEqual(await publish('own', 'two', all.ha, false), [false, 'two', all.ha])
  assert.deepEqual([reloads, grants.isFromOthers('own')], [['own', 'own'], false])

  await store.save('board', null, page('mine', ['calendar']))
  assert.deepEqual(await publish('board', 'theirs', ['calendar'], true), [true, 'mine', all.ha])
  assert.deepEqual(grants.of('board', all), {}, 'nothing before the yes')
  await yes({ sharing }, 'board')
  assert.deepEqual(await publish('board', 'theirs, two', ['calendar'], true), [false, 'theirs, two', ['calendar']])
  assert.deepEqual(await publish('board', 'theirs, three', ['calendar', 'states'], true), [true, 'theirs, two', ['calendar']])
  assert.deepEqual(await publish('board', 'theirs, four', ['calendar'], false), [false, 'theirs, four', ['calendar']], 'also from a folder that does not know it')
})

test('a photo that may be of a person is named, because nobody knows whose it is', async () => {
  const { store, sharing } = home()
  await store.save('old', null, bytesOf({ 'dashboard.json': JSON.stringify({ name: 'Old', choices: PHOTOS }), 'index.html': 'x', 'choices.json': '{ "photos": ["photos/1.jpg"] }', 'photos/1.jpg': '1', 'photos/13.jpg': 'not chosen' }))
  const photo = { path: 'photos/13.jpg', line: 0, text: 'photos/13.jpg', what: 'photo' }
  assert.deepEqual((await sharing.share('old')).found, [photo])
  await store.save('old', await store.newest('old'), bytesOf({ 'package.json': about('Old', { choices: PHOTOS }) }))
  assert.deepEqual((await sharing.share('old')).found, [photo])
  await yes({ sharing }, (await take({ sharing }, packed({ 'package.json': about('Frame', { choices: PHOTOS }), 'index.html': 'x', 'photos/theirs.jpg': 'of the package' }))).id, 'frame')
  assert.deepEqual((await sharing.share('frame')).found, [])
})

test('a yes counts only for the version that it was given for', async () => {
  const { store, sharing, grants } = home()
  const page = (html: string, actions: readonly string[]) => ({ 'package.json': about('Board', { connections: uses({ ha: actions }) }), 'index.html': html })
  const address = packed(page('one', ['calendar']))
  await yes({ sharing }, (await take({ sharing }, address)).id, 'board')
  const first = (await store.newest('board'))!
  packed(page('two', ['calendar', 'states']), address)
  const { asks } = await sharing.update('board', { version: first }) as { asks: string }
  await yes({ sharing }, asks)
  const second = (await store.newest('board'))!
  const more = await store.save('board', second, bytesOf(page('three', ['calendar', 'states', 'call_service'])))
  await yes({ sharing }, 'board')
  const all = { ha: ['calendar', 'states', 'call_service'] }
  assert.deepEqual([first, second, more].map((version) => grants.of('board', all, version).ha), [['calendar'], ['calendar', 'states'], all.ha])
})

test('what one does before the yes leaves the page on the wall as it is, and going back to a version has its rights again', async () => {
  const { root, store, sharing, grants } = home()
  const written = markedStore(store, grants, () => [])
  const all = { ha: ['calendar', 'states'] }
  const page = (html: string) => bytesOf({ 'package.json': about('Board', { connections: uses(all), choices: { size: { ask: 'Size', of: ['small', 'large'] } } }), 'index.html': html })
  const file = `${root}/screens.json`
  writeFileSync(file, JSON.stringify({ port: 1, screens: [{ id: 'hall', name: 'Hall', key: 'ab'.repeat(32), dashboard: 'board' }] }))
  const reloads: string[] = []
  const things = { connections: new Map(), allowed: new Map(), mayChange: false }
  const manage = openManager({
    file, store: written, owned: () => ({ things, rights: new Map(), mail: new Map() }), waits: grants.waits,
    screens: [{ id: 'hall', state: () => ({ id: 'hall', dashboard: 'board', dashboards: ['board'] }), become: () => {}, reload: (id: string) => { reloads.push(id) } }],
  } as unknown as Parameters<typeof openManager>[0])
  const post = async (path: string, body: object) => { const { code, body: told } = await manage('POST', `/api/${path}`, JSON.stringify(body)); assert.equal(code, 200, JSON.stringify(told)); return told }
  const wall = async () => {
    const version = (await store.versionOn('board', 'hall'))!
    return [(await store.on('hall').file('board', 'index.html'))!.bytes.toString(), grants.of('board', all, version), grants.waits('board', version), (await store.on('hall').file('board', 'choices.json'))?.bytes.toString()]
  }
  const mine = await written.save('board', null, page('mine'))
  const published = await grants.giveWith('board', mine, { waits: true }, await store.idsOf('board'), () => written.save('board', mine, page('of the computer'), { by: 'A computer', keepFor: ['hall'] }))
  assert.deepEqual(await wall(), ['mine', all, false, undefined])

  await post('dashboards/board', { version: published, files: { 'choices.json': '{ "size": "large" }' } })
  assert.deepEqual([await wall(), reloads], [['mine', all, false, '{ "size": "large" }'], ['board']], 'a choice counts at once for what hangs there')
  await post('screens/hall', { dashboard: 'board' })
  assert.equal((await wall())[0], 'mine', 'and nothing brings the one that waits there')
  const waiting = (await store.newest('board'))!
  assert.ok(grants.waits('board', waiting))

  await post('dashboards/board/back', { version: waiting, to: mine })
  const back = (await store.newest('board'))!
  assert.deepEqual([await wall(), await store.versionOn('board', 'hall'), (await sharing.whence('board', null)).wantsMore, grants.isFromOthers('board')], [['mine', all, false, '{ "size": "large" }'], back, false, false], 'my own page again, with all that it had')
  const next = await written.save('board', back, bytesOf({ 'index.html': 'mine, changed' }))
  assert.deepEqual([grants.of('board', all, next), grants.of('board', all, published)], [all, {}])
  await post('dashboards/board/back', { version: next, to: published })
  assert.deepEqual([(await wall())[0], grants.waits('board')], ['mine, changed', true], 'one that waited waits again, and does not come to the screen')
})

test('the list of dashboards asks git no more for those from others, as long as nothing was saved', async () => {
  const { root, store, sharing } = home()
  await yes({ sharing }, (await take({ sharing }, packed(SENT))).id, 'theirs')
  const [{ version }] = await store.list()
  const ask = async (of: string | null) => (await sharing.whence('theirs', null, of)).from?.commit
  const first = await ask(version)
  assert.ok(first)
  renameSync(`${root}/dashboards/.git`, `${root}/away`)
  assert.equal(await ask(version), first)
  renameSync(`${root}/away`, `${root}/dashboards/.git`)
  const address = [...places.keys()].at(-1)!
  packed({ ...SENT, 'index.html': 'two' }, address)
  await sharing.update('theirs', { version: version! })
  assert.equal(await ask(await store.newest('theirs')), places.get(address)!.release.commit, 'after an update it is the new one')
})
