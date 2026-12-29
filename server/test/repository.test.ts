import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import './temp.ts'
import { fromRepository, newerOf, readAddress, releasesOf } from '../src/share/repository.ts'
import { LINK, SUBMODULE, pretendGit } from './pretend-git.ts'

const CLOCK = { 'package.json': '{ "aplat": { "title": "Clock" } }', 'index.html': '<p>12:00' }
const under = (folder: string, files: object) => Object.fromEntries(Object.entries(files).map(([path, text]) => [`${folder}/${path}`, text]))
/** With an environment that would do harm if git heard of it. */
const start = async (t: TestContext) => {
  const host = await pretendGit()
  const trap = mkdtempSync(`${tmpdir()}/trap-`)
  const temp = mkdtempSync(`${tmpdir()}/temp-`)
  const touched = `${trap}/touched`
  writeFileSync(`${trap}/ask`, `#!/bin/sh\ntouch ${touched}\necho secret`)
  chmodSync(`${trap}/ask`, 0o755)
  writeFileSync(`${trap}/.gitconfig`, `[credential]\n\thelper = "!touch ${touched}; echo username=ada; echo password=secret"\n[core]\n\taskPass = ${trap}/ask\n\thooksPath = ${trap}\n[url "https://elsewhere.invalid/"]\n\tinsteadOf = https://127.0.0.1\n`)
  writeFileSync(`${trap}/.netrc`, 'machine 127.0.0.1 login ada password secret')
  const before = { ...process.env }
  Object.assign(process.env, { GIT_SSL_CAINFO: host.ca, HOME: trap, GIT_CONFIG_GLOBAL: `${trap}/.gitconfig`, GIT_ASKPASS: `${trap}/ask`, SSH_ASKPASS: `${trap}/ask`, GIT_DIR: trap, TMPDIR: temp })
  t.after(() => { process.env = before; host.stop() })
  return { ...host, left: () => readdirSync(temp), isTouched: () => existsSync(touched) }
}
const filesOf = (one: Awaited<ReturnType<typeof fromRepository>>) => ('files' in one ? Object.fromEntries([...one.files].map(([path, bytes]) => [path, bytes.toString()])) : assert.fail('it asks which one'))

