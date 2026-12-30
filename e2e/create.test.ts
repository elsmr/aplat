import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import '../server/test/temp.ts'
import { fromServer, startAplat } from './aplat.ts'
import type { Aplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { openNews } from './news.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const { version: VERSION } = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8'))
const USES = ['valibot', '@valibot/to-json-schema']
const folder = mkdtempSync(`${tmpdir()}/aplat-create-`)
after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))

const npm = `${folder}/npm`
/** What an npm of our own has: the same as the real one after a release, so nothing here needs the internet. */
let known: ReadonlyMap<string, { file: string, about: { version: string } }>
const registry = createServer((request, response) => {
  const name = decodeURIComponent(request.url!.slice(1))
  if (name.endsWith('.tgz')) return void response.end(readFileSync(`${npm}/${name}`))
  const one = known.get(name)
  if (!one) return void response.writeHead(404).end('{}')
  const { file, about } = one
  const dist = { tarball: `http://${request.headers.host}/${file}`, integrity: `sha512-${createHash('sha512').update(readFileSync(`${npm}/${file}`)).digest('base64')}` }
  response.setHeader('content-type', 'application/json').end(JSON.stringify({ name, 'dist-tags': { latest: about.version }, versions: { [about.version]: { ...about, dist } }, time: { [about.version]: '2026-01-01T00:00:00.000Z' } }))
})
before(async () => {
  execFileSync(process.execPath, [`${ROOT}cli/pack.ts`, npm])
  for (const name of USES) execFileSync('npm', ['pack', '--silent', '--ignore-scripts', `${ROOT}packages/aplat-core/node_modules/${name}`], { cwd: npm, env: { ...process.env, npm_config_cache: `${folder}/cache` } })
  known = new Map(readdirSync(npm).filter((one) => one.endsWith('.tgz')).map((file) => {
    const about = JSON.parse(execFileSync('tar', ['-xzOf', file, 'package/package.json'], { cwd: npm, encoding: 'utf8' }))
    return [about.name, { file, about }]
  }))
  writeFileSync(`${folder}/chromium`, `#!/bin/sh\nexec "${fromServer('electron')}" "${ROOT}cli/test/chromium.ts" "$@"\n`, { mode: 0o755 })
  mkdirSync(`${folder}/bin`)
  for (const program of ['open', 'xdg-open']) writeFileSync(`${folder}/bin/${program}`, '#!/bin/sh\n', { mode: 0o755 })
  await new Promise<void>((done) => { registry.listen(0, '127.0.0.1', done) })
})
after(() => { registry.close(); registry.closeAllConnections() })

const running = new Set<ReturnType<typeof spawn>>()
/** Runs what follows with a real terminal around it, that Node cannot make. */
const IN_TERMINAL = 'import pty, sys; pty.spawn(sys.argv[1:])'
/** A terminal in an empty folder, on a computer that has never heard of Aplat. */
const openTerminal = (name: string) => {
  const home = `${folder}/with-${name}`
  mkdirSync(home)
  writeFileSync(`${home}/.npmrc`, `registry=http://127.0.0.1:${(registry.address() as AddressInfo).port}/\n`)
  const { npm_config_user_agent: _, ...own } = process.env
  const env = {
    // Without this the command opens the browser of whoever runs the test.
    ...own, PATH: `${folder}/bin:${own.PATH}`, HOME: home, XDG_CONFIG_HOME: `${home}/.config`, XDG_CACHE_HOME: `${home}/.cache`, XDG_DATA_HOME: `${home}/.data`, XDG_STATE_HOME: `${home}/.state`, APLAT_BROWSER: `${folder}/chromium`,
    // The pnpm of this computer can be kept there.
    COREPACK_HOME: process.env.COREPACK_HOME ?? `${process.env.XDG_CACHE_HOME ?? `${homedir()}/.cache`}/node/corepack`,
    npm_config_cache: `${home}/.npm`, npm_config_update_notifier: 'false',
  }
  const start = (at: string, line: string, { isPerson = false } = {}) => {
    const news = openNews()
    let said = ''
    const [program, ...args] = [...(isPerson ? ['python3', '-c', IN_TERMINAL] : []), 'sh', '-c', line]
    const child = spawn(program, args, { cwd: join(home, at), env, stdio: 'pipe', detached: true })
    running.add(child)
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (more) => { said += more; news.tell() })
    const ended = new Promise<{ code: number | null, said: string }>((done) => { child.on('close', (code) => done({ code, said })) })
    return { ended, type: (text: string) => child.stdin.write(`${text}\n`), says: (words: RegExp) => news.until(`it says ${words}`, () => said.match(words), undefined, () => `\n${said}`), stop: () => { process.kill(-child.pid!); return ended } }
  }
  return { home, start, run: async (at: string, line: string) => { const { code, said } = await start(at, line).ended; assert.equal(code, 0, `${line}: ${said}`); return said } }
}
after(() => { for (const child of running) if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid!) })
const aboutIn = (path: string) => JSON.parse(readFileSync(`${path}/package.json`, 'utf8'))

