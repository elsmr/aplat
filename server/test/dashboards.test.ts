import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import './temp.ts'
import { choicesFor, fromOld, readChanges, readChosen, readPackage, usualOf } from '../src/dashboards/dashboard.ts'
import { SCHEMA_FILE, schemaForEditors } from '../src/dashboards/schema.ts'
import { Outdated, openStore } from '../src/dashboards/store.ts'
import { openManager } from '../src/manager.ts'
import { connect, suggestionFor } from '../src/things/allowed.ts'
import type { Panel } from '../src/panels/panel.ts'
import type { Screen } from '../src/settings.ts'
import type { Allowed } from '../src/things/allowed.ts'
import { openThings } from '../src/things/things.ts'

const folder = () => mkdtempSync(`${tmpdir()}/dashboards-`)
const json = (more = {}) => JSON.stringify({ name: 'aplat-clock', aplat: { title: 'Clock', ...more } })
/** As they were before packages. */
const oldJson = (more = {}) => JSON.stringify({ name: 'Clock', ...more })
const files = (html: string, more = {}) => readChanges({ 'package.json': json(), 'index.html': html, ...more })
const textOf = async (store: ReturnType<typeof openStore>, path = 'index.html') => (await store.file('clock', path))?.bytes.toString()

test('a page gets TypeScript without its types, and an error where it cannot be read', async () => {
  const store = openStore(mkdtempSync(`${tmpdir()}/typed-`))
  const files = { 'index.html': 'one', 'package.json': JSON.stringify({ name: 'aplat-typed', aplat: { title: 'Typed' } }), 'a.ts': 'type A = 1\nexport const a = (b: number): A => 1', 'bad.ts': '\nenum B { C }' }
  await store.save('typed', null, readChanges(files), {})
  const [a, bad] = [await store.file('typed', 'a.ts'), await store.file('typed', 'bad.ts')]
  assert.deepEqual([a?.type, a?.bytes.toString().replace(/ +/g, ' ')], ['text/javascript; charset=utf-8', ' \nexport const a = (b ) => 1'])
  assert.match(bad!.bytes.toString(), /^throw new SyntaxError\("bad\.ts, line 2: .*enum/)
  assert.equal((await store.open('typed')).files.get('a.ts')?.toString(), files['a.ts'], 'who changes it gets the types')
})

test('every save is a version, an old one is refused, and going back can be undone too', async () => {
  const root = join(folder(), 'new')
  const store = openStore(root)
  const one = await store.save('clock', null, files('one', { 'js/a.js': 'a', 'logo.png': { base64: 'AAEC' } }))
  const two = await store.save('clock', one, readChanges({ 'index.html': 'two', 'js/a.js': null }))
  assert.deepEqual([await textOf(store), await store.file('clock', 'js/a.js'), (await store.file('clock', 'logo.png'))?.bytes], ['two', null, Buffer.of(0, 1, 2)])
  for (const old of [one, null, undefined, 'HEAD']) await assert.rejects(store.save('clock', old, files('three')), Outdated)
  assert.equal(await store.save('clock', two, readChanges({ 'index.html': 'two' })), two)
  const three = await store.goBack('clock', two, one)
  assert.deepEqual([await textOf(store), await textOf(store, 'js/a.js')], ['one', 'a'])
  await store.goBack('clock', three, two)
  assert.deepEqual([await textOf(store), await textOf(store, 'js/a.js')], ['two', undefined])
  assert.deepEqual((await store.versions('clock')).slice(1).map(({ version }) => version), [three, two, one])
  for (const to of ['HEAD', '--all', undefined]) await assert.rejects(store.goBack('clock', (await store.versions('clock'))[0].version, to), /does not have this version/)
  assert.equal((await openStore(root).versions('clock')).length, 4)
})

test('of two saves at once one is refused, and another dashboard is not in the way', async () => {
  const store = openStore(folder())
  const first = await store.save('clock', null, files('one'))
  const all = await Promise.allSettled([store.save('clock', first, files('a')), store.save('clock', first, files('b')), store.save('clock-2', null, files('c'))])
  assert.deepEqual(all.map(({ status }) => status), ['fulfilled', 'rejected', 'fulfilled'])
  assert.equal(await textOf(store), 'a')
})

test('a save that fails leaves everything as it was', async () => {
  const root = folder()
  const store = openStore(root)
  await assert.rejects(store.save('clock', null, readChanges({ 'package.json': json() })), /no index.html/)
  assert.ok(!existsSync(join(root, 'clock')))
  const one = await store.save('clock', null, files('one', { 'a.js': 'a' }))
  for (const wrong of [{ 'package.json': '{' }, { 'package.json': json({ things: { door: { kind: 'lock' } } }) }, { 'index.html': null }, { 'b.js': null }, { 'a.js/b.js': 'x' }]) {
    await assert.rejects(store.save('clock', one, readChanges({ 'new.js': 'x', ...wrong })))
  }
  assert.deepEqual([await textOf(store), await textOf(store, 'a.js'), await textOf(store, 'new.js'), (await store.versions('clock')).length], ['one', 'a', undefined, 1])
})

test('what was changed by hand is kept as a version', async () => {
  const root = folder()
  const store = openStore(root)
  const one = await store.save('clock', null, files('one'))
  writeFileSync(join(root, 'clock/index.html'), 'by hand')
  await assert.rejects(store.save('clock', one, files('two')), Outdated)
  const [hand] = await store.versions('clock')
  assert.match(hand.text, /by hand/)
  await store.goBack('clock', await store.save('clock', hand.version, files('two')), hand.version)
  assert.equal(await textOf(store), 'by hand')
})

test('a screen gets the last version that worked while the new one does not, and the next save at once', async () => {
  const root = folder()
  const store = openStore(root)
  const on = async (store: ReturnType<typeof openStore>, screen = 'hall') => (await store.on(screen).file('clock', 'index.html'))?.bytes.toString()
  const one = await store.save('clock', null, files('one'))
  await store.works('clock', 'hall', one)
  assert.equal(store.fails('clock', 'hall', one), false, 'there is nothing older')
  assert.equal(await store.reveal('clock', 'hall'), true, 'choosing it again tries it again')
  store.tryAgain('clock', 'hall')
  writeFileSync(join(root, 'clock/index.html'), 'two')
  const { version: two, isInstead } = await store.opens('clock', 'hall')
  assert.deepEqual([two === one, isInstead, store.hasOlder('clock', 'hall', two!), store.hasOlder('clock', 'bed', two!)], [false, false, true, true])
  for (const again of [store, openStore(root)]) {
    await again.ready
    assert.equal(await on(again), 'two')
    assert.equal(again.fails('clock', 'hall', two!), true)
    assert.deepEqual([await on(again), await on(again, 'bed'), await again.opens('clock', 'hall'), await again.versionOn('clock', 'hall'), again.isBehind('clock', 'hall')], ['one', 'two', { version: one, isInstead: true }, one, true])
  }
  await store.save('clock', two, files('three'), { keepFor: ['hall', 'bed'] })
  store.tryAgain('clock', 'hall')
  assert.deepEqual([await on(store), await on(store, 'bed')], ['three', 'two'], 'a screen that waits for a repair gets it')
})

test('what git ignores for the owner is kept too, and a save that is refused leaves nothing of it', async (t) => {
  const [root, home] = [folder(), folder()]
  writeFileSync(join(home, 'ignore'), '*.log\n')
  writeFileSync(join(home, '.gitconfig'), `[core]\nexcludesFile = ${join(home, 'ignore')}\n`)
  const { HOME } = process.env
  t.after(() => { process.env.HOME = HOME })
  process.env.HOME = home
  const store = openStore(root)
  const one = await store.save('clock', null, files('one'))
  writeFileSync(join(root, 'clock/my.log'), 'by hand')
  await assert.rejects(store.save('clock', one, readChanges({ 'my.log': 'theirs' })), Outdated)
  assert.equal(await textOf(store, 'my.log'), 'by hand')
  const [{ version }] = await store.versions('clock')
  await assert.rejects(store.save('clock', version, readChanges({ 'new.log': 'x', 'package.json': '{' })), /not valid JSON/)
  assert.ok(!existsSync(join(root, 'clock/new.log')))
})

test('nothing outside the folder is read or written, and the repository around it is left alone', async () => {
  const outside = folder()
  execFileSync('git', ['init', '-q', outside])
  const root = join(outside, 'dashboards')
  writeFileSync(join(outside, 'secret.txt'), 'secret')
  mkdirSync(join(outside, 'elsewhere'))
  const store = openStore(root)
  const one = await store.save('clock', null, files('one'))
  await store.save('other', null, files('other'))
  assert.equal(execFileSync('git', ['-C', outside, 'rev-list', '--all']).toString(), '')
  symlinkSync(join(outside, 'secret.txt'), join(root, 'clock/link.txt'))
  symlinkSync(join(outside, 'elsewhere'), join(root, 'clock/sub'))
  symlinkSync(join(root, 'other'), join(root, 'linked'))
  for (const path of ['link.txt', '../../secret.txt', '../other/index.html', '../.git/config', '.git/config', 'sub', '', 'a\0b', '/etc/passwd']) assert.equal(await store.file('clock', path), null, path)
  for (const name of ['..', '.git', 'linked', '']) assert.equal(await store.file(name, 'index.html'), null, name)
  const [{ version }] = await store.versions('clock')
  assert.notEqual(version, one)
  await assert.rejects(store.save('clock', version, readChanges({ 'sub/x.js': 'x' })), /link/)
  assert.deepEqual(readdirSync(join(outside, 'elsewhere')), [])
  assert.deepEqual((await store.list()).map(({ id }) => id), ['clock', 'other'])
  for (const path of ['../x', '/x', '.git/x', 'a/../b', 'a//b', 'a/', '', 'a b', 'a/.x']) assert.throws(() => readChanges({ [path]: 'x' }), /file name/, path)
})

test('a package says what the dashboard needs, and nothing is needed that it does not say', () => {
  const read = (aplat: object, more = {}) => readPackage(JSON.stringify({ ...more, aplat: { title: 'Clock', ...aplat } }))
  assert.deepEqual(read({ things: { lamp: { kind: 'light', can: ['dim'], required: true }, sky: { kind: 'weather', many: true } } }, { description: 'The time.', version: '1.2.0', author: 'Ada <ada@example.org> (https://example.org)' }), {
    name: 'Clock', about: 'The time.', author: 'Ada', release: '1.2.0', called: null, directory: null, alone: [''], block: null, choices: {}, uses: {}, optional: [], messages: [],
    needs: { lamp: { kind: 'light', can: ['dim'], optional: false }, sky: { kind: 'weather', can: [], optional: true, many: true } },
  })
  const { uses, optional } = read({ connections: { ha: { actions: ['states'] }, norish: { actions: ['get_recipe'], required: true } } })
  assert.deepEqual([uses, optional], [{ ha: ['states'], norish: ['get_recipe'] }, ['ha']])
  assert.deepEqual([read({}, { author: { name: 'Bo', email: 'bo@example.org' } }).author, read({}, { author: 5 }).author, read({ later: 'a field of a newer Aplat' }).name], ['Bo', null, 'Clock'])
  const wrong = [
    { things: ['lamp'] }, { things: { Lamp: { kind: 'light' } } }, { things: { a: { kind: 'toString' } } }, { things: { a: { kind: 'cover', can: ['open'] } } }, { things: { all: { kind: 'light', many: true, required: true } } }, { messages: 'read' }, { messages: ['open'] },
    { connections: ['ha'] }, { connections: { ha: ['states'] } }, { connections: { ha: { actions: 'states' } } }, { connections: { ha: { actions: [], required: 'yes' } } }, { block: '../bus.js' }, { title: '' }, ...['week', ['', '', '', ''], ['//elsewhere'], ['http://elsewhere'], [1]].map((alone) => ({ alone })),
  ]
  for (const one of wrong) assert.throws(() => read(one), /^Error: In package\.json: [^]*(title|connections|things|messages|alone|block)/, JSON.stringify(one))
  for (const text of ['', 'null', '{}', '{ "aplat": true }', '{ "aplat": {}, "description": 5 }']) assert.throws(() => readPackage(text), /package\.json/, text)
})

test('the form from before says the same in the new one', () => {
  const all = { ask: 'Calendars', none: 'All of them', from: ['ha', 'states', {}], many: true, example: [{ id: 'calendar.ada', name: 'Ada' }] }
  const old = oldJson({ about: 'The time.', ask: 'What Jo asked', demo: '?demo', title: 'Not this', connections: { bank: { actions: ['pay'] } }, things: {}, uses: { ha: ['states'], norish: ['get_recipe'] }, optional: ['ha'], needs: { film: { kind: 'scene', ask: 'For the film' }, sky: { kind: 'weather', optional: true }, lights: { kind: 'light', many: true, optional: true } }, choices: { all }, messages: ['read'], alone: ['', '?page=week'], block: 'bus.js' })
  assert.deepEqual(readPackage(fromOld('clock', old)), {
    name: 'Clock', about: 'The time.', author: null, release: null, called: 'aplat-clock', directory: null, alone: ['', '?page=week'], block: 'bus.js', choices: { all }, uses: { ha: ['states'], norish: ['get_recipe'] }, optional: ['ha'], messages: ['read'],
    needs: { film: { kind: 'scene', can: [], ask: 'For the film', optional: false }, sky: { kind: 'weather', can: [], optional: true }, lights: { kind: 'light', can: [], optional: true, many: true } },
  })
  assert.ok(!fromOld('clock', old).includes('Jo'))
  assert.throws(() => fromOld('clock', '{'), /dashboard\.json is not valid/)
  for (const wrong of ['{}', oldJson({ needs: { a: { kind: 'lock' } } }), oldJson({ uses: { ha: 'states' } }), oldJson({ needs: 5 })]) assert.throws(() => readPackage(fromOld('clock', wrong)), wrong)
})

test('a need gets only the thing that the owner chose, and never more than it asks for', () => {
  const allowed: Allowed = new Map([
    ['counter', { from: 'house', id: 'light.a', kind: 'light', can: ['switch', 'dim'] }],
    ['hall', { from: 'house', id: 'light.b', kind: 'light', can: [] }],
  ])
  const light = { kind: 'light', can: ['dim'], optional: false } as const
  const { allowed: own, needs } = connect({ lamp: light, dark: light, more: light, counter: light, extra: { ...light, optional: true }, sky: { ...light, kind: 'weather', can: [] } },
    new Map(Object.entries({ lamp: { thing: 'counter', can: ['dim', 'switch'] }, dark: { thing: 'hall', can: ['dim'] }, more: { thing: 'counter', can: [] }, sky: { thing: 'hall', can: [] }, old: { thing: 'hall', can: [] } })), allowed)
  assert.deepEqual([...own], [['lamp', { from: 'house', id: 'light.a', kind: 'light', can: ['dim'] }], ['dark', { from: 'house', id: 'light.b', kind: 'light', can: [] }], ['more', { from: 'house', id: 'light.a', kind: 'light', can: [] }]])
  assert.deepEqual(needs.map(({ name, problem }) => [name, problem]), [
    ['lamp', null], ['dark', 'The thing does not allow: dim.'], ['more', 'Waits for you to allow: dim.'], ['counter', 'Not connected to a thing.'], ['extra', null], ['sky', 'Connected to a light, but this must be a weather.']])
})

test('a thing is only proposed when its kind and name clearly fit', () => {
  const things = [{ name: 'counter', kind: 'light', label: 'Kitchen Counter' }, { name: 'hall', kind: 'light', label: 'Lamp' }, { name: 'bed', kind: 'light', label: 'Lamp' }, { name: 'sky', kind: 'weather', label: 'Küche' }] as const
  const propose = (name: string, kind: 'light' | 'weather' = 'light') => suggestionFor({ name, kind }, things)
  assert.deepEqual([propose('kitchen.counter'), propose('counter'), propose('sky', 'weather')], ['counter', 'counter', 'sky'])
  assert.deepEqual([propose('kitchen'), propose('lamp'), propose('sky'), propose('kitchen.ceiling')], [null, null, null, null])
})

test('commands change the file in one step and only the screens concerned, and never show a key', async () => {
  const root = folder()
  const file = join(root, 'screens.json')
  const key = 'ab'.repeat(32)
  writeFileSync(file, JSON.stringify({ port: 1, mine: 'stays', screens: ['a', 'b'].map((id) => ({ id, name: id, key: id === 'a' ? key : 'cd'.repeat(32), url: 'http://127.0.0.1/' })) }), { mode: 0o600 })
  const done: unknown[] = []
  const screen = (id: string) => {
    let [dashboard, dashboards] = [null as string | null, [] as readonly string[]]
    return {
      id,
      state: () => ({ id, name: id, model: 'trmnl', dashboard, dashboards, isOnline: false, lastSeen: null, lastStatus: null }),
      become: (next: { dashboard: string | null, dashboards: readonly string[] }) => { ({ dashboard, dashboards } = next); done.push([id, dashboard]) },
      reload: () => { done.push([id, 'reload']) },
    }
  }
  const things = { connections: new Map(), allowed: new Map(), mayChange: false }
  const manage = openManager({
    file, store: openStore(join(root, 'dashboards')), screens: ['a', 'b'].map(screen) as object as Parameters<typeof openManager>[0]['screens'], connected: (_, needs) => connect(needs, new Map(), new Map()),
    home: openThings(things, () => {}), owned: () => ({ things, rights: new Map(), mail: new Map(), links: {} }), rehearsals: { open: () => { throw new Error('Not in this test.') } }, whence: async () => ({ from: null, madeBy: 'you', author: null, source: null, release: null, update: null, wantsMore: false }), lookForUpdates: async () => {}, own: () => {},
  } as Partial<Parameters<typeof openManager>[0]> as Parameters<typeof openManager>[0])
  const post = async (path: string, body: object) => {
    const answer = await manage('POST', `/api/${path}`, JSON.stringify(body))
    return { code: answer.code, body: Object(answer.body) }
  }
  const content = { 'package.json': json({ things: { lamp: { kind: 'light', required: true } } }), 'index.html': 'one' }
  const { version } = (await post('dashboards/clock', { version: null, files: content })).body
  assert.equal((await post('screens/a', { dashboard: 'nope' })).code, 400)
  await Promise.all([post('screens/a', { dashboard: 'clock' }), post('screens/b', { name: 'Bed' })])
  assert.deepEqual(done, [['a', 'clock'], ['b', null]])
  const next = await post('dashboards/clock', { version, files: { 'index.html': 'two' } })
  assert.deepEqual([next.code, done.at(-1), done.length], [200, ['a', 'reload'], 3])
  assert.equal((await post('dashboards/clock', { version, files: { 'index.html': 'three' } })).code, 409)
  assert.equal((await post('dashboards/clock/back', { version: next.body.version, to: version })).code, 200)
  assert.equal(done.length, 4)
  assert.equal((await post('dashboards/week', { version: null, files: content })).code, 200)
  assert.deepEqual((await post('screens/a', { dashboards: ['week', 'clock'], turns: { every: 10 } })).body.dashboards, ['week', 'clock'])
  assert.equal((await post('screens/a', { dashboards: ['week', 'nope'] })).code, 400)
  const settings = JSON.parse(readFileSync(file, 'utf8'))
  assert.deepEqual([settings.screens[0].dashboards, settings.screens[0].turns], [['week', 'clock'], { every: 10, unit: 'minutes' }])
  assert.deepEqual([settings.mine, settings.screens[0].dashboard, settings.screens[1].name, statSync(file).mode & 0o777, existsSync(`${file}.new`)], ['stays', 'clock', 'Bed', 0o600, false])
  const lists = await Promise.all(['screens', 'dashboards', 'dashboards/clock/versions'].map((path) => manage('GET', `/api/${path}`, '')))
  assert.deepEqual(lists.map(({ code, body }) => [code, Object(body).length]), [[200, 2], [200, 2], [200, 3]])
  assert.deepEqual(Object(lists[1].body)[0].needs, [{ name: 'lamp', kind: 'light', can: [], optional: false, thing: null, problem: 'Not connected to a thing.', now: null, suggestion: null }])
  assert.ok(!JSON.stringify(lists).includes(key))
  for (const [method, path] of [['GET', 'nope'], ['PUT', 'screens/a'], ['GET', 'dashboards/../x']]) assert.equal((await manage(method, `/api/${path}`, '{}')).code, 404)
  rmSync(root, { recursive: true })
})

test('a screen comes, changes its shape and goes while the server runs', async () => {
  const root = folder()
  const file = join(root, 'screens.json')
  writeFileSync(file, JSON.stringify({ port: 1, screens: [] }), { mode: 0o600 })
  const things = { connections: new Map(), allowed: new Map(), mayChange: false }
  const screens: { id: string, panel: Panel, state: () => object }[] = []
  const take = (id: string) => { screens.splice(0, screens.length, ...screens.filter((one) => one.id !== id)) }
  const store = openStore(join(root, 'dashboards'))
  const manage = openManager({
    file, store, screens, home: openThings(things, () => {}), owned: () => ({ things, rights: new Map(), mail: new Map(), links: {} }), take,
    put: (screen: Screen) => { take(screen.id); screens.push({ id: screen.id, panel: screen.panel, state: () => ({ id: screen.id, dashboard: screen.dashboard }) }) },
    near: () => ({ strangers: [] }), installer: async () => 'http://_installer.localhost:1/', invite: (id: string) => `/${id}`,
  } as unknown as Parameters<typeof openManager>[0])
  const post = async (path: string, body = {}, method = 'POST') => {
    const answer = await manage(method, `/api/${path}`, JSON.stringify(body))
    return { code: answer.code, body: Object(answer.body) }
  }
  assert.deepEqual((await post('screens', { name: 'Küche', model: 'reterminal-e1003' })).body, { id: 'kuche', dashboard: null })
  assert.equal((await post('screens', { name: 'Küche', model: 'trmnl' })).body.id, 'kuche-2')
  assert.equal((await post('screens', { name: 'Bed', model: 'toaster' })).code, 400)
  assert.equal((await post('screens/kuche', { turn: 90, touch: false })).code, 200)
  assert.deepEqual(screens.map(({ id, panel }) => [id, panel.width, panel.touch]), [['kuche-2', 800, 'none'], ['kuche', 1400, 'none']])

  assert.equal((await post('screens/kuche-2', { every: 30 })).code, 200)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).screens.find(({ id }: { id: string }) => id === 'kuche-2').every, 30)
  assert.equal((await post('screens/kuche-2', { every: 0 })).code, 400)

  const { installer, given } = (await post('screens/kuche/installer')).body
  assert.deepEqual([installer, given.id, /^[0-9a-f]{64}$/.test(given.key)], ['http://_installer.localhost:1/', 'kuche', true])
  assert.equal((await post('screens/kuche-2/installer')).code, 400)

  assert.equal((await post('screens/kuche', {}, 'DELETE')).code, 200)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).screens.map(({ id }: { id: string }) => id), ['kuche-2'])
  await store.ready
  rmSync(root, { recursive: true })
})