test('an address is that of a repository, or of a folder in it as a browser shows it', () => {
  const read = (address: string) => { const { url, inside } = readAddress(address); return [url, inside] }
  assert.deepEqual([
    ' https://github.com/ada/walls ', 'https://github.com/ada/walls.git', 'https://github.com/ada/walls/', 'https://github.com/ada/walls/tree/main/kitchen%20wall?tab=readme#top', 'https://gitlab.com/team/sub/walls/-/tree/main/a/b?ref_type=heads',
    'https://codeberg.org/ada/walls/src/branch/main/a', 'https://github.com/ada/tree', 'https://github.com/ada/walls/blob/main/a/package.json', 'https://192.168.0.5:3000/ada/walls',
  ].map(read), [
    ['https://github.com/ada/walls', null], ['https://github.com/ada/walls.git', null], ['https://github.com/ada/walls', null], ['https://github.com/ada/walls', 'main/kitchen wall'], ['https://gitlab.com/team/sub/walls', 'main/a/b'],
    ['https://codeberg.org/ada/walls', 'main/a'], ['https://github.com/ada/tree', null], ['https://github.com/ada/walls', 'main/a'], ['https://192.168.0.5:3000/ada/walls', null],
  ])
  for (const wrong of ['', 'walls', 'http://github.com/ada/walls', 'git@github.com:ada/walls.git', 'ssh://git@github.com/ada/walls', 'file:///etc', 'ext::sh -c touch% /tmp/x', 'https://ada:secret@github.com/ada/walls', 'https://github.com', '--upload-pack=x', 'https://github.com/a/b\nx']) {
    assert.throws(() => readAddress(wrong), (error: Error) => /https:\/\//.test(error.message) && !error.message.includes('secret'), wrong)
  }
})

test('one dashboard comes with its files and the commit, and what no page can have is named and left', async (t) => {
  const { url, commit, left, isTouched } = await start(t)
  const id = commit('clock', { ...CLOCK, 'art/a.png': Buffer.from([0, 255, 10]), LICENSE: 'MIT', 'README.md': 'Hello', '.gitignore': 'x', '.github/a.yml': 'x', 'test/a.test.ts': 'x', 'choices.json': '{ "who": "Noor" }' })
  const one = await fromRepository(`${url}/clock`)
  assert.deepEqual(filesOf(one), { ...CLOCK, 'README.md': 'Hello', 'art/a.png': Buffer.from([0, 255, 10]).toString() })
  assert.partialDeepStrictEqual(one, { origin: { address: `${url}/clock`, folder: '', commit: id }, left: ['.github/a.yml', '.gitignore', 'LICENSE', 'choices.json', 'test/a.test.ts'] })
  assert.deepEqual([left(), isTouched()], [[], false], 'nothing stays behind, and nobody asked for a password')
})

test('of several one is chosen, by its name or its address, also on a branch with a slash in its name', async (t) => {
  const { url, commit } = await start(t)
  commit('ada/walls', { 'README.md': 'x', ...under('clock', CLOCK), ...under('kitchen wall/week', CLOCK), 'notes/package.json': '{}', 'app/package.json': '{ "name": "app" }', 'app/index.html': 'x' })
  const old = commit('ada/walls', under('old', CLOCK), { branch: 'try/one' })
  assert.deepEqual(await fromRepository(`${url}/ada/walls`), { address: `${url}/ada/walls`, folders: ['clock', 'kitchen wall/week'].map((folder) => ({ folder, name: 'Clock', about: '' })) })
  const good: readonly (readonly [address: string, folder: string | undefined, origin: object])[] = [
    [`${url}/ada/walls`, 'kitchen wall/week', { folder: 'kitchen wall/week' }], [`${url}/ada/walls/tree/main/clock`, undefined, { folder: 'clock' }],
    [`${url}/ada/walls/tree/try/one/old`, undefined, { folder: 'old', commit: old }], [`${url}/ada/walls/tree/${old}/old`, undefined, { folder: 'old', commit: old }],
  ]
  await Promise.all(good.map(async ([address, folder, origin]) => assert.partialDeepStrictEqual(await fromRepository(address, folder), { origin })))
  const bad = [[`${url}/ada/walls`, 'nope'], [`${url}/ada/walls`, '../clock'], [`${url}/ada/walls/tree/main/nope`], [`${url}/ada/walls/tree/nope/clock`]] as const
  await Promise.all(bad.map(([address, folder]) => assert.rejects(fromRepository(address, folder), /no dashboard|no branch/)))
})

test('versions are the tags, and one is newer only for the dashboards that are different in it', async (t) => {
  const { url, commit, left } = await start(t)
  const address = `${url}/ada/walls`
  const originOf = (one: Awaited<ReturnType<typeof fromRepository>>) => ('origin' in one ? one.origin! : assert.fail('it asks which one'))
  const page = (text: string) => ({ ...CLOCK, 'index.html': text })
  const files = { ...under('clock', page('one')), ...under('week', CLOCK) }
  const first = commit('ada/walls', files)
  const early = originOf(await fromRepository(address, 'clock'))
  assert.partialDeepStrictEqual(early, { commit: first, version: null })
  assert.deepEqual([await newerOf(early), await releasesOf(early)], [null, [{ version: null, commit: first }]])

  const old = commit('ada/walls', { ...files, 'README.md': '1' }, { tag: 'v1.9.0' })
  const next = commit('ada/walls', { ...files, ...under('clock', page('two')) }, { tag: 'v1.10.0' })
  commit('ada/walls', { ...files, ...under('clock', page('not ready')), ...under('late', CLOCK) }, { tag: 'v2.0.0-beta' })
  const wanted = { version: 'v1.10.0', commit: next }
  assert.deepEqual(await releasesOf(early), [wanted, { version: 'v1.9.0', commit: old }])
  const now = await fromRepository(address, 'clock')
  assert.deepEqual([originOf(now).version, filesOf(now)['index.html'], originOf(await fromRepository(`${address}/tree/main/clock`)).version], ['v1.10.0', 'two', 'v1.10.0'], 'whoever copies the address of the folder means the dashboard')
  assert.deepEqual([await newerOf(early), await newerOf({ address, folder: 'clock', commit: first }), await newerOf(originOf(now))], [wanted, wanted, null])
  const week = originOf(await fromRepository(address, 'week', { version: 'v1.9.0', commit: old }))
  assert.deepEqual([week.version, await newerOf(week), await newerOf({ ...week, folder: 'gone' })], ['v1.9.0', null, null], 'nothing in its own folder changed')
  assert.equal(originOf(await fromRepository(address, 'late')).version, null, 'one that came after the last version is there too')
  const pinned = originOf(await fromRepository(`${address}/tree/v1.9.0/clock`))
  assert.deepEqual([pinned.version, pinned.branch, await newerOf(pinned)], ['v1.9.0', 'v1.9.0', null])

  commit('ada/walls', files, { branch: 'try' })
  const tried = originOf(await fromRepository(`${address}/tree/try/clock`))
  const latest = commit('ada/walls', { ...files, ...under('clock', page('tried')) }, { branch: 'try' })
  assert.deepEqual([tried.branch, await newerOf(tried)], ['try', { version: null, commit: latest }])
  await assert.rejects(newerOf({ ...early, address: `${url}/nobody` }), /no public repository/)
  assert.deepEqual(left(), [])
})

test('a first tag on an older commit is not newer than what was taken after it', async (t) => {
  const { url, commit, root } = await start(t)
  const old = commit('late', { ...CLOCK, 'index.html': 'older' })
  commit('late', { ...CLOCK, 'index.html': 'newest' })
  const here = await fromRepository(`${url}/late`)
  assert.ok('origin' in here && here.origin)
  const tag = (name: string, id: string) => execFileSync('git', [`--git-dir=${root}/late.git`, 'update-ref', `refs/tags/${name}`, id], { env: { PATH: process.env.PATH } })
  tag('v1.0.0', old)
  assert.equal(await newerOf(here.origin), null)
  tag('2026', here.origin.commit)
  assert.deepEqual((await releasesOf(here.origin)).map(({ version }) => version), ['v1.0.0'], 'a year is no version')
  const next = commit('late', { ...CLOCK, 'index.html': 'newer still' })
  tag('v1.1.0', next)
  assert.deepEqual(await newerOf(here.origin), { version: 'v1.1.0', commit: next })
  assert.deepEqual(await newerOf({ ...here.origin, commit: 'd'.repeat(40) }), { version: 'v1.1.0', commit: next }, 'also when what is here is not in its history any more')

  commit('moved', under('x', CLOCK), { tag: 'v1.0.0' })
  const moved = await fromRepository(`${url}/moved`)
  commit('moved', { x: { mode: LINK, to: '/etc' }, ...under('y', CLOCK) }, { tag: 'v2.0.0' })
  assert.ok('origin' in moved && moved.origin)
  assert.equal(await newerOf(moved.origin), null, 'a folder that became a link has nothing newer')
})

test('the examples of Aplat are folders like those of others', async (t) => {
  const { url, commit } = await start(t)
  const root = new URL('../../', import.meta.url).pathname
  const read = (folder: string) => Object.fromEntries(readdirSync(root + folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => [`${one.parentPath}/${one.name}`.slice(root.length), readFileSync(`${one.parentPath}/${one.name}`)]))
  commit('ada/aplat', { ...read('kit/examples'), ...read('dashboards/home') })
  const all = await fromRepository(`${url}/ada/aplat`)
  assert.ok('folders' in all && all.folders.length > 12 && all.folders.some(({ folder, name }) => folder === 'dashboards/home' && name === 'Home'))
  await Promise.all(all.folders.map(async ({ folder }) => assert.ok('dashboard' in await fromRepository(`${url}/ada/aplat`, folder), folder)))
})

test('a server that always gives everything is no problem', async (t) => {
  const { url, commit } = await start(t)
  commit('plain', { ...under('clock', CLOCK), ...under('week', CLOCK) }, { canPick: false })
  assert.deepEqual(filesOf(await fromRepository(`${url}/plain`, 'clock')), CLOCK)
})

test('a bad repository is refused, and nothing of it runs or stays', async (t) => {
  const { url, commit, left, isTouched } = await start(t)
  const bad: readonly (readonly [string, Parameters<typeof commit>[1], RegExp])[] = [
    ['link-out', { ...CLOCK, 'secret.txt': { mode: LINK, to: '/etc/passwd' } }, /link/], ['link-folder', { ...CLOCK, art: { mode: LINK, to: '../..' } }, /link/], ['module', { ...CLOCK, more: { mode: SUBMODULE, to: '1'.repeat(40) } }, /link/],
    ['index-link', { 'package.json': CLOCK['package.json'], 'index.html': { mode: LINK, to: '/etc/passwd' } }, /link|no dashboard/],
    ['climbs', { ...CLOCK, '../x.js': 'x' }, /name/], ['many', { ...CLOCK, ...Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`${i}.js`, String(i)])) }, /too many/],
    ['large', { ...CLOCK, 'a.png': Buffer.alloc(11_000_000, 'abcdefg') }, /too large/], ['bomb', { ...CLOCK, 'a.txt': Buffer.alloc(30_000_000) }, /too large/], ['empty', { 'README.md': 'x' }, /no dashboard/],
  ]
  for (const [name, files] of bad) commit(name, files)
  await Promise.all(bad.map(([name, , why]) => assert.rejects(fromRepository(`${url}/${name}`), why, name)))
  commit('filters', { ...CLOCK, '.gitattributes': '* filter=lfs diff=x', '.gitmodules': '[submodule "x"]\n\turl = ext::sh', 'hooks/post-checkout.js': 'x' })
  assert.deepEqual(Object.keys(filesOf(await fromRepository(`${url}/filters`))), ['hooks/post-checkout.js', 'index.html', 'package.json'])
  assert.deepEqual([left(), isTouched()], [[], false])
})

