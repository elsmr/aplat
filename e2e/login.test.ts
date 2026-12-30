import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { openNews } from './news.ts'
import { box, files, hasBox } from './pages.ts'
import { addScreen } from './screen.ts'

const [APLAT, CREATE] = ['aplat', 'create'].map((name) => fileURLToPath(new URL(`../cli/${name}.ts`, import.meta.url)))
const PACKAGE = { name: 'aplat-lamps', aplat: { title: 'Lamps', things: { lights: { kind: 'light', can: ['switch'], many: true } }, connections: { ha: { actions: ['states', 'call_service'] } } } }
const PAGE = `<!doctype html><title>Lamps</title><body style="background: #fff"><button style="width: 800px; height: 800px"></button><p></p>
<script>
let lamp
home.listen(({ things }) => { lamp = Object.entries(things).find(([, one]) => one.label === 'Lamp'); document.querySelector('button').textContent = lamp ? 'Lamp ' + lamp[1].isOn : 'No lamp' })
const tell = ({ message }) => { document.querySelector('p').textContent = message }
document.querySelector('button').onclick = () => home.act(lamp[0], 'switch', !lamp[1].isOn).then(() => tell({ message: 'Done' }), tell)
globalThis.unlock = () => aplat.call('ha', 'call_service', { domain: 'lock', service: 'unlock', target: { entity_id: 'lock.front' } }).catch(tell)
</script>`

/** The command, with a folder of its own for what it keeps of the user. */
const openCommand = (folder: string) => {
  const env = { ...process.env, XDG_CONFIG_HOME: `${folder}/config` }
  const begin = (program: string, words: readonly string[]) => {
    const news = openNews()
    let said: readonly string[] = []
    const child = spawn(process.execPath, [program, ...words], { cwd: folder, env, stdio: ['ignore', 'pipe', 'pipe'] })
    // A test that fails gets to no `stop`, and `aplat dev` never ends by itself.
    const end = () => child.kill()
    process.once('exit', end)
    child.once('close', () => process.off('exit', end))
    for (const stream of [child.stdout, child.stderr]) createInterface(stream).on('line', (line) => { said = [...said, line]; news.tell() })
    const ended = new Promise<{ code: number | null, said: string }>((done) => { child.on('close', (code) => done({ code, said: said.join('\n') })) })
    return { ended, says: (words: RegExp) => news.until(`it says ${words}`, () => said.map((line) => line.match(words)).find(Boolean), undefined, () => `\n${said.join('\n')}`), stop: () => { child.kill(); return ended } }
  }
  const start = (...words: string[]) => begin(APLAT, words)
  return { start, create: (...words: string[]) => begin(CREATE, words).ended, run: async (...words: string[]) => { const { code, said } = await start(...words).ended; assert.equal(code, 0, said); return said }, fails: async (...words: string[]) => { const { code, said } = await start(...words).ended; assert.equal(code, 1, said); return said } }
}
const statusFor = (port: number, path: string, headers: Record<string, string>) => new Promise<number>((done, fail) => {
  request({ host: '127.0.0.1', port, path, headers: { host: `localhost:${port}`, ...headers } }, (answer) => { answer.destroy(); done(answer.statusCode!) }).on('error', fail).end()
})

