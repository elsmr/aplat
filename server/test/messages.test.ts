import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import { coverPage } from '../src/messages/cover.ts'
import { TooMany, openDesk } from '../src/messages/desk.ts'
import { STAYS, add, count, cover, covering, linesOf, nextMoment, readDraft, remove, withdraw, withoutOld } from '../src/messages/messages.ts'
import type { Message } from '../src/messages/messages.ts'
import { webSender } from '../src/messages/web.ts'
import type { Post, Sender } from '../src/things/connection.ts'
import { readSettings } from '../src/settings.ts'
import { follow, cut, hold, noHand } from '../src/touch.ts'
import { panels } from '@elsmr/aplat-dashboard/panel'
import { hurry } from './clock.ts'
import { PHOTO, TOKEN, pretendHome } from './pretend-home.ts'

hurry()

const NOW = Date.parse('2026-12-25T12:00:00Z')
const SCREENS = ['kitchen', 'hall']
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString()
const send = (open: readonly Message[], id: string, input: object, now = NOW, from = 'house') =>
  add(open, readDraft({ title: id, ...input }, SCREENS, now), { id, from, now, stays: () => STAYS })
const until = async (isTrue: () => unknown, most = 8000) => {
  const end = performance.now() + most
  while (!isTrue()) {
    assert.ok(performance.now() < end, `waited too long for ${isTrue}`)
    await wait(20)
  }
}

test('an urgent message covers its screens for a minute, and then is a line', () => {
  const open = send(send([], 'wash', {}), 'door', { level: 'now', screens: ['hall'], picture: 'x' })
  assert.deepEqual([covering(open, 'hall', NOW)?.id, covering(open, 'kitchen', NOW)], ['door', null])
  assert.deepEqual(linesOf(open, 'hall', NOW).map(({ id }) => id), ['wash'])
  assert.equal(nextMoment(open, NOW), NOW + STAYS)
  const later = NOW + STAYS
  assert.equal(covering(open, 'hall', later), null)
  assert.deepEqual(linesOf(open, 'hall', later).map(({ id, hasMore, at }) => [id, hasMore, at]), [['wash', false, ago(0)], ['door', true, ago(0)]])
  assert.deepEqual(linesOf(open, 'kitchen', later).map(({ id }) => id), ['wash'])
})

test('one that was under way for over a minute never covers anything, and after a day it is gone', () => {
  assert.equal(covering(send([], 'door', { level: 'now', at: ago(60) }), 'hall', NOW)?.id, 'door')
  const late = send([], 'door', { level: 'now', at: ago(61) })
  assert.deepEqual([covering(late, 'hall', NOW), linesOf(late, 'hall', NOW).length], [null, 1])
  assert.throws(() => readDraft({ title: 'x', at: ago(24 * 3600) }, SCREENS, NOW), /older than a day/)
  assert.deepEqual([withoutOld(late, NOW + 23 * 3_600_000).length, withoutOld(late, NOW + 24 * 3_600_000).length], [1, 0])
  assert.equal(readDraft({ title: 'x', at: ago(-500) }, SCREENS, NOW).at, NOW, 'the clock of a sender may be ahead')
})

test('a newer one with the same tag replaces it, only from the same sender', () => {
  const first = send(send([], 'a', { tag: 'door', level: 'now' }), 'b', { tag: 'door' }, NOW, 'other')
  const next = send(first, 'c', { tag: 'door' })
  assert.deepEqual([next.map(({ id }) => id), covering(next, 'hall', NOW)], [['b', 'c'], null])
  assert.deepEqual(send(send([], 'a', {}), 'b', {}).length, 2)
  assert.deepEqual(withdraw(next, 'house', 'door').map(({ id }) => id), ['b'])
})

test('seen is seen on all screens, and the one below it is next', () => {
  const open = send(send([], 'leak', { level: 'now' }), 'door', { level: 'now' }, NOW + 1)
  assert.equal(covering(open, 'hall', NOW + 1)?.id, 'door')
  assert.deepEqual(SCREENS.map((screen) => covering(remove(open, 'door'), screen, NOW + 1)?.id), ['leak', 'leak'])
  const again = cover(send([], 'wash', {}), 'wash', 'hall', NOW + STAYS)
  assert.deepEqual(SCREENS.map((screen) => covering(again, screen, NOW)?.id), [undefined, 'wash'])
})

