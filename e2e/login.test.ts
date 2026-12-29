import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { openNews } from './news.ts'
import { addScreen } from './screen.ts'

const APLAT = fileURLToPath(new URL('../cli/aplat.ts', import.meta.url))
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
  const start = (...words: string[]) => {
    const news = openNews()
    let said: readonly string[] = []
    const child = spawn(process.execPath, [APLAT, ...words], { cwd: folder, env, stdio: ['ignore', 'pipe', 'pipe'] })
    for (const stream of [child.stdout, child.stderr]) createInterface(stream).on('line', (line) => { said = [...said, line]; news.tell() })
    const ended = new Promise<{ code: number | null, said: string }>((done) => { child.on('close', (code) => done({ code, said: said.join('\n') })) })
    return { ended, says: (words: RegExp) => news.until(`it says ${words}`, () => said.map((line) => line.match(words)).find(Boolean), undefined, () => `\n${said.join('\n')}`), stop: () => { child.kill(); return ended } }
  }
  return { start, run: async (...words: string[]) => { const { code, said } = await start(...words).ended; assert.equal(code, 0, said); return said }, fails: async (...words: string[]) => { const { code, said } = await start(...words).ended; assert.equal(code, 1, said); return said } }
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
  using _ = await addScreen(aplat, 'Kitchen')
  const command = openCommand(aplat.folder)
  mkdirSync(`${aplat.folder}/lamps`)
  writeFileSync(`${aplat.folder}/lamps/package.json`, JSON.stringify(PACKAGE))
  writeFileSync(`${aplat.folder}/lamps/index.html`, PAGE)

  assert.match(await command.fails('screen', 'list'), /Type first: aplat login/)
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
  const port = Number((await dev.says(/localhost:(\d+)/))[1])
  const elsewhere: readonly Record<string, string>[] = [{ origin: 'http://evil.example' }, { 'sec-fetch-site': 'same-site' }, { 'sec-fetch-site': 'cross-site' }, { host: 'evil.example' }]
  for (const headers of elsewhere) assert.equal(await statusFor(port, '/aplat/live', headers), 403)
  await using browser = await openBrowser({ folder: aplat.folder, port } as Parameters<typeof openBrowser>[0], 'browser', { host: `localhost:${port}` })
  await browser.open('aplat/?state=live')
  const until = (code: string) => browser.run(`new Promise((done, fail) => {
    const end = performance.now() + 15_000
    const again = () => { const is = (() => { try { return ${code} } catch { return false } })(); if (is) done(is); else if (performance.now() > end) fail(new Error(frames[0].document.body.innerText + document.body.innerText)); else setTimeout(again, 20) }
    again()
  })`)
  const page = 'frames[0].document.body.innerText'
  await until(`${page}.includes('Lamp true')`)
  await browser.run(`frames[0].document.querySelector('button').click()`)
  await until(`${page}.includes('Done')`)
  home.set('light.lamp', 'off')
  await until(`${page}.includes('Lamp false')`)
  assert.ok(home.heard.some(({ service, target }) => service === 'turn_off' && JSON.stringify(target).includes('light.lamp')))
  await browser.run('frames[0].unlock(); 0')
  await until(`${page}.includes('never gets locks or alarms')`)
  assert.ok(!home.heard.some(({ service }) => service === 'unlock'))

  assert.match(await command.run('dashboard', 'publish', 'lamps'), /lamps is in your Aplat[^]*waits for your yes: .*\/shared\/lamps/)
  assert.match(await command.run('dashboard', 'list'), /^lamps +Lamps$/m)
  assert.match(await command.run('screen', 'show', 'kitchen', 'lamps'), /kitchen shows it now/)
  assert.match(await command.run('screen', 'list'), /^kitchen +Kitchen  shows lamps$/m)
  assert.match(await command.run('dashboard', 'copy', 'lamps', 'Lamps upstairs'), /as lamps-upstairs/)
  await command.run('screen', 'show', 'kitchen', 'lamps-upstairs')
  assert.match(await command.run('screen', 'schedule', 'kitchen', '--at', 'lamps=07:00,lamps-upstairs=20:30'), /07:00 {2}lamps\n20:30 {2}lamps-upstairs/)
  assert.match(await command.run('screen', 'remove', 'kitchen', 'lamps-upstairs'), /^kitchen: lamps$/m)
  assert.match(await command.run('dashboard', 'delete', 'lamps-upstairs'), /is gone/)
  assert.match(await command.run('screen', 'picture', 'kitchen'), /kitchen\.png$/)
  assert.deepEqual([...readFileSync(`${aplat.folder}/kitchen.png`).subarray(1, 4)], [...Buffer.from('PNG')])
  const [{ version }] = await aplat.ask('dashboards/lamps/versions')
  await aplat.ask('dashboards/lamps', { version, files: { 'index.html': `${PAGE}<p>Changed in Aplat</p>` } })
  assert.match(await command.fails('dashboard', 'publish', 'lamps'), /was changed in Aplat since/)
  assert.ok((await aplat.ask('dashboards/lamps/versions')).length === 2)
  const asked = await aplat.ask('shared/lamps')
  await aplat.ask('shared/lamps', { mark: asked.mark })
  assert.doesNotMatch(await command.run('dashboard', 'publish', 'lamps', '--over'), /waits for your yes/, 'the yes stays')
  assert.match(await command.run('dashboard', 'create', 'more-lamps', '--from', 'lamps'), /more-lamps is ready/)
  assert.deepEqual(JSON.parse(readFileSync(`${aplat.folder}/more-lamps/package.json`, 'utf8')).aplat.title, 'More lamps')

  const device = (await aplat.ask('devices')).find(({ kind }: { kind: string }) => kind === 'computer')
  await aplat.ask(`devices/${device.id}`, undefined, 'DELETE')
  await dev.says(/This computer was removed in Aplat/)
  assert.match(await command.fails('dashboard', 'list'), /may not use .* any more/)
  await dev.stop()
})
