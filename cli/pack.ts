/**
 * Makes the two packages for npm: `@elsmr/aplat`, the command, and `@elsmr/create-aplat`, that begins a project with it. Publishes nothing.
 *
 *     node cli/pack.ts [folder]     usually release/out/npm
 *
 * Node takes no TypeScript from node_modules, so there the command is JavaScript, in the same folders as here. A private package of `packages/` is
 * inside the one that uses it, and a public one stays a dependency.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import * as v from 'valibot'
import { readJson } from '@elsmr/aplat-core'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = resolve(process.argv[2] ?? join(ROOT, 'release/out/npm'))
/** What the command reads while it runs. */
const READS = [
  'cli/page', 'cli/template', 'dashboards/home', 'packages/aplat-design/fonts', 'packages/aplat-design/logo/mark.svg', 'packages/aplat-design/mode.js', 'packages/aplat-design/tokens.css',
  'packages/eink-emulator/canvas.js', 'packages/eink-emulator/follow.js', 'packages/aplat-kit/*.js', 'packages/aplat-kit/*.cjs', 'packages/aplat-kit/*.css', 'packages/aplat-kit/*.LICENSE', 'packages/aplat-kit/demo',
  'packages/aplat-kit/fonts', 'packages/aplat-kit/photos', 'dashboards/*/index.html', 'dashboards/*/package.json', 'skills',
]
const TEXTS = v.record(v.string(), v.string())
const ABOUT = v.looseObject({ name: v.string(), private: v.optional(v.boolean()), exports: TEXTS, dependencies: v.optional(TEXTS, {}) })

const aboutOf = (folder: string) => readJson(ABOUT, readFileSync(join(ROOT, folder, 'package.json'), 'utf8'))
const { version } = readJson(v.object({ version: v.string() }), readFileSync(join(ROOT, 'cli/package.json'), 'utf8'))
const LIBRARIES = new Map(globSync('packages/*/package.json', { cwd: ROOT }).map(dirname).map((folder) => [folder, aboutOf(folder)]))
const libraryOf = (path: string) => path.split('/').slice(0, 2).join('/')

rmSync(OUT, { recursive: true, force: true })
const MADE = join(OUT, 'made')
execFileSync(process.execPath, [join(ROOT, 'server/node_modules/typescript/bin/tsc'), '-p', 'cli/tsconfig.pack.json', '--outDir', MADE], { cwd: ROOT, stdio: 'inherit' })
const asJs = (path: string) => path.replace(/\.ts$/, '.js')
/** What is JavaScript here already stays as it is. */
const placeOf = (path: string) => join(existsSync(join(ROOT, path)) ? ROOT : MADE, path)

type Needed = { files: ReadonlySet<string>, /** Of others, by their name. */ others: Readonly<Record<string, string>> }
/** The files here that this one needs to run, with itself. TypeScript also makes those of which only a type is used. */
const needed = (path: string, before: Needed): Needed => {
  if (before.files.has(path)) return before
  const wanted = [...readFileSync(placeOf(path), 'utf8').matchAll(/^(?:import|export) (?:.* from )?['"]([^'"/][^'"]*)['"]/gm)].map(([, name]) => name).filter((name) => !name.startsWith('node:'))
  return wanted.reduce((all, name) => {
    if (name.startsWith('.')) return needed(join(dirname(path), name), all)
    const [package_] = name.match(/^(@[^/]+\/)?[^/]+/)!
    const own = [...LIBRARIES].find(([, about]) => about.name === package_)
    if (own?.[1].private) return needed(asJs(relative(ROOT, createRequire(join(ROOT, path)).resolve(name))), all)
    const from = LIBRARIES.get(libraryOf(path)) ?? aboutOf('cli')
    return { ...all, others: { ...all.others, [package_]: own ? version : from.dependencies[package_] } }
  }, { ...before, files: new Set([...before.files, path]) } as Needed)
}

const copy = (from: string, to: string) => {
  mkdirSync(dirname(join(OUT, to)), { recursive: true })
  cpSync(from, join(OUT, to))
}
const write = (folder: string, about: object) => {
  copy(join(ROOT, 'LICENSE'), `${folder}/LICENSE`)
  writeFileSync(join(OUT, folder, 'package.json'), `${JSON.stringify(about, null, 2)}\n`)
}

const read = execFileSync('git', ['ls-files', '--', ...READS.map((one) => `:(glob)${one}${/[*.]/.test(one) ? '' : '/**'}`), ':!**/test/**'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
const { files, others } = ['cli/aplat.js', 'cli/create.js', ...read.filter((path) => /^packages\/.*\.js$/.test(path))].reduce((all, path) => needed(path, all), { files: new Set(), others: {} } as Needed)
const all = [...new Set([...files, ...read])]
const inside = [...new Set(all.filter((path) => path.startsWith('packages/')).map(libraryOf))].map((folder) => [folder, LIBRARIES.get(folder)!] as const)
const nameOf = (path: string) => { const one = inside.find(([folder]) => folder === libraryOf(path)); return one ? `node_modules/${one[1].name}/${relative(one[0], path)}` : path }
for (const path of all) copy(placeOf(path), `aplat/${nameOf(path)}`)
copy(join(ROOT, 'cli/README.md'), 'aplat/README.md')
// Without what they need: npm takes that for bundled too, and leaves it out. The package around them names it.
for (const [folder, { name, exports }] of inside) write(`aplat/node_modules/${name}`, { name, version, type: 'module', exports: Object.fromEntries(Object.entries(exports).map(([as, path]) => [as, asJs(path)]).filter(([, path]) => path.includes('*') || all.includes(join(folder, path)))) })

const { private: _, dependencies: __, ...shared } = { ...aboutOf('cli'), version }
const names = inside.map(([, { name }]) => name)
write('aplat', { ...shared, bin: { aplat: 'cli/aplat.js' }, exports: { './create': './cli/create.js' }, dependencies: { ...others, ...Object.fromEntries(names.map((name) => [name, version])) }, bundleDependencies: names })

copy(join(ROOT, 'cli/create-aplat/index.js'), 'create-aplat/index.js')
const { exports: ___, ...about } = shared
write('create-aplat', { ...about, name: '@elsmr/create-aplat', description: 'Begin a dashboard for an e-ink screen: npm create @elsmr/aplat@latest my-dashboard', bin: { 'create-aplat': 'index.js' }, dependencies: { [shared.name]: version } })

rmSync(MADE, { recursive: true })
for (const name of ['aplat', 'create-aplat']) execFileSync('npm', ['pack', '--silent', `./${name}`], { cwd: OUT, stdio: 'inherit' })