test('there are never more than twenty, and ten in a minute', () => {
  const open = Array.from({ length: 25 }, (_, i) => String(i)).reduce((all, id) => send(all, id, {}), [] as readonly Message[])
  assert.deepEqual([open.length, open[0].id], [20, '5'])
  const ten = Array.from({ length: 10 }, (_, i) => i * 1000).reduce((all, now) => count(all, now)!, [] as readonly number[])
  assert.deepEqual([count(ten, 59_999), count(ten, 60_000)?.length], [null, 10])
})

test('what is wrong is refused with a reason', () => {
  for (const [input, reason] of [
    [null, /must look like/], [[], /must look like/], [{}, /"title"/], [{ title: ' ' }, /"title"/], [{ title: 'x'.repeat(101) }, /"title"/], [{ title: 'x', text: 5 }, /"text"/],
    [{ title: 'x', text: 'x'.repeat(501) }, /"text"/], [{ title: 'x', level: 'NOW' }, /"level"/], [{ title: 'x', at: 'soon' }, /"at"/], [{ title: 'x', html: '<b>' }, /only has these fields/],
    [{ title: 'x', buttons: Array(3).fill({ id: 'a', title: 'A' }) }, /"buttons"/], [{ title: 'x', buttons: [{ id: 'a' }] }, /"buttons"/], [{ title: 'x', screens: ['attic'] }, /kitchen, hall/], [{ title: 'x', screens: [] }, /kitchen, hall/],
  ] as const) assert.throws(() => readDraft(input, SCREENS, NOW), reason)
})

test('nothing in a message is code or an address on its page', () => {
  const evil = '"><script src=//evil.test>'
  const [message] = send([], 'id', { title: evil, text: evil, picture: `http://evil.test/${evil}`, buttons: [{ id: evil, title: evil }] })
  const page = coverPage(message, 2)
  assert.ok(!page.includes('evil.test>') && !page.includes('http://evil') && !/<script/i.test(page))
  assert.match(page, /&#34;&#62;&#60;script/)
  assert.match(page, /src="\/id\/picture"/)
})

test('a finger that is down when another page comes does nothing more, and one that comes right after neither', () => {
  const panel = panels['reterminal-e1003']
  const finger = [{ id: 1, x: 500, y: 500, size: 20 }]
  const held = hold(follow(noHand(panel), finger, 1000).hand)
  const { hand, acts } = cut(held.hand, 1400)
  assert.deepEqual(acts, [{ kind: 'cancel' }])
  const moved = follow(hand, [{ ...finger[0], x: 900 }], 1500)
  const lifted = follow(moved.hand, [], 3000)
  assert.deepEqual([...moved.acts, ...lifted.acts].map(({ kind }) => kind), ['ended'])
  const free = cut(noHand(panel), 1000).hand
  const tap = (at: number) => follow(follow(free, finger, at).hand, [], at + 50).acts.map(({ kind }) => kind)
  assert.deepEqual([tap(1400), tap(1600)], [['ended'], ['mouse', 'mouse', 'ended']])
})

test('the desk tells the sender once, and refuses the eleventh', async () => {
  const seen: unknown[] = []
  const said: string[] = []
  const desk = openDesk([{ id: 'hall', extra: 0 }, { id: 'kitchen', extra: 0 }], (text) => said.push(text))
  const sender: Sender = { name: 'app', picture: async () => ({ type: 'image/svg+xml', bytes: Buffer.from('<svg>') }), seen: async ({ title }, button) => { seen.push([title, button]) } }
  let heard = 0
  const [hall, kitchen] = ['hall', 'kitchen'].map((id) => desk.of(id))
  hall.listen(() => { heard++ })
  const id = desk.send(sender, { title: 'Door', level: 'now', picture: 'x', screens: ['hall'] })
  assert.deepEqual([hall.covering()?.id, kitchen.covering(), heard], [id, null, 2])
  assert.equal(await desk.picture(id), null, 'an SVG can do more than show a picture')
  kitchen.seen(id)
  assert.equal(hall.covering()?.id, id, 'a page only closes what is on its own screen')
  desk.seen(id, 'open')
  desk.seen(id, 'open')
  assert.deepEqual([seen, hall.covering(), desk.find(id), said.length], [[['Door', 'open']], null, null, 1])
  for (let i = 0; i < 9; i++) assert.throws(() => desk.send(sender, {}), /"title"/)
  assert.throws(() => desk.send(sender, { title: 'x' }), TooMany)
  assert.ok(desk.send({ ...sender, name: 'other' }, { title: 'x' }))
})

test('screens and pages hear by themselves that the minute is over', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW })
  const [hall, small] = [{ id: 'hall', extra: 0 }, { id: 'small', extra: 900_000 }]
  const desk = openDesk([hall, small], () => {})
  const heard: unknown[] = []
  desk.of('hall').listen(() => heard.push([desk.of('hall').covering()?.title, desk.of('hall').lines().length]))
  desk.send({ name: 'app', picture: async () => { throw new Error('none') }, seen: async () => {} }, { title: 'Door', level: 'now' })
  t.mock.timers.tick(STAYS - 1)
  assert.deepEqual(heard, [[undefined, 0], ['Door', 0]])
  t.mock.timers.tick(1)
  assert.deepEqual(heard.at(-1), [undefined, 1])
  assert.equal(desk.of('small').covering()?.title, 'Door', 'a screen that fetches gets it in its next picture')
  t.mock.timers.tick(900_000)
  assert.equal(desk.of('small').covering(), null)
  t.mock.timers.tick(24 * 3_600_000)
  assert.deepEqual(heard.at(-1), [undefined, 0])
})

