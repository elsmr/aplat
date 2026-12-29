import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { choicesFor, readChanges, readChosen, readDashboard, usualOf } from '../src/dashboards/dashboard.ts'
import { Outdated, openStore } from '../src/dashboards/store.ts'
import { openManager } from '../src/manager.ts'
import { connect, suggestionFor } from '../src/things/allowed.ts'
import type { Panel } from '../src/panels/panel.ts'
import type { Screen } from '../src/settings.ts'
import type { Allowed } from '../src/things/allowed.ts'
import { openThings } from '../src/things/things.ts'

const folder = () => mkdtempSync(`${tmpdir()}/dashboards-`)
const json = (more = {}) => JSON.stringify({ name: 'Clock', ...more })
const files = (html: string, more = {}) => readChanges({ 'dashboard.json': json(), 'index.html': html, ...more })
const textOf = async (store: ReturnType<typeof openStore>, path = 'index.html') => (await store.file('clock', path))?.bytes.toString()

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
  await assert.rejects(store.save('clock', null, readChanges({ 'dashboard.json': json() })), /no index.html/)
  assert.ok(!existsSync(join(root, 'clock')))
  const one = await store.save('clock', null, files('one', { 'a.js': 'a' }))
  for (const wrong of [{ 'dashboard.json': '{' }, { 'dashboard.json': json({ needs: { door: { kind: 'lock' } } }) }, { 'index.html': null }, { 'b.js': null }, { 'a.js/b.js': 'x' }]) {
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
  await assert.rejects(store.save('clock', version, readChanges({ 'new.log': 'x', 'dashboard.json': '{' })), /not valid JSON/)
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

test('a dashboard says what it needs', () => {
  assert.deepEqual(readDashboard(json({ needs: { lamp: { kind: 'light', can: ['dim'] }, sky: { kind: 'weather' } } })),
    { name: 'Clock', about: '', alone: [''], block: null, demo: '', choices: {}, uses: {}, optional: [], needs: { lamp: { kind: 'light', can: ['dim'], optional: false }, sky: { kind: 'weather', can: [], optional: false } }, messages: [] })
  assert.deepEqual(readDashboard(json({ messages: ['read', 'seen'] })).messages, ['read', 'seen'])
  const all = { ask: 'Calendars', none: 'All of them', from: ['ha', 'states', {}], many: true, example: [{ id: 'calendar.ada', name: 'Ada' }] }
  const { optional, needs, choices } = readDashboard(json({ uses: { ha: ['states'] }, optional: ['ha'], needs: { film: { kind: 'scene', ask: 'For the film' } }, choices: { all } }))
  assert.deepEqual([optional, needs.film.ask, choices.all], [['ha'], 'For the film', all])
  for (const wrong of [{ optional: ['ha'] }, { optional: 'ha' }, { needs: { film: { kind: 'scene', ask: 1 } } }, { choices: { all: { ...all, none: '' } } }, { choices: { all: { ...all, many: false, example: all.example[0] } } }]) assert.throws(() => readDashboard(json(wrong)), /optional|"ask"|"none"/)
  assert.deepEqual(readDashboard(json({ alone: ['', '?page=week&x=1', 'more.html'] })).alone, ['', '?page=week&x=1', 'more.html'])
  for (const wrong of ['', 'null', '{}', json({ needs: [] }), json({ needs: { Lamp: { kind: 'light' } } }), json({ needs: { a: { kind: 'toString' } } }), json({ needs: { a: { kind: 'cover', can: ['open'] } } }), json({ messages: 'read' }), json({ messages: ['open'] }), json({ uses: ['ha'] }), json({ uses: { ha: 'states' } }), json({ about: 5 }), json({ block: '../bus.js' }), json({ demo: '//elsewhere' }), ...['week', ['', '', '', ''], ['//elsewhere'], ['http://elsewhere'], [1]].map((alone) => json({ alone }))]) {
    assert.throws(() => readDashboard(wrong), /dashboard.json|need/)
  }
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
    home: openThings(things, () => {}), owned: () => ({ things, rights: new Map(), mail: new Map() }), rehearsals: { wayOf: () => 'look', choose: () => 'look', open: () => { throw new Error('Not in this test.') } }, wantsMore: async () => false, own: () => {},
  } as Partial<Parameters<typeof openManager>[0]> as Parameters<typeof openManager>[0])
  const post = async (path: string, body: object) => {
    const answer = await manage('POST', `/api/${path}`, JSON.stringify(body))
    return { code: answer.code, body: Object(answer.body) }
  }
  const content = { 'dashboard.json': json({ needs: { lamp: { kind: 'light' } } }), 'index.html': 'one' }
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
  assert.deepEqual([settings.screens[0].dashboards, settings.screens[0].turns], [['week', 'clock'], { every: 10 }])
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
    file, store, screens, home: openThings(things, () => {}), owned: () => ({ things, rights: new Map(), mail: new Map() }), take,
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

  const { installer, given } = (await post('screens/kuche/installer')).body
  assert.deepEqual([installer, given.id, /^[0-9a-f]{64}$/.test(given.key)], ['http://_installer.localhost:1/', 'kuche', true])
  assert.equal((await post('screens/kuche-2/installer')).code, 400)

  assert.equal((await post('screens/kuche', {}, 'DELETE')).code, 200)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).screens.map(({ id }: { id: string }) => id), ['kuche-2'])
  await store.ready
  rmSync(root, { recursive: true })
})

