import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import './temp.ts'
import { openActions } from '../src/actions/actions.ts'
import type { News } from '../src/actions/actions.ts'
import { catalog, withIds } from '../src/actions/catalog.ts'
import type { App } from '../src/actions/catalog.ts'
import { checkPlace, isAtHome } from '../src/connections/app/sign-in.ts'
import { openStore } from '../src/dashboards/store.ts'
import { openManager } from '../src/manager.ts'
import { readSettings } from '../src/settings.ts'
import type { Owned } from '../src/settings.ts'
import { openThings } from '../src/things/things.ts'
import { hurry } from './clock.ts'
import { pretendMcp, pretendSignIn } from './pretend-mcp.ts'

hurry()

type Says = Parameters<typeof pretendSignIn>[0]

const laundry: App = {
  id: 'laundry', name: 'Laundry', what: 'The washing machine', isPopular: false, connect: 'sign-in', address: '{address}/mcp', key: null,
  signIn: { resource: '{address}', scope: 'washing:read washing:write' }, docs: 'https://example.com', sure: 'high', why: 'Only for these tests.',
}
/** No app of the real catalog has both an address at home and a sign-in of which we choose the scope. */
;(catalog as App[]).push(laundry)

/** A manager and an app that wants a sign-in. `heard` is all that the manager ever answered or logged. */
const start = async (says?: Says) => {
  const signIn = pretendSignIn(says)
  const app = await pretendMcp('greets', { signIn })
  const folder = mkdtempSync(`${tmpdir()}/sign-in-`)
  const file = `${folder}/screens.json`
  writeFileSync(file, JSON.stringify({ port: 4180, screens: [] }), { mode: 0o600 })
  const heard: string[] = []
  let owned: Owned = readSettings(readFileSync(file, 'utf8'), folder)
  const home = openThings(owned.things, (...text) => heard.push(text.join(' ')))
  const actions = openActions({ connected: () => withIds(home.offers()).map((one) => ({ ...one, name: one.title })) })
  const manage = openManager({
    actions, file, store: openStore(`${folder}/dashboards`), screens: [], home, owned: () => owned, connected: () => ({ needs: [] }),
    own: (next, changed) => { owned = next; home.become(next.things, changed); actions.refresh() },
  } as Partial<Parameters<typeof openManager>[0]> as Parameters<typeof openManager>[0])
  const call = async (method: string, path: string, body?: object) => {
    const answer = await manage(method, `/api/${path}`, body ? JSON.stringify(body) : '')
    heard.push(JSON.stringify(answer))
    return answer.body as any
  }
  const secret = `${folder}/screens.json.laundry.secret`
  return {
    app, signIn, folder, heard, actions, call, secret,
    saved: () => JSON.parse(readFileSync(secret, 'utf8')),
    back: (answer: URLSearchParams) => call('GET', `signed-in?${answer}`),
    connect: async () => {
      const { signIn: address } = await call('POST', 'connections', { app: 'laundry', address: app.origin })
      return call('GET', `signed-in?${signIn.allow(address)}`)
    },
  }
}

test('an app is connected by signing in, and no token is ever told', async (t) => {
  const { app, signIn, folder, heard, actions, call, secret, saved, back } = await start()
  t.after(app.stop)
  const { signIn: address } = await call('POST', 'connections', { app: 'laundry', address: app.origin })
  const asked = Object.fromEntries(new URL(address).searchParams)
  assert.deepEqual([asked.redirect_uri, asked.code_challenge_method, asked.resource, asked.scope, asked.response_type],
    ['http://127.0.0.1:4180/signed-in', 'S256', app.origin, 'washing:read washing:write', 'code'])
  assert.deepEqual(readdirSync(folder).toSorted(), ['dashboards', 'screens.json'])

  const answer = signIn.allow(address)
  assert.match((await back(new URLSearchParams({ ...Object.fromEntries(answer), state: 'of-a-stranger' }))).problem, /not started here/)
  const connected = await back(answer)
  assert.deepEqual([connected.name, connected.id, connected.kind, connected.title], ['laundry', 'laundry', 'mcp', 'Laundry'])
  assert.match((await back(answer)).problem, /not started here/, 'each is good once')
  assert.equal(statSync(secret).mode & 0o777, 0o600)
  assert.equal(saved().signIn.access, signIn.good.access)
  assert.deepEqual(await actions.call('laundry', 'get_washing', {}), { left: 40 })
  for (const token of signIn.heard.all) assert.ok(!heard.join().includes(token))
  await call('DELETE', 'connections/laundry')
  assert.deepEqual(readdirSync(folder).toSorted(), ['dashboards', 'screens.json'])
})