test('a page gets and closes only what it may, also when that changes', () => {
  const desk = openDesk([{ id: 'hall', extra: 0 }], () => {})
  let may: readonly string[] = []
  const mail = desk.of('hall', () => may)
  const heard: number[] = []
  mail.listen(() => heard.push(mail.lines().length))
  const id = desk.send({ name: 'app', picture: async () => { throw new Error('none') }, seen: async () => {} }, { title: 'Code of the safe' })
  mail.seen(id)
  mail.open(id)
  assert.deepEqual([heard, desk.of('hall').covering()], [[0, 0], null])
  may = ['read']
  desk.tell()
  mail.seen(id)
  assert.deepEqual([heard.at(-1), desk.find(id)?.id], [1, id])
  mail.open(id)
  assert.equal(desk.of('hall').covering()?.id, id)
  may = ['read', 'seen']
  mail.seen(id)
  assert.equal(desk.find(id), null)
})

test('the page of a message needs nothing from a dashboard', () => {
  assert.doesNotMatch(readFileSync(new URL('../src/messages/cover.ts', import.meta.url), 'utf8'), /dashboards/)
  assert.match(coverPage(send([], 'id', {})[0], 2), /@font-face/)
})

test('an app gives an address for its picture and hears what was seen', async (t) => {
  const heard: { url?: string, site?: string, body: string }[] = []
  const web = createServer(async (request, response) => {
    const parts: Buffer[] = []
    for await (const part of request) parts.push(part)
    heard.push({ url: request.url, site: request.headers['sec-fetch-site'] as string, body: String(Buffer.concat(parts)) })
    if (request.url === '/moved') return response.writeHead(302, { location: '/photo' }).end()
    if (request.url === '/big') return response.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.alloc(5_000_001))
    response.writeHead(200, { 'content-type': 'image/png; x=1' }).end(PHOTO)
  }).listen(0)
  await once(web, 'listening')
  t.after(() => web.close())
  const base = `http://127.0.0.1:${(web.address() as AddressInfo).port}`
  const sender = webSender('app', `${base}/seen`)
  assert.deepEqual(await sender.picture(`${base}/photo`), { type: 'image/png', bytes: PHOTO })
  assert.equal(heard[0].site, 'cross-site', 'our own server refuses this')
  await assert.rejects(sender.picture(`${base}/moved`), /no answer/)
  await assert.rejects(sender.picture(`${base}/big`), /too much/)
  await assert.rejects(sender.picture('file:///etc/passwd'), /http/)
  const [message] = send([], 'id', { title: 'Door', tag: 'door' })
  await sender.seen(message, 'open')
  assert.deepEqual(JSON.parse(heard.at(-1)!.body), { id: 'id', tag: 'door', title: 'Door', button: 'open' })
})

