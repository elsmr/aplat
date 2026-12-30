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
import { dirname, join, relative, resolve } from 'node:path'
import { readJson, v } from '../server/src/contract.ts'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = resolve(process.argv[2] ?? join(ROOT, 'release/out/npm'))
/** What the command reads while it runs. */
const READS = [
  'cli/page', 'cli/template', 'dashboards/home', 'design/fonts', 'design/logo/mark.svg', 'design/mode.js', 'design/tokens.css', 'emulator/canvas.js', 'emulator/glass.js',
  'kit/*.js', 'kit/*.cjs', 'kit/*.css', 'kit/*.LICENSE', 'kit/demo', 'kit/examples/*/*', 'kit/fonts', 'kit/photos', 'server/src/preload.cjs', 'skills',
]
const TEXTS = v.record(v.string(), v.string())
const ABOUT = v.looseObject({ name: v.string(), private: v.optional(v.boolean()), exports: TEXTS, dependencies: v.optional(TEXTS, {}) })
type About = v.InferOutput<typeof ABOUT>

const textOf = (path: string) => readFileSync(join(ROOT, path), 'utf8')
const aboutOf = (folder: string) => readJson(ABOUT, textOf(`${folder}/package.json`))
const { version } = readJson(v.object({ version: v.string() }), textOf('cli/package.json'))
const LIBRARIES: ReadonlyMap<string, { folder: string, about: About }> = new Map(globSync('packages/*/package.json', { cwd: ROOT }).map(dirname).map((folder) => { const about = aboutOf(folder); return [about.name, { folder, about }] }))
/** The private packages that one needs, also through each other. */
const insideOf = ({ dependencies }: About): readonly string[] => [...new Set(Object.keys(dependencies).flatMap((name) => { const about = LIBRARIES.get(name)?.about; return about?.private ? [name, ...insideOf(about)] : [] }))]
/** Its package.json for npm. One that stands inside another names no dependencies, those are named around it: npm takes what it names for bundled too, and leaves it out. */
const asPacked = ({ private: _, dependencies: __, exports, ...about }: About) => ({ ...about, version, exports: Object.fromEntries(Object.entries(exports).map(([as, path]) => [as, path.replace(/\.ts$/, '.js')])) })
/** The one around them. */
const withInside = (about: About) => {
  const inside = insideOf(about)
  const all = [about, ...inside.map((name) => LIBRARIES.get(name)!.about)].flatMap(({ dependencies }) => Object.entries(dependencies))
  return { ...asPacked(about), dependencies: Object.fromEntries(all.map(([name, one]) => [name, LIBRARIES.has(name) ? version : one])), bundleDependencies: inside }
}

rmSync(OUT, { recursive: true, force: true })
const MADE = join(OUT, 'made')
execFileSync(process.execPath, [join(ROOT, 'server/node_modules/typescript/bin/tsc'), '-p', 'cli/tsconfig.pack.json', '--outDir', MADE], { cwd: ROOT, stdio: 'inherit' })
const copy = (from: string, to: string) => {
  mkdirSync(dirname(join(OUT, to)), { recursive: true })
  cpSync(from, join(OUT, to))
}
/** What is JavaScript here already stays as it is. */
const placeOf = (path: string) => [ROOT, MADE].map((root) => join(root, path)).find((one) => existsSync(one))
/** This file and what it needs to run. TypeScript also makes the files of which only a type is used. */
const runs = (path: string, seen: ReadonlySet<string> = new Set()): ReadonlySet<string> => {
  const place = placeOf(path)
  if (seen.has(path) || !place) return seen
  return [...readFileSync(place, 'utf8').matchAll(/^(?:import|export) (?:.* from )?['"](\.[^'"]+)['"]/gm)].reduce((all, [, one]) => runs(join(dirname(path), one), all), new Set([...seen, path]) as ReadonlySet<string>)
}
const write = (folder: string, about: object) => {
  copy(join(ROOT, 'LICENSE'), `${folder}/LICENSE`)
  writeFileSync(join(OUT, folder, 'package.json'), `${JSON.stringify(about, null, 2)}\n`)
}
/** All that somebody can take from a library, in `to`. */
const putLibrary = ({ folder, about }: { folder: string, about: About }, to: string) => {
  for (const start of Object.values(asPacked(about).exports)) for (const path of runs(join(folder, start))) copy(placeOf(path)!, join(to, relative(folder, path)))
}
const putInside = (about: About, to: string) => {
  for (const one of insideOf(about).map((name) => LIBRARIES.get(name)!)) {
    putLibrary(one, `${to}/node_modules/${one.about.name}`)
    write(`${to}/node_modules/${one.about.name}`, asPacked(one.about))
  }
}

const command = aboutOf('cli')
for (const path of runs('cli/create.js', runs('cli/aplat.js'))) copy(placeOf(path)!, `aplat/${path}`)
for (const path of execFileSync('git', ['ls-files', '--', ...READS.map((one) => `:(glob)${one}${/[*.]/.test(one) ? '' : '/**'}`), ':!**/test/**'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)) copy(join(ROOT, path), `aplat/${path}`)
copy(join(ROOT, 'cli/README.md'), 'aplat/README.md')
putInside(command, 'aplat')
write('aplat', { ...withInside(command), bin: { aplat: 'cli/aplat.js' }, exports: { './create': './cli/create.js' } })

copy(join(ROOT, 'cli/create-aplat/index.js'), 'create-aplat/index.js')
const { exports: _, ...shared } = asPacked(command)
write('create-aplat', { ...shared, name: '@elsmr/create-aplat', description: 'Begin a dashboard for an e-ink screen: npm create @elsmr/aplat@latest my-dashboard', bin: { 'create-aplat': 'index.js' }, dependencies: { [command.name]: version } })

rmSync(MADE, { recursive: true })
for (const name of ['aplat', 'create-aplat']) execFileSync('npm', ['pack', '--silent', `./${name}`], { cwd: OUT, stdio: 'inherit' })