test('a deleted dashboard leaves its screens, keeps its name and its versions, and can be put back', async () => {
  const root = folder()
  const file = join(root, 'screens.json')
  writeFileSync(file, JSON.stringify({ port: 1, screens: [{ id: 'hall', name: 'Hall', key: 'ab'.repeat(32), dashboards: ['month', 'week'], dashboard: 'month' }, { id: 'bed', name: 'Bed', key: 'cd'.repeat(32), dashboard: 'month' }] }))
  const things = { connections: new Map(), allowed: new Map(), mayChange: false }
  const store = openStore(join(root, 'dashboards'))
  const shows: Record<string, string[]> = { hall: ['month', 'week'], bed: ['month'] }
  const screens = Object.keys(shows).map((id) => ({ id, state: () => ({ id, dashboard: shows[id][0] ?? null, dashboards: shows[id] }), reload: () => {}, become: (next: Screen) => { shows[id] = [...next.dashboards] } }))
  const manage = openManager({ file, store, screens, owned: () => ({ things, rights: new Map(), mail: new Map() }) } as unknown as Parameters<typeof openManager>[0])
  const command = async (method: string, path: string, body = '{}') => { const answer = await manage(method, `/api/${path}`, body); return { code: answer.code, body: Object(answer.body) } }
  const { version } = (await command('POST', 'dashboards', '{ "example": "month" }')).body
  await store.save('week', null, files('week'))
  await store.save('month', version, new Map([['index.html', Buffer.from('two')]]), { keepFor: ['hall'] })

  assert.deepEqual((await command('DELETE', 'dashboards/month')).body, { id: 'month', screens: ['hall', 'bed'] })
  assert.deepEqual([shows, (await store.list()).map(({ id }) => id), store.keptOn('month', 'hall')], [{ hall: ['week'], bed: [] }, ['week'], null])
  assert.deepEqual((await command('GET', 'deleted')).body.map(({ id, name }: { id: string, name: string }) => [id, name]), [['month', 'Month']])
  assert.equal((await command('DELETE', 'dashboards/month')).code, 400)
  await assert.rejects(store.save('month', null, files('other')), /was deleted/)
  assert.equal((await command('POST', 'dashboards', '{ "example": "month" }')).body.id, 'month-2')

  assert.equal((await command('POST', 'dashboards/month/put-back')).code, 200)
  assert.deepEqual([(await store.file('month', 'index.html'))?.bytes.toString(), (await store.versions('month')).length, await store.deleted()], ['two', 4, []])
  await assert.rejects(store.putBack('month'), /was not deleted/)
  await store.goBack('month', (await store.versions('month'))[0].version, version)
  rmSync(root, { recursive: true })
})