for (const [manager, { create, get, run }] of Object.entries({
  npm: { create: 'npm create --yes @elsmr/aplat@latest', get: 'npx --yes @elsmr/aplat', run: 'npm run' }, pnpm: { create: 'pnpm create @elsmr/aplat', get: 'pnpm dlx @elsmr/aplat', run: 'pnpm' },
})) test(`with ${manager}, from nothing to a dashboard in Aplat`, async () => {
  const terminal = openTerminal(manager)
  const made = await terminal.run('', `${create} my-dashboard`)
  assert.ok(made.includes(`  cd my-dashboard\n  ${manager} install\n  ${run} dev\n`), made)
  const { private: isPrivate, scripts, devDependencies } = aboutIn(`${terminal.home}/my-dashboard`)
  assert.deepEqual([isPrivate, scripts, devDependencies], [true, { dev: 'aplat dev', picture: 'aplat dashboard picture', push: 'aplat dashboard publish' }, { '@elsmr/aplat': `^${VERSION}` }])
  assert.equal(readFileSync(`${terminal.home}/my-dashboard/.gitignore`, 'utf8'), 'node_modules\n')
  await terminal.run('my-dashboard', `${manager} install`)

  const dev = terminal.start('my-dashboard', `${run} dev`)
  const [, port] = await dev.says(/localhost:(\d+)/)
  {
    await using browser = await openBrowser({ folder: terminal.home, port: Number(port) } as Aplat, 'browser', { host: `localhost:${port}` })
    await browser.open('')
    await browser.untilIn('/aplat/?', `frames[0].document.querySelector('main').innerText.length > 20`)
  }
  await dev.stop()
  assert.match(await terminal.run('my-dashboard', `${run} picture`), /Nothing wrong/)

  await terminal.run('', `${get} dashboard get month`)
  const month = aboutIn(`${terminal.home}/month`)
  assert.deepEqual([month.scripts, month.devDependencies, month.author], [scripts, devDependencies, 'Elias Meire'])

  await using aplat = await startAplat()
  assert.match((await terminal.start('my-dashboard', `${run} push`).ended).said, /Type first: npx @elsmr\/aplat login/, 'nobody is there to ask')
  const push = terminal.start('my-dashboard', `${run} push`, { isPerson: true })
  await push.says(/The address of your Aplat/)
  push.type(`127.0.0.1:${aplat.port}`)
  await push.says(/Say yes to [A-Z]{4} in Aplat/)
  await aplat.ask(`wishes/${(await aplat.ask('wishes'))[0].id}`, {})
  await push.says(/my-dashboard is in your Aplat/)
  await push.stop()
  assert.deepEqual((await aplat.ask('dashboards')).map(({ id }: { id: string }) => id), ['my-dashboard'])
  assert.deepEqual(readdirSync(`${aplat.folder}/dashboards/my-dashboard`).toSorted(), ['AGENTS.md', 'index.html', 'package.json'], 'nothing of the tools')
  assert.match(await terminal.run('my-dashboard', `${manager === 'npm' ? 'npx' : 'pnpm'} aplat dashboard list`), /my-dashboard/)
})