test('a dashboard says what someone chooses, and only that can be chosen', () => {
  const ada = { id: 'calendar.ada', name: 'Ada' }
  const given = {
    hours: { ask: 'Time', of: ['24 hours', '12 hours'] }, photos: { ask: 'Your pictures', files: 'image' }, stop: { ask: 'Your bus stop', example: 'Harbour' },
    people: { ask: 'Who lives here', from: ['ha', 'states', { kind: 'calendar' }], many: true, example: [ada] }, bins: { ask: 'The bins', from: ['ha', 'states'], example: ada },
  }
  const { choices } = readPackage(json({ choices: given }))
  assert.deepEqual(Object.values(choices).map((one) => usualOf(one)), ['24 hours', [], 'Harbour', [ada], ada])
  const chosen = { hours: '12 hours', photos: ['photos/a.jpg'], stop: 'Mill', people: [ada, ada], bins: ada }
  assert.deepEqual(readChosen(choices, chosen), chosen)
  for (const wrong of [{ hours: 'noon' }, { photos: ['../a.jpg'] }, { stop: '' }, { people: ada }, { people: [] }, { bins: [ada] }, { bins: 'x' }, { toString: 'x' }, 'x', null]) assert.throws(() => readChosen(choices, wrong), JSON.stringify(wrong))
  for (const wrong of [{ ask: 'x' }, { of: ['a', 'b'] }, { ask: 'x', of: ['a'] }, { ask: 'x', files: 'any' }, { ask: 'x', from: ['ha'] }, { ask: 'x', of: ['a', 'b'], files: 'image' }]) assert.throws(() => readPackage(json({ choices: { wrong } })), JSON.stringify(wrong))
})