/** A home with these dashboards on its screens. `now` reads the settings, and what each screen shows. */
const homeWith = async (on: Record<string, object>) => {
  const root = folder()
  const file = join(root, 'screens.json')
  writeFileSync(file, JSON.stringify({ port: 1, screens: Object.entries(on).map(([id, round], i) => ({ id, name: id, key: `${i}a`.repeat(32), ...round })) }))
  const things = { connections: new Map(), allowed: new Map(), mayChange: false }
  const store = openStore(join(root, 'dashboards'))
  for (const name of ['month', 'week', 'time', 'glance']) await store.save(name, null, files(name))
  const settings = () => JSON.parse(readFileSync(file, 'utf8')).screens as { id: string, dashboard: string | null, dashboards?: string[], turns?: object }[]
  const shown = new Map(settings().map(({ id, dashboard }) => [id, dashboard]))
  const screens = settings().map(({ id }) => ({
    id, reload: () => {}, state: () => { const one = settings().find((one) => one.id === id)!; return { id, dashboard: shown.get(id) ?? null, dashboards: one.dashboards ?? (one.dashboard ? [one.dashboard] : []) } },
    become: ({ dashboard, dashboards }: Screen, isChosen: boolean) => { if (isChosen || !dashboards.includes(shown.get(id)!)) shown.set(id, dashboard) },
  }))
  /** Opened anew for each command, as after a restart. */
  const command = async (method: string, path: string, body = {}) => {
    const manage = openManager({ file, store: openStore(join(root, 'dashboards')), screens, owned: () => ({ things, rights: new Map(), mail: new Map() }), take: (id: string) => { screens.splice(screens.findIndex((one) => one.id === id), 1) } } as unknown as Parameters<typeof openManager>[0])
    const answer = await manage(method, `/api/${path}`, JSON.stringify(body))
    assert.equal(answer.code, 200, JSON.stringify(answer.body))
    return Object(answer.body)
  }
  const now = () => Object.fromEntries(screens.map((one) => [one.id, [one.state().dashboards.join(), one.state().dashboard]]))
  return { command, now, settings, shown, end: () => rmSync(root, { recursive: true }) }
}

test('a dashboard that is put back stands where it was on each screen, and is shown where it was shown', async () => {
  const { command, now, settings, end } = await homeWith({ hall: { dashboards: ['month', 'week', 'time'], dashboard: 'week', turns: { from: { month: '07:00', week: '20:00' } } }, bed: { dashboard: 'week' }, den: { dashboard: 'time' } })
  const before = [now(), settings()]
  assert.deepEqual((await command('DELETE', 'dashboards/week')).screens, ['hall', 'bed'])
  assert.deepEqual(now(), { hall: ['month,time', 'month'], bed: ['', null], den: ['time', 'time'] })
  assert.deepEqual((await command('POST', 'dashboards/week/put-back')).screens, ['hall', 'bed'])
  assert.deepEqual([now(), settings()], before)
  await end()
})

test('a screen for which someone chose something else since is left alone, and so is one that is gone', async () => {
  const all = { dashboards: ['month', 'week', 'time'], dashboard: 'month' }
  const { command, now, shown, end } = await homeWith({ same: all, added: all, other: all, turned: all, single: { dashboard: 'month' }, gone: { dashboard: 'month' } })
  await command('DELETE', 'dashboards/month')
  await command('POST', 'screens/added', { dashboards: ['week', 'time', 'glance'] })
  await command('POST', 'screens/other', { dashboard: 'time' })
  await command('POST', 'screens/single', { dashboard: 'glance' })
  await command('DELETE', 'screens/gone')
  shown.set('turned', 'time')
  assert.deepEqual((await command('POST', 'dashboards/month/put-back')).screens, ['same', 'turned'])
  assert.deepEqual(now(), { same: ['month,week,time', 'month'], added: ['week,time,glance', 'week'], other: ['week,time', 'time'], turned: ['month,week,time', 'time'], single: ['glance', 'glance'] })
  await end()
})

test('of several that were deleted each gets its place back, whichever comes first', async () => {
  for (const order of [['month', 'week'], ['week', 'month']]) {
    const { command, now, end } = await homeWith({ hall: { dashboards: ['month', 'week', 'time'], dashboard: 'time' }, bed: { dashboards: ['month', 'week'], dashboard: 'month' } })
    for (const id of ['month', 'week']) await command('DELETE', `dashboards/${id}`)
    for (const id of order) await command('POST', `dashboards/${id}/put-back`)
    assert.deepEqual([now().hall, now().bed[0]], [['month,week,time', 'time'], 'month,week'])
    await end()
  }
})

