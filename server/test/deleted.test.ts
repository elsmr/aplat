import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import './temp.ts'
import { readChanges } from '../src/dashboards/dashboard.ts'
import { openStore } from '../src/dashboards/store.ts'
import { openManager } from '../src/manager.ts'
import type { Screen } from '../src/settings.ts'

const folder = () => mkdtempSync(`${tmpdir()}/dashboards-`)
const json = (more = {}) => JSON.stringify({ name: 'Clock', ...more })
const files = (html: string, more = {}) => readChanges({ 'dashboard.json': json(), 'index.html': html, ...more })

test('a deleted dashboard leaves its screens, keeps its name and its versions, and can be put back', async () => {
  const root = folder()
  const file = join(root, 'screens.json')
  writeFileSync(file, JSON.stringify({ port: 1, screens: [{ id: 'hall', name: 'Hall', key: 'ab'.repeat(32), dashboards: ['month', 'week'], dashboard: 'month' }, { id: 'bed', name: 'Bed', key: 'cd'.repeat(32), dashboard: 'month' }] }))
  const things = { connections: new Map(), allowed: new Map(), mayChange: false }
  const store = openStore(join(root, 'dashboards'))
  const shows: Record<string, string[]> = { hall: ['month', 'week'], bed: ['month'] }
  const screens = Object.keys(shows).map((id) => ({ id, state: () => ({ id, dashboard: shows[id][0] ?? null, dashboards: shows[id] }), reload: () => {}, become: (next: Screen) => { shows[id] = [...next.dashboards] } }))
  const manage = openManager({ file, store, screens, owned: () => ({ things, rights: new Map(), mail: new Map(), links: {} }) } as unknown as Parameters<typeof openManager>[0])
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
    const manage = openManager({ file, store: openStore(join(root, 'dashboards')), screens, owned: () => ({ things, rights: new Map(), mail: new Map(), links: {} }), take: (id: string) => { screens.splice(screens.findIndex((one) => one.id === id), 1) } } as unknown as Parameters<typeof openManager>[0])
    const answer = await manage(method, `/api/${path}`, JSON.stringify(body))
    assert.equal(answer.code, 200, JSON.stringify(answer.body))
    return Object(answer.body)
  }
  const now = () => Object.fromEntries(screens.map((one) => [one.id, [one.state().dashboards.join(), one.state().dashboard]]))
  return { command, now, settings, shown, end: () => rmSync(root, { recursive: true }) }
}

test('a dashboard that is put back stands where it was on each screen, and is shown where it was shown', async () => {
  const { command, now, settings, end } = await homeWith({ hall: { dashboards: ['month', 'week', 'time'], dashboard: 'week', turns: { plans: [{ on: ['mon', 'tue'], blocks: [{ at: '07:00', dashboard: 'month' }, { at: '20:00', dashboard: 'week' }] }, { on: ['sun'], blocks: [{ at: '10:00', dashboard: 'week' }] }], other: 'time' } }, bed: { dashboard: 'week' }, den: { dashboard: 'time' } })
  const before = [now(), settings()]
  assert.deepEqual((await command('DELETE', 'dashboards/week')).screens, ['hall', 'bed'])
  assert.deepEqual(now(), { hall: ['month,time', 'month'], bed: ['', null], den: ['time', 'time'] })
  assert.deepEqual((await command('POST', 'dashboards/week/put-back')).screens, ['hall', 'bed'])
  assert.deepEqual([now(), settings()], before)
  end()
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
  end()
})

test('of several that were deleted each gets its place back, whichever comes first', async () => {
  for (const order of [['month', 'week'], ['week', 'month']]) {
    const { command, now, end } = await homeWith({ hall: { dashboards: ['month', 'week', 'time'], dashboard: 'time' }, bed: { dashboards: ['month', 'week'], dashboard: 'month' } })
    for (const id of ['month', 'week']) await command('DELETE', `dashboards/${id}`)
    for (const id of order) await command('POST', `dashboards/${id}/put-back`)
    assert.deepEqual([now().hall, now().bed[0]], [['month,week,time', 'time'], 'month,week'])
    end()
  }
})

test('an example becomes a dashboard, and going back leaves the screens alone', async () => {
  const root = folder()
  const file = join(root, 'screens.json')
  writeFileSync(file, '{ "port": 1, "screens": [] }')
  const things = { connections: new Map(), allowed: new Map(), mayChange: false }
  const store = openStore(join(root, 'dashboards'))
  const hall = { id: 'hall', state: () => ({ id: 'hall', dashboard: 'photo', dashboards: ['photo'] }), reload: () => assert.fail('nothing on the wall changes') }
  const manage = openManager({ file, store, screens: [hall], owned: () => ({ things, rights: new Map(), mail: new Map(), links: {} }),
    actions: { list: async () => [{ id: 'ha', isConnected: true, actions: [{ name: 'states', changes: false }, { name: 'call_service', changes: true }] }] },
    rehearsals: { open: () => ({ call: async (_: string, action: string) => (action === 'states' ? [{ id: 'light.b', name: 'Lamp' }] : assert.fail('it was done')) }) },
  } as unknown as Parameters<typeof openManager>[0])
  const { body } = await manage('POST', '/api/dashboards', '{ "example": "photo" }')
  const { id, version } = body as { id: string, version: string }
  const [first] = await store.versions('photo')
  assert.deepEqual([id, first.by, first.asked?.slice(0, 9)], ['photo', 'Aplat', 'One photo'])
  await manage('POST', '/api/dashboards', '{ "example": "home" }')
  assert.equal((await store.file('home', 'fonts/clock-slab.woff2'))?.type, 'font/woff2')
  assert.equal(Object((await manage('POST', '/api/dashboards', '{ "example": "photo" }')).body).id, 'photo-2')
  const second = await store.save('photo', version, new Map([['index.html', Buffer.from('two')]]), { keepFor: ['hall'] })
  assert.equal((await manage('POST', '/api/dashboards/photo/back', JSON.stringify({ version: second, to: version, keep: true }))).code, 200)
  assert.equal(store.keptOn('photo', 'hall'), version)

  const choice = (action: string) => ({ ask: 'Which', from: ['ha', action, {}], example: { id: 'light.a', name: 'A' } })
  await store.save('lamps', null, files('one', { 'dashboard.json': json({ uses: { ha: ['states', 'call_service'] }, choices: { lamp: choice('states'), trick: choice('call_service') } }) }))
  assert.deepEqual(Object((await manage('GET', '/api/dashboards/lamps/choices', '')).body).offers, { lamp: [{ id: 'light.b', name: 'Lamp' }], trick: null }, 'a choice never does anything at home')
  rmSync(root, { recursive: true })
})