test('a page gets what was chosen, and the usual for what was not or does not fit any more', () => {
  const { choices } = readPackage(json({ choices: { hours: { ask: 'Time', of: ['24 hours', '12 hours'] }, photos: { ask: 'Pictures', files: 'image' }, bins: { ask: 'The bins', from: ['ha', 'states'] } } }))
  assert.deepEqual(choicesFor(choices, null), { hours: '24 hours', photos: [], bins: null })
  assert.deepEqual(choicesFor(choices, '{ "hours": "12 hours", "photos": "../x", "old": 1 }'), { hours: '12 hours', photos: [], bins: null })
  assert.deepEqual(choicesFor(choices, 'not json'), { hours: '24 hours', photos: [], bins: null })
})

/** A folder as Aplat made it before packages: two versions, choices, what each screen shows, one that was deleted, and one that someone changed by hand. */
const oldHome = async () => {
  const root = join(folder(), 'dashboards')
  const store = openStore(root)
  const page = (html: string, more = {}) => readChanges({ 'dashboard.json': oldJson({ uses: { ha: ['states'] }, choices: { hours: { ask: 'Time', of: ['24 hours', '12 hours'] } } }), 'index.html': html, 'sample.json': '{}', ...more })
  const first = await store.save('clock', null, page('one'), { asked: 'A clock', by: 'Aplat' })
  await store.works('clock', 'hall', first)
  const second = await store.save('clock', first, page('two', { 'choices.json': '{ "hours": "12 hours" }' }), { keepFor: ['hall'] })
  await store.save('gone', null, page('gone'))
  await store.remove('gone')
  await store.save('week', null, page('week'))
  writeFileSync(join(root, 'week/index.html'), 'by hand')
  return { root, first, second }
}

