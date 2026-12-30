/**
 * Checks what changed since the branch left main, with what is not committed, and what depends on it. It prints only what is wrong.
 *
 *     node check.ts                         what changed
 *     node check.ts server/src/door.ts ...  as if these files or folders changed: one test, one package, one flow
 *     node check.ts all                     everything, with the flows and the tests in Electron, as before a release
 */
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve } from 'node:path'

const ROOT = import.meta.dirname
const NODE = 26
if (Number(process.versions.node.split('.')[0]) < NODE) throw new Error(`This needs Node ${NODE}, and here is ${process.versions.node} (${process.execPath}).`)
const MOST_LINES = 12
/** What code of one folder may use of another. */
const RULES = 'packages/rules.test.ts'
const tsc = (folder: string) => ({ in: folder, run: ['node_modules/.bin/tsc', '--incremental', '--tsBuildInfoFile', `${ROOT}/.check/${folder}.tsbuildinfo`] })
const rust = (folder: string) => ({ in: folder, run: ['bash', '-c', 'cargo fmt --check && cargo clippy --all-targets --quiet --message-format short -- -D warnings && cargo test --quiet'] })
const live = (file: string, half = '') => ({ in: 'server', run: ['node_modules/.bin/electron', `test/${file}`, half].filter(Boolean) })
const CHECKS: Record<string, { in: string, run: string[] }> = {
  lint: { in: '.', run: ['node_modules/.bin/oxlint', '--type-aware', '--deny-warnings', '-f', 'unix'] },
  'server types': tsc('server'), 'app types': tsc('app'), 'design types': tsc('design'), 'installer types': tsc('installer'),
  'dashboard types': { in: 'server', run: ['node_modules/.bin/tsc', '-p', '../dashboards'] },
  'app tests': { in: 'app', run: ['pnpm', 'test'] }, 'app build': { in: 'app', run: ['pnpm', 'build'] }, 'installer tests': { in: 'installer', run: ['pnpm', 'test'] }, 'installer build': { in: 'installer', run: ['pnpm', 'build'] },
  protocol: rust('protocol'), it8951: rust('it8951'), drive: rust('drive'), media: rust('media'),
}
const WITH_CARGO = ['protocol', 'it8951', 'drive', 'media', 'installer tests']
/** One after the other: each opens many windows, and some look at the clock. */
const LIVE = { 'live, first half': live('live.ts', 'first'), 'live, second half': live('live.ts', 'second'), 'live, an agent': live('mcp-live.ts') }