test('Home Assistant sees a phone for each screen, also after a restart or when one was removed', { timeout: 60_000 }, async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  let kept: unknown = null
  const sent: { input: any, sender: Omit<Sender, 'name'> }[] = []
  const said: string[] = []
  const gone: string[] = []
  const post = (): Post => ({
    screens: [{ id: 'hall', name: 'Hall' }], kept, keep: async (value) => { kept = value },
    send: (input, sender) => {
      if (Object(input).title === 'refuse') throw new Error('Too much.')
      sent.push({ input, sender })
    },
    withdraw: (tag) => { gone.push(tag) },
  })
  const open = () => homeAssistant.open(null, { url: home.url, token: TOKEN }, [], () => {}, (text) => said.push(text), { post: post() })
  const phones = () => [...home.phones.values()].map(({ device_name: name }) => name).toSorted()
  const first = open()
  await until(() => home.notify('screen-hall', { message: 'Someone at the door', title: 'Doorbell', data: { level: 'now', tag: 'door', camera: 'camera.door', actions: [{ action: 'SEEN', title: 'Seen' }, { title: 'broken' }] } }))
  await until(() => sent.length === 1)
  const { input, sender } = sent[0]
  assert.deepEqual(readDraft(input, SCREENS, Date.now()).screens, ['hall'])
  assert.deepEqual([input.title, input.text, input.level, input.buttons], ['Doorbell', 'Someone at the door', 'now', [{ id: 'SEEN', title: 'Seen' }]])
  assert.deepEqual((await sender.picture('camera.door')).bytes, PHOTO)
  await assert.rejects(sender.picture('camera.door/../../states'), /camera/)
  await sender.seen({ tag: 'door' } as Message, null)
  assert.deepEqual(home.events, [{ from: 'screen-hall', type: 'fire_event', data: { event_type: 'mobile_app_notification_action', event_data: { action: 'SEEN', tag: 'door' } } }])
  await until(() => home.notify('all-screens', { message: 'Wash is done', data: { level: 'sooon', tag: 5, camera: 7, at: 'x' } }))
  home.notify('all-screens', { message: 'clear_notification', data: { tag: 'door' } })
  home.notify('all-screens', { message: 'x', title: 'refuse' })
  await until(() => said.some((text) => text.includes('Too much.')))
  const all = readDraft(sent[1].input, SCREENS, Date.now())
  assert.deepEqual([all.title, all.level, all.tag, all.screens, gone], ['Wash is done', 'later', '5', SCREENS, ['door']])
  assert.deepEqual(phones(), ['All screens', 'Hall screen'])
  assert.ok(!home.heard.some(({ type }) => type === 'subscribe_entities'), 'nothing was asked about the home')
  first.close()

  const hooks = [...home.phones.keys()]
  const second = open()
  t.after(second.close)
  await until(() => home.notify('screen-hall', { message: 'again' }))
  assert.deepEqual([...home.phones.keys()], hooks, 'the same phones')
  second.close()
  home.phones.clear()
  const third = open()
  t.after(third.close)
  await until(() => home.phones.size === 2, 40_000)
  assert.deepEqual(phones(), ['All screens', 'Hall screen'])
  assert.ok(!said.join().match(new RegExp([TOKEN, ...hooks, ...home.phones.keys()].join('|'))), 'the log has no secrets')
})