test('dashboards from before go on as they are, with versions, choices and what each screen shows', async () => {
  const { root, first, second } = await oldHome()
  const headOf = () => execFileSync('git', ['-C', root, 'rev-parse', 'HEAD']).toString()
  const before = headOf()
  const store = openStore(root)
  assert.deepEqual((await store.list()).map(({ id, dashboard, problem }) => [id, dashboard?.name, problem]), [['clock', 'Clock', null], ['week', 'Clock', null]])
  assert.deepEqual([(await store.read('clock')).uses, (await store.on('hall').read('clock')).name, (await store.at(first).read('clock')).name, await textOf(store, 'choices.json')], [{ ha: ['states'] }, 'Clock', 'Clock', '{ "hours": "12 hours" }'])
  assert.deepEqual([store.keptOn('clock', 'hall'), (await store.versions('clock')).map(({ version }) => version), headOf()], [first, [second, first], before], 'and nothing is written by looking')
  assert.deepEqual((await store.deleted()).map(({ id }) => id), ['gone'])
  await store.putBack('gone')
  assert.equal((await store.read('gone')).name, 'Clock')

  const third = await store.save('clock', second, readChanges({ 'package.json': json(), 'index.html': 'three' }))
  assert.deepEqual([await textOf(store), await store.file('clock', 'dashboard.json'), await textOf(store, 'choices.json')], ['three', null, '{ "hours": "12 hours" }'])
  await assert.rejects(store.save('clock', third, readChanges({ 'dashboard.json': oldJson() })), /has a package\.json/)
  await store.goBack('clock', third, second)
  assert.deepEqual([await textOf(store), await store.file('clock', 'package.json'), (await store.read('clock')).uses], ['two', null, { ha: ['states'] }])
  await store.remove('clock')
  assert.deepEqual((await store.deleted()).map(({ id }) => id), ['clock'])
})