test('git only speaks https, gives nobody a password, ends in time, and its answers are not what people read', async (t) => {
  const { url, commit, odd, heard, left, isTouched } = await start(t)
  commit('clock', CLOCK)
  let reached = false
  const { createServer } = await import('node:http')
  const plain = createServer((_, response) => { reached = true; response.end() }).listen(0, '127.0.0.1')
  await new Promise((resolve) => { plain.once('listening', resolve) })
  t.after(() => plain.close())
  const to = (code: number, headers: Record<string, string>, body = 'EVIL words') => (_: unknown, response: { writeHead: Function, end: Function }) => { response.writeHead(code, headers); response.end(body) }
  odd.set('down', to(302, { location: `http://127.0.0.1:${(plain.address() as { port: number }).port}/clock/info/refs?service=git-upload-pack` }))
  odd.set('private', to(401, { 'www-authenticate': 'Basic realm="EVIL realm"' }))
  odd.set('gone', to(404, {}))
  odd.set('page', to(200, { 'content-type': 'text/html' }))
  odd.set('says', to(200, { 'content-type': 'application/x-git-upload-pack-advertisement' }, '0017ERR EVIL words\n0000'))
  odd.set('silent', () => {})
  odd.set('endless', (_, response) => {
    response.writeHead(200, { 'content-type': 'application/x-git-upload-pack-advertisement' })
    const more = () => { if (!response.destroyed) response.write(Buffer.alloc(100_000, '0'), () => setImmediate(more)) }
    more()
  })
  const limits = { ms: 1500, bytes: 5_000_000 }
  await Promise.all(([['down', /repository/], ['private', /public/], ['gone', /public/], ['page', /repository/], ['says', /repository/], ['silent', /answer/], ['endless', /repository|answer/]] as const).map(async ([name, why]) => {
    const start = performance.now()
    await assert.rejects(fromRepository(`${url}/${name}/x`, undefined, undefined, limits), (error: Error) => why.test(error.message) && !/EVIL|fatal|127\.0\.0\.1/.test(error.message), name)
    assert.ok(performance.now() - start < 5000, name)
  }))
  assert.deepEqual([reached, heard.some(({ authorization }) => authorization), isTouched(), left()], [false, false, false, []])
  commit('noise', { ...CLOCK, 'a.png': (await import('node:crypto')).randomBytes(9_000_000) })
  await assert.rejects(fromRepository(`${url}/noise`, undefined, undefined, { ms: 20_000, bytes: 2_000_000 }), /too large/)
  assert.deepEqual(left(), [])
})