test('a phone has its own tags, and no field that an automation leaves out or fills too far stops a message', async (t) => {
  const home = await pretendHome()
  const desk = openDesk(SCREENS.map((id) => ({ id, extra: 0 })), () => {})
  const said: string[] = []
  const post: Post = {
    screens: SCREENS.map((id) => ({ id, name: id })), kept: null, keep: async () => {},
    send: (input, sender) => { desk.send({ name: 'house', ...sender }, input) }, withdraw: (tag, phone) => desk.withdraw({ name: 'house', phone }, tag),
  }
  const { close } = homeAssistant.open(null, { url: home.url, token: TOKEN }, [], () => {}, (text) => said.push(text), { post })
  t.after(() => { close(); return home.stop() })
  const titles = () => SCREENS.map((screen) => desk.of(screen).covering()?.title)
  const door = (title: string, more = {}) => ({ title, message: 'x', data: { level: 'now', tag: 'door', ...more } })
  await until(() => home.phones.size === 3 && ['screen-kitchen', 'screen-hall'].every((phone) => home.notify(phone, { message: 'clear_notification', data: { tag: 'none' } })))
  home.notify('screen-kitchen', door('Door'))
  home.notify('screen-hall', door('Door'))
  await until(() => titles()[1])
  assert.deepEqual(titles(), ['Door', 'Door'])
  home.notify('screen-kitchen', { message: 'clear_notification', data: { tag: 'door' } })
  await until(() => !titles()[0])
  assert.deepEqual(titles(), [undefined, 'Door'])
  const long = 'x'.repeat(2000)
  for (const [push, title] of [
    [door('D'.repeat(101)), 'D'.repeat(100)], [{ ...door('Text'), message: long }, 'Text'], [door('Empty', { tag: '', camera: '', at: '', actions: '' }), 'Empty'],
    [door('Spaces', { tag: ' ', camera: ' ', actions: [{ action: ' ', title: ' ' }] }), 'Spaces'], [door('Long', { tag: long, camera: long, actions: [{ action: long, title: long }] }), 'Long'], [door('', { tag: null }), 'x'], [{ ...door(' '), message: '' }, 'Home Assistant'],
  ] as const) {
    home.notify('screen-hall', push)
    await until(() => titles()[1] === title, 1000)
  }
  assert.deepEqual(said.filter((text) => text.includes('refused')), [])
})

test('a sign-in that ends after its connection was closed keeps nothing', async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  const real = fetch
  const asked = t.mock.method(globalThis, 'fetch', async (...ask: Parameters<typeof fetch>) => { await wait(200); return real(...ask) })
  const kept: unknown[] = []
  const post: Post = { screens: [], kept: null, keep: async (value) => { kept.push(value) }, send: () => {}, withdraw: () => {} }
  const { close } = homeAssistant.open(null, { url: home.url, token: TOKEN }, [], () => {}, () => {}, { post })
  await until(() => asked.mock.callCount() === 1)
  close()
  await until(() => home.phones.size === 1)
  await wait(100)
  assert.deepEqual(kept, [])
})

test('the settings say who may send messages', () => {
  const read = (messages: unknown, screens: object[] = []) => readSettings(JSON.stringify({ port: 1, screens, messages })).messages
  const key = 'ab'.repeat(32)
  assert.deepEqual(read(undefined), { from: [], apps: [] })
  assert.deepEqual(read({ from: ['house'], apps: { cam: { key, answer: 'http://127.0.0.1/' } } }), { from: ['house'], apps: [{ name: 'cam', key: Buffer.from(key, 'hex'), answer: 'http://127.0.0.1/' }] })
  assert.throws(() => read({ apps: { cam: { key: 'x' } } }), /openssl/)
  assert.throws(() => read({ apps: { cam: { key, answer: 'ftp://x' } } }), /"answer"/)
  assert.throws(() => read({ from: 'house' }), /"from"/)
  assert.deepEqual([...readSettings(JSON.stringify({ port: 1, screens: [], messages: { dashboards: { home: ['read'] } } })).mail], [['home', ['read']]])
  for (const dashboards of [{ Home: ['read'] }, { home: 'read' }, { home: ['send'] }]) assert.throws(() => read({ dashboards }), /"dashboards" of "messages"/)
  assert.throws(() => read({ apps: { cam: { key } } }, [{ id: 'a', name: 'a', key, url: 'http://127.0.0.1/' }]), /same key/)
})