test('the schema for editors is made from the one that reads, and all our packages fit it', () => {
  assert.equal(readFileSync(SCHEMA_FILE, 'utf8'), schemaForEditors(), 'run: node server/src/dashboards/schema.ts')
  const root = new URL('../../', import.meta.url)
  const { properties: { aplat: { properties: fields } } } = JSON.parse(readFileSync(new URL('kit/package.schema.json', root), 'utf8'))
  const inEach = (part: string) => Object.keys(fields[part].additionalProperties.properties)
  for (const folder of ['dashboards/home', ...readdirSync(new URL('kit/examples', root), { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => `kit/examples/${name}`)]) {
    const { aplat, repository, $schema } = JSON.parse(readFileSync(new URL(`${folder}/package.json`, root), 'utf8'))
    assert.deepEqual([repository.directory, $schema.endsWith('/kit/package.schema.json')], [folder, true])
    for (const field of Object.keys(aplat)) assert.ok(field in fields, `${folder} ${field}`)
    for (const part of ['connections', 'things', 'choices']) for (const one of Object.values(aplat[part] ?? {})) for (const field of Object.keys(one as object)) assert.ok(inEach(part).includes(field), `${folder} ${part} ${field}`)
  }
})

/** As if the power went after the commit, with the folder as `change` leaves it. */
const cutShort = async (root: string, step: { name: string, from: string | null, to: string }, change: () => void) => {
  writeFileSync(join(root, `.git/aplat-saving-${step.name}`), JSON.stringify(step))
  change()
  const again = openStore(root)
  await again.ready
  return again
}

test('a save that the power cut short goes on at the next start, and what somebody changed by hand meanwhile stays', async () => {
  const root = folder()
  const store = openStore(root)
  const at = (path: string) => join(root, 'clock', path)
  const from = { address: 'https://git.example/a', folder: '', commit: 'c'.repeat(40) }
  const first = await store.save('clock', null, files('one', { 'a.js': 'one', 'b.js': 'one', 'old.js': 'old' }), { by: 'Someone else', from })
  const second = await store.save('clock', first, readChanges({ 'index.html': 'two', 'a.js': 'two', 'b.js': 'two', 'old.js': null, 'more/new.js': 'new' }), { by: 'Someone else', from })
  const again = await cutShort(root, { name: 'clock', from: first, to: second }, () => { writeFileSync(at('a.js'), 'one'); writeFileSync(at('old.js'), 'old'); rmSync(at('more'), { recursive: true }) })
  assert.deepEqual(await Promise.all(['index.html', 'a.js', 'old.js', 'more/new.js'].map((path) => textOf(again, path))), ['two', 'two', undefined, 'new'])
  assert.deepEqual([await again.takenFrom('clock', null), (await again.versions('clock')).length], [{ origin: from, isChanged: false }, 2])

  const hand = await cutShort(root, { name: 'clock', from: first, to: second }, () => { writeFileSync(at('a.js'), 'one'); writeFileSync(at('b.js'), 'by hand'); writeFileSync(at('mine.js'), 'mine') })
  assert.deepEqual(await Promise.all(['a.js', 'b.js', 'mine.js'].map((path) => textOf(hand, path))), ['two', 'by hand', 'mine'])
  assert.deepEqual([(await hand.takenFrom('clock', null))?.isChanged, (await hand.versions('clock'))[0].text], [true, 'Changed clock by hand'])
  const never = await cutShort(root, { name: 'clock', from: second, to: 'f'.repeat(40) }, () => {})
  assert.deepEqual([await textOf(never, 'b.js'), existsSync(join(root, '.git/aplat-saving-clock'))], ['by hand', false], 'without the commit nothing had begun')
})

test('a folder that cannot follow stops no other, and a save that fails changes nothing', async (t) => {
  const root = folder()
  const store = openStore(root)
  const first = await store.save('clock', null, files('one'))
  const second = await store.save('clock', first, readChanges({ 'index.html': 'two' }))
  await store.save('other', null, files('other'))
  const inside = join(root, 'clock')
  t.after(() => chmodSync(inside, 0o755))
  const again = await cutShort(root, { name: 'clock', from: first, to: second }, () => { writeFileSync(join(inside, 'index.html'), 'one'); chmodSync(inside, 0o555) })
  assert.deepEqual([(await again.list()).map(({ id, problem }) => [id, problem]), await textOf(again)], [[['clock', null], ['other', null]], 'two'], 'and until it does, its page comes from git: as a whole')
  const other = await again.newest('other')
  await again.save('other', other, readChanges({ 'index.html': 'other two' }))
  await assert.rejects(again.save('clock', second, readChanges({ 'a.js': 'a' })), /The last save of "clock" is not in its folder yet/)
  chmodSync(inside, 0o755)
  await again.save('clock', second, readChanges({ 'a.js': 'a' }))
  assert.deepEqual([await textOf(again), readFileSync(join(inside, 'index.html'), 'utf8')], ['two', 'two'], 'the next save brings it up to date first')

  const before = [await again.newest('clock'), readdirSync(inside)]
  chmodSync(join(root, '.git'), 0o555)
  t.after(() => chmodSync(join(root, '.git'), 0o755))
  await assert.rejects(again.save('clock', before[0], readChanges({ 'index.html': 'three' })), /EACCES/)
  assert.deepEqual([await again.newest('clock'), readdirSync(inside), await textOf(again)], [...before, 'two'])
})

test('a lock that a git left goes at a start, but not while a git is at work there', async (t) => {
  const root = folder()
  const store = openStore(root)
  const first = await store.save('clock', null, files('one'))
  const locks = ['index.lock', 'HEAD.lock', 'refs/heads/main.lock'].map((one) => join(root, '.git', one))
  for (const lock of locks) writeFileSync(lock, '')
  await assert.rejects(store.save('clock', first, readChanges({ 'a.js': 'a' })), /If none is, delete the file .*\.lock\./)
  const git = spawn('git', ['cat-file', '--batch'], { cwd: root, stdio: ['pipe', 'ignore', 'ignore'] })
  t.after(() => git.kill())
  await openStore(root).ready.catch(() => {})
  assert.deepEqual(locks.map((lock) => existsSync(lock)), [true, true, true])
  git.kill()
  await once(git, 'exit')
  const again = openStore(root)
  await again.save('clock', first, readChanges({ 'a.js': 'a' }))
  assert.deepEqual(locks.map((lock) => existsSync(lock)), [false, false, false])
})

test('what counts for nothing in a choice keeps no page away, and a list has no names', () => {
  const read = (aplat: object) => readPackage(JSON.stringify({ aplat: { title: 'x', ...aplat } }))
  const { block, choices } = read({ block: null, choices: { a: { ask: 'a', of: ['x', 'y'], many: 'no', none: 5, example: 1 }, b: { ask: 'b', files: 'image', example: null }, c: { ask: 'c', from: ['ha', 'states', null, 'more'] }, d: { ask: 'd', example: 'e', many: true } } })
  assert.deepEqual([block, choices], [null, { a: { ask: 'a', of: ['x', 'y'] }, b: { ask: 'b', files: 'image' }, c: { ask: 'c', from: ['ha', 'states', {}], many: false }, d: { ask: 'd', example: 'e' } }])
  for (const wrong of [{ connections: [{ actions: ['states'] }] }, { things: [] }, { choices: [{ ask: 'x', example: 'y' }] }]) assert.throws(() => read(wrong), /must have a name for each/)
  assert.throws(() => read({ choices: { a: { ask: 'a', from: ['ha', 'states', ['x']] } } }), /must be like \["ha"/)
  assert.throws(() => readChosen(choices, []), /must be a list like/)
})

test('names that differ only in capitals are the same name', async () => {
  const store = openStore(folder())
  const first = await store.save('clock', null, files('one', { 'a.js': 'a' }))
  for (const wrong of ['Choices.json', 'Package.json', 'INDEX.html', 'Own/a.jpg']) assert.throws(() => readChanges({ [wrong]: '{}' }), /in small letters/, wrong)
  await assert.rejects(store.save('clock', first, readChanges({ 'A.js': 'x' })), /same name/)
  assert.deepEqual([await store.newest('clock'), await textOf(store, 'a.js')], [first, 'a'])
})

test('when one from before becomes a package, the pictures that were ever chosen go to a folder of their own', async () => {
  const store = openStore(folder())
  const about = { 'dashboard.json': oldJson({ choices: { photos: { ask: 'Yours', files: 'image' } } }) }
  const save = async (changes: object) => store.save('clock', await store.newest('clock'), readChanges(changes))
  await save({ ...about, 'index.html': 'one', 'sample.json': '{}', 'photos/page.png': 'of the page', 'photos/a.jpg': 'first', 'choices.json': '{ "photos": ["photos/a.jpg"] }' })
  await save({ 'photos/b.jpg': 'second', 'choices.json': '{ "photos": ["photos/b.jpg"] }', 'own/photos/b.jpg': 'was there' })
  assert.deepEqual((await store.ownOf('clock')).toSorted(), ['choices.json', 'own/photos/b.jpg', 'photos/a.jpg', 'photos/b.jpg'])
  await save({ 'package.json': json(), 'index.html': 'two' })
  assert.deepEqual(await Promise.all(['photos/page.png', 'photos/a.jpg', 'photos/b.jpg', 'own/photos/a.jpg', 'own/photos/b.jpg', 'own/photos/b-2.jpg', 'sample.json'].map((path) => textOf(store, path))), ['of the page', undefined, undefined, 'first', 'was there', 'second', undefined])
  assert.deepEqual(JSON.parse((await textOf(store, 'choices.json'))!), { photos: ['own/photos/b-2.jpg'] })
  await save({ 'photos/later.jpg': 'of the page too', 'choices.json': '{ "photos": ["photos/later.jpg"] }' })
  assert.ok(!(await store.ownOf('clock')).includes('photos/later.jpg'), 'in a package nothing is guessed')
})

test('going back changes the page, and what the person chose and added stays', async () => {
  const store = openStore(folder())
  const photos = { photos: { ask: 'Yours', files: 'image' } }
  const first = await store.save('clock', null, files('one', { 'package.json': json({ choices: photos }), 'gone.js': 'x' }))
  const second = await store.save('clock', first, readChanges({ 'index.html': 'two', 'gone.js': null }))
  const chosen = '{ "photos": ["own/kids.jpg"] }'
  const third = await store.save('clock', second, readChanges({ 'choices.json': chosen, 'own/kids.jpg': 'kids' }))
  await store.goBack('clock', third, first)
  assert.deepEqual(await Promise.all(['index.html', 'gone.js', 'choices.json', 'own/kids.jpg'].map((path) => textOf(store, path))), ['one', 'x', chosen, 'kids'])
})