test('a token that ran out is changed once for all who ask, and the new one is saved', async (t) => {
  const { app, signIn, actions, connect, saved } = await start()
  t.after(app.stop)
  await connect()
  signIn.good.access = 'ran-out'
  const count = signIn.heard.tokens.length
  await Promise.all([1, 2, 3, 4].map((left) => actions.call('laundry', 'get_washing', { left })))
  assert.deepEqual([signIn.heard.tokens.length - count, saved().signIn.access, saved().signIn.refresh], [1, signIn.good.access, signIn.good.refresh])
  signIn.good.access = 'ran-out-again'
  signIn.heard.isAway = true
  await assert.rejects(actions.call('laundry', 'get_note', {}), /does not answer now/)
  signIn.heard.isAway = false
  assert.equal(await actions.call('laundry', 'get_note', {}), 'a note', 'a place that was away for a while ends nothing')
})

test('a sign-in that is over keeps the last answer, says so once, asks the app nothing more, and can be done again', async (t) => {
  const { app, signIn, actions, connect, call, back } = await start()
  t.after(app.stop)
  await connect()
  const news: News[] = []
  t.after(actions.follow('laundry', 'get_washing', {}, { every: 5 }, (one) => news.push(one)))
  const until = async (isTrue: () => boolean) => { for (let i = 0; i < 200 && !isTrue(); i++) await new Promise((resolve) => setTimeout(resolve, 50)); assert.ok(isTrue()) }
  await until(() => news.length === 1)
  Object.assign(signIn.good, { access: '', refresh: '' })
  await until(() => news.length === 2)
  assert.deepEqual([news[1].answer, news[1].problem], [{ left: 40 }, 'The sign-in of this app is over. Sign in again in Aplat.'])
  const [one] = (await call('GET', 'connections')).connections
  assert.deepEqual([one.state, one.problem], ['signed-out', news[1].problem])
  const count = signIn.heard.paths.length
  await assert.rejects(actions.call('laundry', 'start_washing', {}), /sign-in of this app is over/)
  assert.deepEqual([signIn.heard.paths.length, news.length], [count, 2])

  const { signIn: address } = await call('POST', 'connections', { app: 'laundry' })
  assert.equal((await back(signIn.allow(address))).state, 'unused')
  await until(() => news.at(-1)?.problem === null)
})

test('an app cannot send us to other places in the home, or to a sign-in that is not safe', async (t) => {
  const victim = await pretendMcp('greets', { needsKey: false })
  t.after(victim.stop)
  for (const [says, problem] of [
    [{ resource: { authorization_servers: [victim.origin] } }, /not safe: it has no https/],
    [{ resource: { authorization_servers: ['https://127.0.0.1:1'] } }, /another place in your home/],
    [{ resource: { authorization_servers: ['https://localhost:1'] } }, /another place in your home/],
    [{ resource: { resource: `${victim.origin}/mcp` } }, /says that it is another app/],
    [{ server: { token_endpoint: `${victim.origin}/token` } }, /not safe: it has no https/],
    [{ server: { registration_endpoint: 'https://[::1]:1/register' } }, /another place in your home/],
    [{ server: { authorization_endpoint: 'javascript:alert(1)' } }, /not safe|not say well/],
    [{ server: { issuer: 'https://example.com' } }, /did not work/],
    [{ server: { registration_endpoint: undefined } }, /only lets in apps that its maker knows/],
    [{ server: { code_challenge_methods_supported: ['plain'] } }, /not safe enough/],
  ] satisfies [Says, RegExp][]) {
    const { app, call } = await start(says)
    t.after(app.stop)
    const { problem: said, signIn } = await call('POST', 'connections', { address: app.url })
    assert.equal(signIn, undefined)
    assert.match(said, problem, JSON.stringify(says))
  }
  assert.deepEqual(victim.heard, [])
  for (const one of ['10.1.2.3', '192.168.0.1', '172.20.0.1', '100.100.1.1', '169.254.169.254', '127.0.0.1', '0.0.0.0', '::1', '::ffff:192.168.0.1', 'fd00::1', 'fe80::1']) assert.ok(isAtHome(one), one)
  for (const one of ['1.1.1.1', '2606:4700::1111', '::ffff:1.1.1.1']) assert.ok(!isAtHome(one), one)
  await checkPlace('http://192.168.0.5:5700', 'http://192.168.0.5:5700/authorize')
  await assert.rejects(checkPlace('http://192.168.0.5:5700', 'http://192.168.0.5:80/'), /not safe/)
})

