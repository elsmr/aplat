/**
 * Makes the two packages for npm: `@elsmr/aplat`, the command, and `@elsmr/create-aplat`, that begins a project with it. Publishes nothing.
 *
 *     node cli/pack.ts [folder]     usually release/out/npm
 *
 * Node takes no TypeScript from node_modules, so there the command is JavaScript, in the same folders as here.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { readJson, v } from '../server/src/contract.ts'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = resolve(process.argv[2] ?? join(ROOT, 'release/out/npm'))
/** What the command reads while it runs. */
const READS = [
  'cli/page', 'cli/template', 'dashboards/home', 'design/fonts', 'design/logo/mark.svg', 'design/mode.js', 'design/tokens.css', 'emulator/canvas.js', 'emulator/glass.js',
  'kit/*.js', 'kit/*.cjs', 'kit/*.css', 'kit/*.LICENSE', 'kit/demo', 'kit/examples/*/*', 'kit/fonts', 'kit/photos', 'server/src/preload.cjs', 'skills',
]
const USES = ['valibot', '@valibot/to-json-schema']

const textOf = (path: string) => readFileSync(join(ROOT, path), 'utf8')
const { private: _, ...shared } = readJson(v.looseObject({ name: v.string(), version: v.string() }), textOf('cli/package.json'))
const { dependencies } = readJson(v.object({ dependencies: v.record(v.string(), v.string()) }), textOf('server/package.json'))

rmSync(OUT, { recursive: true, force: true })
execFileSync(process.execPath, [join(ROOT, 'server/node_modules/typescript/bin/tsc'), '-p', 'cli/tsconfig.pack.json', '--outDir', join(OUT, 'aplat')], { cwd: ROOT, stdio: 'inherit' })
const copy = (path: string, to: string) => {
  mkdirSync(dirname(join(OUT, to)), { recursive: true })
  cpSync(join(ROOT, path), join(OUT, to))
}
for (const path of execFileSync('git', ['ls-files', '--', ...READS.map((one) => `:(glob)${one}${/[*.]/.test(one) ? '' : '/**'}`), ':!**/test/**'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)) copy(path, `aplat/${path}`)
copy('cli/README.md', 'aplat/README.md')
copy('cli/create-aplat/index.js', 'create-aplat/index.js')

const packages = {
  aplat: { ...shared, bin: { aplat: 'cli/aplat.js' }, dependencies: Object.fromEntries(USES.map((one) => [one, dependencies[one]])) },
  'create-aplat': { ...shared, name: '@elsmr/create-aplat', description: 'Begin a dashboard for an e-ink screen: npm create @elsmr/aplat@latest my-dashboard', bin: { 'create-aplat': 'index.js' }, dependencies: { [shared.name]: shared.version } },
}
for (const [name, about] of Object.entries(packages)) {
  copy('LICENSE', `${name}/LICENSE`)
  writeFileSync(join(OUT, name, 'package.json'), `${JSON.stringify(about, null, 2)}\n`)
  execFileSync('npm', ['pack', '--silent', `./${name}`], { cwd: OUT, stdio: 'inherit' })
}