test('a computer gets a yes, sees the real home, puts a dashboard there, and is out at once', async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  await using aplat = await startAplat()
  await aplat.ask('connections/house', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
  await aplat.ask('things', { mayChange: true })
  using screen = await addScreen(aplat, 'Kitchen')
  const command = openCommand(aplat.folder)
  mkdirSync(`${aplat.folder}/lamps`)
  writeFileSync(`${aplat.folder}/lamps/package.json`, JSON.stringify(PACKAGE))
  writeFileSync(`${aplat.folder}/lamps/index.html`, PAGE)

  assert.match(await command.fails('screen', 'list'), /Type first: npx @elsmr\/aplat login/)
  const login = command.start('login', `127.0.0.1:${aplat.port}`)
  const [, sign] = await login.says(/Say yes to ([A-Z]{4}) in Aplat/)
  const [wish] = await aplat.ask('wishes')
  assert.deepEqual([wish.sign, wish.name.startsWith('aplat on ')], [sign, true])
  await using person = await openBrowser(aplat, 'person')
  await person.comesIn()
  await person.open('settings/access')
  await person.sees(`The terminal shows ${sign}`)
  await person.press('Yes')
  assert.equal((await login.ended).code, 0)
  await person.sees('Computer with aplat, since')
  const kept = `${aplat.folder}/config/aplat/login.json`
  assert.equal(statSync(kept).mode & 0o777, 0o600, 'only the user reads the key')
  const { key } = JSON.parse(readFileSync(kept, 'utf8'))
  assert.equal((await fetch(aplat.at('api/screens'), { headers: { authorization: `Bearer ${key}`, 'x-forwarded-for': '192.0.2.1' } })).status, 401, 'the key opens nothing of the app')

  const dev = command.start('dev', 'lamps', '--port', '0')
  const [, at, secret] = await dev.says(/localhost:(\d+)\/#(\S+)/)
  const port = Number(at)
  const strangers: readonly Record<string, string>[] = [{}, { 'x-aplat-key': 'x'.repeat(secret.length) }]
  for (const headers of strangers) assert.equal(await statusFor(port, '/live', headers), 403, 'another program here has no way to the home')
  await using browser = await openBrowser({ folder: aplat.folder, port } as Parameters<typeof openBrowser>[0], 'browser', { host: `localhost:${port}` })
  await browser.open(`#${secret}`)
  const inEmulator = '/aplat/?'
  const until = (code: string) => browser.untilIn(inEmulator, code)
  const page = 'frames[0].document.body.innerText'
  await until(`${page}.includes('No lamp')`)
  // All that the page itself can try, while the bar says Demo.
  assert.equal(await browser.runIn(inEmulator, `(async () => {
    const heard = []
    forPage.fromHome = (told) => heard.push(told)
    addEventListener('message', ({ data }) => heard.push(data))
    frames[0].parent.forPage.toHome({ begin: true })
    const tried = await Promise.all(['live', 'trust'].map((path) => frames[0].fetch('http://localhost:${port}/' + path).then(() => 'reached', () => 'refused')))
    await new Promise((done) => setTimeout(done, 500))
    return [...tried, heard.length].join()
  })()`), 'refused,refused,0')
  const choose = (data: string) => browser.run(`(() => { const all = document.querySelector('#state'); all.value = '${data}'; all.dispatchEvent(new Event('change')) })()`)
  await choose('live')
  await browser.sees('Do you trust the code of this dashboard?')
  await browser.sees('ha: states, call_service')
  await browser.press('Stay in Demo')
  await until(`${page}.includes('No lamp')`)
  await choose('live')
  await browser.press('I trust its code')
  await until(`${page}.includes('Lamp true')`)
  await browser.runIn(inEmulator, `frames[0].document.querySelector('button').click()`)
  await until(`${page}.includes('Done')`)
  home.set('light.lamp', 'off')
  await until(`${page}.includes('Lamp false')`)
  assert.ok(home.heard.some(({ service, target }) => service === 'turn_off' && JSON.stringify(target).includes('light.lamp')))
  await browser.runIn(inEmulator, 'frames[0].unlock(); 0')
  await until(`${page}.includes('never gets locks or alarms')`)
  assert.ok(!home.heard.some(({ service }) => service === 'unlock'))

  assert.match(await command.run('dashboard', 'publish', 'lamps'), /lamps is in your Aplat: [^\n]*\nOn a screen/)
  assert.match(await command.run('dashboard', 'list'), /^lamps +Lamps$/m)
  const grantsOf = async () => (await aplat.ask('dashboards')).find(({ id }: { id: string }) => id === 'lamps').wantsMore
  assert.equal(await grantsOf(), false)
  assert.match(await command.run('screen', 'show', 'kitchen', 'lamps'), /kitchen shows it now/)
  assert.match(await command.run('screen', 'list'), /^kitchen +Kitchen  shows lamps$/m)
  assert.match(await command.run('dashboard', 'copy', 'lamps', 'Lamps upstairs'), /as lamps-upstairs/)
  await command.run('screen', 'show', 'kitchen', 'lamps-upstairs')
  assert.match(await command.run('screen', 'schedule', 'kitchen', '--at', 'lamps=07:00,lamps-upstairs=20:30', '--on', 'sat,sun'), /sat, sun\n {2}07:00 {2}lamps\n {2}20:30 {2}lamps-upstairs/)
  assert.match(await command.run('screen', 'schedule', 'kitchen', '--every', '2d'), /every 2 days/)
  assert.match(await command.run('screen', 'remove', 'kitchen', 'lamps-upstairs'), /^kitchen: lamps$/m)
  assert.match(await command.run('dashboard', 'delete', 'lamps-upstairs'), /is gone/)
  assert.match(await command.run('screen', 'picture', 'kitchen'), /kitchen\.png$/)
  assert.deepEqual([...readFileSync(`${aplat.folder}/kitchen.png`).subarray(1, 4)], [...Buffer.from('PNG')])
  const [{ version }] = await aplat.ask('dashboards/lamps/versions')
  await aplat.ask('dashboards/lamps', { version, files: { 'index.html': `${PAGE}<p>Changed in Aplat</p>` } })
  assert.match(await command.fails('dashboard', 'publish', 'lamps'), /was changed in Aplat since/)
  assert.ok((await aplat.ask('dashboards/lamps/versions')).length === 2)
  assert.doesNotMatch(await command.run('dashboard', 'publish', 'lamps', '--over'), /waits/)
  const refused = await new Promise<string>((done) => {
    // It says nothing of its size, and the answer comes before all of it is there.
    const large = request({ host: '127.0.0.1', port: aplat.port, path: '/computer/dashboards/lamps', method: 'POST', headers: { authorization: `Bearer ${key}`, 'transfer-encoding': 'chunked' } }, async (answer) => done(`${answer.statusCode} ${(await answer.setEncoding('utf8').toArray()).join('')}`))
    large.on('error', () => {})
    large.write('x'.repeat(16_000_000))
  })
  assert.equal(refused, '400 {"problem":"This is too large."}')
  assert.match((await command.create('more-lamps', '--from', 'lamps')).said, /more-lamps is ready/)
  assert.deepEqual(JSON.parse(readFileSync(`${aplat.folder}/more-lamps/package.json`, 'utf8')).aplat.title, 'More lamps')

  const door = (page: string) => {
    mkdirSync(`${aplat.folder}/door`, { recursive: true })
    for (const [name, text] of Object.entries({ ...files('Door', page), 'package.json': JSON.stringify({ name: 'aplat-door', aplat: { title: 'Door' } }) })) writeFileSync(`${aplat.folder}/door/${name}`, text)
    return command.run('dashboard', 'publish', 'door')
  }
  // The dots of two dashboards are on the glass too.
  const shows = (what: string, n: number) => aplat.until(`the screen shows ${what}`, () => hasBox(n)(screen.glass()))
  await door(box(1))
  await command.run('screen', 'show', 'kitchen', 'door')
  await shows('what was published', 1)
  await door(box(2))
  await shows('the next version by itself', 2)
  await door(`${box(3)}<script>nothing.here</script>`)
  await aplat.says(/The new version of "door" does not work, so the one before stays/)
  await shows('the one before', 2)
  await door(box(4))
  await shows('the repaired one', 4)
  writeFileSync(`${aplat.folder}/theirs.zip`, Buffer.from(await (await aplat.get('shared/door.zip')).arrayBuffer()))
  rmSync(`${aplat.folder}/door`, { recursive: true })
  await command.run('dashboard', 'get', 'theirs.zip')
  const publishTheirs = () => command.run('dashboard', 'publish', 'door', '--as', 'theirs')
  assert.match(await publishTheirs(), /is from others, so it waits for your yes: .*\/shared\/theirs/)
  await aplat.ask('shared/theirs', { mark: (await aplat.ask('shared/theirs')).mark })
  assert.doesNotMatch(await publishTheirs(), /waits/, 'it wants nothing more')

  const device = (await aplat.ask('devices')).find(({ kind }: { kind: string }) => kind === 'computer')
  await aplat.ask(`devices/${device.id}`, undefined, 'DELETE')
  await dev.says(/This computer was removed in Aplat/)
  assert.match(await command.fails('dashboard', 'list'), /may not use .* any more/)
  await dev.stop()
})