/** These files, these checks. The first line that fits counts, and what no line knows runs everything. The tests of `node` are not here: they are found by what they import. */
export const TABLE: readonly (readonly [files: RegExp, checks: readonly string[]])[] = [
  [/^(docs|LICENSES|docker|home-assistant|\.github)\/|^[^/]*(\.md|repository\.yaml|LICENSE|\.gitignore|\.dockerignore|\.mcp\.json|Dockerfile|compose\.yml)$|(README|brand)\.md$/, []],
  [/^server\/src\/api\.ts$|^packages\//, ['lint', 'server types', 'app types', 'app tests', 'app build', 'installer types']],
  [/^(server|dashboards|kit)\//, ['lint', 'server types', 'dashboard types']],
  [/^(e2e|cli|skills|release)\//, ['lint', 'server types']],
  [/^app\//, ['lint', 'app types', 'app tests', 'app build']],
  [/^design\//, ['lint', 'design types', 'app types', 'app build', 'installer types', 'installer build']],
  [/^installer\//, ['lint', 'installer types', 'installer tests', 'installer build']],
  [/^protocol\//, ['protocol', 'installer tests']],
  [/^it8951\//, ['it8951', 'protocol']],
  [/^(drive|media)\//, ['drive', 'media']],
  [/^firmware\//, ['lint', 'server types', 'installer types', 'installer tests']],
]

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
export const everyFile = () => git('ls-files', '--cached', '--others', '--exclude-standard')
const changedFiles = () => {
  const main = ['main', 'origin/main'].find((one) => git('branch', '--all', '--format=%(refname:short)').includes(one)) ?? 'HEAD'
  return [...new Set([...git('diff', '--name-only', '--no-renames', git('merge-base', 'HEAD', main)[0]), ...git('ls-files', '--others', '--exclude-standard')])]
}
export const checksFor = (files: readonly string[]) => [...new Set(files.flatMap((file) => TABLE.find(([known]) => known.test(file))?.[1] ?? Object.keys(CHECKS)))]

/** Where each thing is that somebody can import from `packages/`, by its name, like `@elsmr/eink-devices/schema`. */
const TAKEN = new Map(everyFile().filter((file) => /^packages\/[^/]+\/package\.json$/.test(file) && existsSync(join(ROOT, file))).flatMap((file) => {
  const { name, exports } = JSON.parse(readFileSync(join(ROOT, file), 'utf8')) as { name: string, exports: Readonly<Record<string, string>> }
  return Object.entries(exports).map(([as, path]) => [join(name, as), join(file, '..', path)] as const)
}))
const seen = new Map<string, readonly string[]>()
/** What a file names with a path of its own: what it imports, and what it reads. Types are for the compiler. */
const namedIn = (file: string) => {
  if (!seen.has(file)) {
    const isCode = /\.(ts|js|cjs)$/.test(file) && existsSync(join(ROOT, file))
    seen.set(file, !isCode ? [] : [...readFileSync(join(ROOT, file), 'utf8').replace(/^(im|ex)port type .*$/gm, '').matchAll(/['"`]((?:\.\.?|@elsmr)\/[^'"`$\n]*)/g)].map(([, path]) => TAKEN.get(path) ?? relative(ROOT, resolve(ROOT, file, '..', path)) + (path.endsWith('/') ? '/' : '')))
  }
  return seen.get(file)!
}
const isUnder = (file: string, path: string) => file === path || file.startsWith(path.endsWith('/') ? path : `${path}/`)
/** The tests that name one of these files, directly or through others. */
export const testsFor = (files: readonly string[], tests: readonly string[]) => tests.filter((test) => {
  const reached = new Set([test])
  for (const file of reached) for (const one of namedIn(file)) reached.add(one)
  return files.some((file) => [...reached].some((path) => isUnder(file, path)))
})

const start = ({ in: folder, run: [program, ...args] }: { in: string, run: string[] }) => new Promise<string | null>((done) => {
  const env = { ...process.env, PATH: `${process.env.PATH}:${homedir()}/.cargo/bin`, NO_COLOR: '1', FORCE_COLOR: '0' }
  execFile(program.startsWith('node_modules') ? join(ROOT, folder, program) : program, args, { cwd: join(ROOT, folder), env, maxBuffer: 1e8 }, (error, out, more) => done(error ? `${out}\n${more}\n${out || more ? '' : error.message}` : null))
})
/** The lines that say what is wrong, without what goes well and what Chromium says of itself, which is much on Linux. */
const short = (said: string) => {
  const from = said.indexOf('failing tests:')
  // A test file that does not even start says why only before that.
  const why = from < 0 ? [] : [...new Set(said.slice(0, from).match(/^\w*Error: .*/gm))]
  const lines = [...why, ...said.slice(Math.max(0, from)).split('\n')].filter((line) => line.trim() && !/^\s+at |^ℹ|^\s*✔|^ok:|^running |^warning: build failed|node:internal|failing tests:|^\d\d:\d\d:\d\d |^\[\d+:\d+\/[\d.]+:[A-Z]+:/.test(line))
  return [...lines.slice(0, MOST_LINES), ...(lines.length > MOST_LINES ? [`... and ${lines.length - MOST_LINES} more lines`] : [])].map((line) => `  ${line.slice(0, 300)}`).join('\n')
}

const main = async (asked: readonly string[]) => {
  const isAll = asked[0] === 'all'
  const paths = asked.map((one) => relative(ROOT, resolve(one)))
  const files = isAll ? everyFile() : asked.length ? everyFile().filter((file) => paths.some((path) => isUnder(file, path))) : changedFiles()
  if (asked.length && !files.length) throw new Error(`There is no file at: ${asked.join(', ')}`)
  if (!existsSync(join(ROOT, 'node_modules/.bin/oxlint'))) throw new Error('Run "pnpm install" first.')
  mkdirSync(join(ROOT, '.check'), { recursive: true })
  const isStrange = files.some((file) => !TABLE.some(([known]) => known.test(file)))
  const tests = everyFile().filter((file) => /\.test\.(ts|js)$/.test(file) && !/^(app|installer)\//.test(file))
  const [flows, units] = [true, false].map((isFlow) => tests.filter((test) => test.startsWith('e2e/') === isFlow))
  const nodeTests = (some: readonly string[]) => ({ in: 'server', run: [process.execPath, '--test', '--test-force-exit', ...some.map((test) => `../${test}`)] })
  const chosen = { unit: isStrange ? units : units.filter((test) => (test === RULES ? files.some((file) => /\.([cm]?js|tsx?|json)$/.test(file)) : testsFor(files, [test]).length > 0)), flows: isStrange ? flows : testsFor(files.filter((file) => file.startsWith('e2e/')), flows) }
  // The flows open the app as it is built.
  const checks = [...new Set([...checksFor(files), ...(chosen.flows.length ? ['app build'] : [])])]
  const began = performance.now()
  const failed: string[] = []
  const tell = async (name: string, check: { in: string, run: string[] }) => {
    const said = await start(check)
    if (said !== null) { failed.push(name); console.log(`✖ ${name}\n${short(said)}`) }
  }
  // The first cargo in the folder installs the Rust of rust-toolchain.toml, and many at once do that on top of each other.
  if (checks.some((name) => WITH_CARGO.includes(name))) await tell('Rust', { in: '.', run: ['cargo', '--version'] })
  await Promise.all([...checks.map((name) => tell(name, CHECKS[name])), ...(chosen.unit.length ? [tell('tests', nodeTests(chosen.unit))] : [])])
  // In a fresh copy it unpacks itself at its first use, and many at once would do that on top of each other.
  if (chosen.flows.length || isAll) await tell('Electron', { in: 'server', run: [process.execPath, 'node_modules/electron/install.js'] })
  if (chosen.flows.length) await tell('flows', nodeTests(chosen.flows))
  if (isAll) for (const [name, check] of Object.entries(LIVE)) await tell(name, check)
  const seconds = ((performance.now() - began) / 1000).toFixed(1)
  const ran = [...checks, ...(chosen.unit.length ? [`${chosen.unit.length} of ${units.length} test files`] : []), ...(chosen.flows.length ? [`${chosen.flows.length} flows`] : []), ...(isAll ? Object.keys(LIVE) : [])]
  console.log(`${failed.length ? `✖ ${failed.length} failed` : '✔'} ${files.length} files, ${seconds} s: ${ran.join(', ') || 'nothing to check'}`)
  if (!isAll && !chosen.flows.length && files.some((file) => /^(server\/src|app|kit|design)\//.test(file))) console.log('  Not run: the flows from the outside, node check.ts e2e')
  process.exitCode = failed.length ? 1 : 0
}
if (import.meta.main) await main(process.argv.slice(2)).catch(({ message }: Error) => { console.error(message); process.exitCode = 1 })