test('an example becomes a dashboard, and going back leaves the screens alone', async () => {
  const root = folder()
  const file = join(root, 'screens.json')
  writeFileSync(file, '{ "port": 1, "screens": [] }')
  const things = { connections: new Map(), allowed: new Map(), mayChange: false }
  const store = openStore(join(root, 'dashboards'))
  const hall = { id: 'hall', state: () => ({ id: 'hall', dashboard: 'photo', dashboards: ['photo'] }), reload: () => assert.fail('nothing on the wall changes') }
  const manage = openManager({ file, store, screens: [hall], owned: () => ({ things, rights: new Map(), mail: new Map() }),
    actions: { list: async () => [{ id: 'ha', isConnected: true, actions: [{ name: 'states', changes: false }, { name: 'call_service', changes: true }] }] },
    rehearsals: { open: () => ({ call: async (_: string, action: string) => (action === 'states' ? [{ id: 'light.b', name: 'Lamp' }] : assert.fail('it was done')) }) },
  } as unknown as Parameters<typeof openManager>[0])
  const { body } = await manage('POST', '/api/dashboards', '{ "example": "photo" }')
  const { id, version } = body as { id: string, version: string }
  const [first] = await store.versions('photo')
  assert.deepEqual([id, first.by, first.asked?.slice(0, 9)], ['photo', 'Aplat', 'One photo'])
  await manage('POST', '/api/dashboards', '{ "example": "film" }')
  assert.equal((await store.file('film', 'art/severance.svg'))?.type, 'image/svg+xml')
  assert.equal(Object((await manage('POST', '/api/dashboards', '{ "example": "photo" }')).body).id, 'photo-2')
  const second = await store.save('photo', version, new Map([['index.html', Buffer.from('two')]]), { keepFor: ['hall'] })
  assert.equal((await manage('POST', '/api/dashboards/photo/back', JSON.stringify({ version: second, to: version, keep: true }))).code, 200)
  assert.equal(store.keptOn('photo', 'hall'), version)

  const choice = (action: string) => ({ ask: 'Which', from: ['ha', action, {}], example: { id: 'light.a', name: 'A' } })
  await store.save('lamps', null, files('one', { 'dashboard.json': json({ uses: { ha: ['states', 'call_service'] }, choices: { lamp: choice('states'), trick: choice('call_service') } }) }))
  assert.deepEqual(Object((await manage('GET', '/api/dashboards/lamps/choices', '')).body).offers, { lamp: [{ id: 'light.b', name: 'Lamp' }], trick: null }, 'a choice never does anything at home')
  rmSync(root, { recursive: true })
})

test('a dashboard says what someone chooses, and only that can be chosen', () => {
  const ada = { id: 'calendar.ada', name: 'Ada' }
  const given = {
    hours: { ask: 'Time', of: ['24 hours', '12 hours'] }, photos: { ask: 'Your pictures', files: 'image' }, stop: { ask: 'Your bus stop', example: 'Harbour' },
    people: { ask: 'Who lives here', from: ['ha', 'states', { kind: 'calendar' }], many: true, example: [ada] }, bins: { ask: 'The bins', from: ['ha', 'states'], example: ada },
  }
  const { choices } = readDashboard(json({ choices: given }))
  assert.deepEqual(Object.values(choices).map(usualOf), ['24 hours', [], 'Harbour', [ada], ada])
  const chosen = { hours: '12 hours', photos: ['photos/a.jpg'], stop: 'Mill', people: [ada, ada], bins: ada }
  assert.deepEqual(readChosen(choices, chosen), chosen)
  for (const wrong of [{ hours: 'noon' }, { photos: ['../a.jpg'] }, { stop: '' }, { people: ada }, { people: [] }, { bins: [ada] }, { bins: 'x' }, { toString: 'x' }, []]) assert.throws(() => readChosen(choices, wrong), JSON.stringify(wrong))
  for (const wrong of [{ ask: 'x' }, { of: ['a', 'b'] }, { ask: 'x', of: ['a'] }, { ask: 'x', files: 'any' }, { ask: 'x', from: ['ha', 'states'] }, { ask: 'x', of: ['a', 'b'], files: 'image' }]) assert.throws(() => readDashboard(json({ choices: { wrong } })), JSON.stringify(wrong))
})

test('a page gets what was chosen, and the usual for what was not or does not fit any more', () => {
  const { choices } = readDashboard(JSON.stringify({ name: 'Time', choices: { hours: { ask: 'Time', of: ['24 hours', '12 hours'] }, photos: { ask: 'Pictures', files: 'image' } } }))
  assert.deepEqual(choicesFor(choices, null), { hours: '24 hours', photos: [] })
  assert.deepEqual(choicesFor(choices, '{ "hours": "12 hours", "photos": "../x", "old": 1 }'), { hours: '12 hours', photos: [] })
  assert.deepEqual(choicesFor(choices, 'not json'), { hours: '24 hours', photos: [] })
})
