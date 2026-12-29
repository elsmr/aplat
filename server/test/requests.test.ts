import assert from 'node:assert/strict'
import { test } from 'node:test'
import { REQUESTS, asked } from '../src/requests.ts'

type Command = keyof typeof REQUESTS
/** What the app sends today, and a field that only a newer one knows. */
const GOOD: Readonly<Partial<Record<Command, readonly object[]>>> = {
  'POST newest': [{ asks: false }], 'POST signed-in': [{ signIn: 'https://a.example/x', address: 'http://127.0.0.1/signed-in?code=1' }],
  'POST screens': [{ name: 'Küche', model: 'trmnl' }, { name: 'Hall', model: 'other', size: { width: 800, height: 480, shades: 2 }, turn: 90 }],
  'POST screens/id': [{ dashboard: null }, { dashboards: ['home'], turns: null }, { turns: { every: 10 } }, { buttons: { left: { does: 'none' } }, click: 2 }],
  'POST screens/id/sounds': [{}, { set: 1 }, { name: 'hold' }, { ticks: [[20, 2, 14]] }], 'POST dashboards': [{ example: 'home' }, { copy: 'home', name: 'Mine' }],
  'POST dashboards/id': [{ version: null, files: { 'index.html': 'x' } }, { version: 'a', asked: 'Size: large', files: { 'choices.json': '{}', 'own/a.jpg': { base64: 'AA' } } }],
  'POST dashboards/id/back': [{ version: 'a', to: 'b', keep: true }], 'POST dashboards/id/need': [{ need: 'lamp', from: 'house', thing: 'light.a' }],
  'POST dashboards/id/needs': [{ lamp: null }, { lamp: { thing: 'a', can: ['dim'] } }], 'POST dashboards/id/messages': [{ can: ['read'] }], 'POST dashboards/id/connections': [{ ha: 'house', norish: null }],
  'POST dashboards/id/update': [{ version: 'a' }, { version: 'a', to: 'c', isSure: true }], 'POST previews': [{ dashboard: 'home', version: 'a'.repeat(40), way: 'live', width: 1872, height: 1404, dpi: 227, shades: 2, touch: 1, live: 1 }],
  'POST previews/id': [{ phase: 'down', x: 1, y: 2 }], 'POST connections': [{ app: 'ha', fields: { url: 'http://a', port: 1 } }, { address: 'https://a.example/mcp', key: 'k' }, { app: 'calendar', fields: { calendars: { Ada: 'https://a' } }, title: 'Ours' }],
  'POST connections/id': [{ kind: 'norish', fields: {} }], 'POST things': [{ mayChange: true }], 'POST things/id': [{ can: [] }, { from: 'house', id: 'light.a', can: ['dim'] }],
  'POST shared': [{ address: 'https://github.com/ada/walls' }, { address: 'https://github.com/ada/walls', folder: 'a' }, { zip: 'AA==' }], 'POST shared/id': [{ mark: 'a', name: 'walls' }, { mark: 'a' }], 'POST devices': [{ name: ' Claude Code ' }],
}
/** Each with what a person reads. */
const BAD: readonly (readonly [Command, unknown, RegExp])[] = [
  ['POST newest', {}, /Give "asks"/], ['POST newest', { asks: 'yes' }, /"asks" must be true or false/], ['POST screens', { name: '  ' }, /Give the screen a "name"/], ['POST screens/id', { dashboards: 'home' }, /"dashboards" must be/],
  ['POST screens/id', { dashboards: [5] }, /"dashboards\[0\]" must be/], ['POST screens/id', { name: '' }, /"name" must be a text/], ['POST screens/id/sounds', { set: 99 }, /"set" must be a number from 1/], ['POST screens/id/sounds', { name: 'boom' }, /"name" must be one of: up, down/],
  ['POST screens/id/sounds', { ticks: [[500, 1, 1]] }, /"ticks" must be a list like/], ['POST dashboards', { copy: 5 }, /Give an "example"/], ['POST previews', { dashboard: 'home', version: 'a'.repeat(40), way: 'odd' }, /"way" must be one of: look, made-up, live/], ['POST previews', { dashboard: 'home' }, /which "version"/], ['POST dashboards/id/back', { version: 'a' }, /Give "to"/],
  ['POST dashboards/id/needs', { lamp: 'a' }, /"lamp" must be/], ['POST dashboards/id/messages', { can: 'read' }, /"can" must be/], ['POST previews/id', { phase: 'fly', x: 1, y: 1 }, /"phase" must be one of: down, move, up/],
  ['POST connections', { another: 1 }, /"another" must be true or false/], ['POST connections', { title: '' }, /"title" must be a name of at most 40/], ['POST shared', {}, /Give the "address" of a repository/], ['POST shared/id', { name: 'x' }, /Give "mark"/], ['POST devices', {}, /Give/],
]

test('what the app sends is taken as it is, also with a field that is not known here', () => {
  for (const command of Object.keys(REQUESTS) as Command[]) {
    assert.ok(GOOD[command]?.length, `${command} has no example`)
    for (const body of GOOD[command]!) asked(command, JSON.stringify(command === 'POST dashboards' || command.endsWith('needs') || command.endsWith('/connections') ? body : { ...body, later: { a: 1 } }))
  }
  assert.deepEqual([asked('POST devices', '{ "name": " Claude Code " }'), asked('POST things/id', '{ "can": ["dim"], "later": 1 }'), asked('POST screens/id', '{ "click": 2 }')], [{ name: 'Claude Code' }, { can: ['dim'] }, { click: 2 }])
})

test('what is wrong in a request is said in a sentence, before anything happens', () => {
  for (const [command, body, says] of BAD) assert.throws(() => asked(command, JSON.stringify(body)), says, `${command} ${JSON.stringify(body)}`)
  for (const text of ['', '{', 'null', '5', '"x"']) for (const command of Object.keys(REQUESTS) as Command[]) assert.throws(() => asked(command, text), (error: Error) => !/Invalid|undefined|\[object/.test(error.message), `${command} ${text}`)
})