test('who says no, or comes back with the name of another place, is not connected', async (t) => {
  const { app, signIn, call, back } = await start()
  t.after(app.stop)
  const begin = async () => signIn.allow((await call('POST', 'connections', { address: app.origin })).signIn)
  assert.match((await back(new URLSearchParams({ error: 'access_denied', state: (await begin()).get('state')! }))).problem, /did not allow/)
  assert.match((await back(new URLSearchParams({ ...Object.fromEntries(await begin()), iss: 'https://example.com' }))).problem, /did not work/)
  assert.match((await back(new URLSearchParams({ ...Object.fromEntries(await begin()), code: 'guessed' }))).problem, /did not work: invalid_grant/)
  assert.deepEqual((await call('GET', 'connections')).connections, [])
  assert.equal((await back(await begin())).name, 'washing-machine')
})

test('from another computer someone pastes the address of the page that did not open', async (t) => {
  const { app, signIn, heard, call } = await start()
  t.after(app.stop)
  const begin = async () => (await call('POST', 'connections', { app: 'laundry', address: app.origin })).signIn as string
  const paste = (from: string, address: unknown) => call('POST', 'signed-in', { signIn: from, address })
  const backTo = (answer: URLSearchParams) => `http://127.0.0.1:4180/signed-in?${answer}`
  const [mine, other] = [await begin(), await begin()]
  const [answer, ofOther] = [mine, other].map((one) => backTo(signIn.allow(one)))
  const asked = signIn.heard.paths.length

  for (const wrong of [5, null]) assert.match((await paste(mine, wrong)).problem, /"address" must be a text/)
  for (const wrong of ['', 'hello', mine, 'http://127.0.0.1:4180/signed-in', answer.split('&state')[0], `${answer}${'x'.repeat(10_000)}`]) assert.match((await paste(mine, wrong)).problem, /whole address/, String(wrong).slice(0, 80))
  assert.match((await paste(mine, ofOther)).problem, /another sign-in/)
  assert.match((await paste('no address', answer)).problem, /another sign-in/)
  assert.equal(signIn.heard.paths.length, asked, 'nothing that is pasted is fetched, and no code is used')

  assert.equal((await paste(mine, `  ${answer.replace('http://', '').replace('127.0.0.1:4180', app.origin.slice(7))}#top\n`)).title, 'Laundry', 'only what stands behind the ? counts')
  assert.match((await paste(mine, answer)).problem, /not started here/, 'each is good once')
  assert.match((await paste(other, `${ofOther.replace(/code=[^&]+/, 'code=guessed')}`)).problem, /did not work: invalid_grant/)
  assert.match((await paste(other, ofOther)).problem, /not started here/)
  for (const token of signIn.heard.all) assert.ok(!heard.join().includes(token))
})

test('a sign-in is good for ten minutes', async (t) => {
  const { app, signIn, call } = await start()
  t.after(app.stop)
  const { signIn: address } = await call('POST', 'connections', { app: 'laundry', address: app.origin })
  const back = `http://127.0.0.1:4180/signed-in?${signIn.allow(address)}`
  t.mock.method(Date, 'now', ((now) => () => now + 10 * 60_000 + 1)(Date.now()))
  assert.match((await call('POST', 'signed-in', { signIn: address, address: back })).problem, /took too long/)
})

test('a page gets a picture only when an answer of the app named it', async (t) => {
  const { app, actions, connect } = await start()
  t.after(app.stop)
  await connect()
  const picture = (address: string) => actions.call('laundry', 'get_picture', { address })
  await actions.call('laundry', 'list_photos', {})
  assert.equal(await picture('/images/1'), `data:image/png;base64,${Buffer.from('png').toString('base64')}`)
  await assert.rejects(picture('/images/words'), /not a picture/)
  for (const address of ['/images/3', '//127.0.0.1:1/x', '/images/2', '/token']) await assert.rejects(picture(address), /No answer of this app named/)
})
