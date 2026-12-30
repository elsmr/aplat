import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readJson, v } from '../server/src/contract.ts'
import '../server/test/temp.ts'
import { readMeasured, tableOf, worse } from './numbers.ts'
import { numbersIn, stepsFor, wrongWith } from './release.ts'

const ROOT = join(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
/** The jobs of the workflow, each with its text. */
const JOBS = Object.fromEntries(read('.github/workflows/release.yml').split(/^jobs:\n/m)[1].split(/^ {2}(?=\w+:)/m).filter(Boolean).map((job) => [job.split(':')[0], job]))

test('there is one number for all of Aplat', () => {
  const [[, version], ...others] = numbersIn(ROOT)
  assert.match(version!, /^\d+\.\d+\.\d+$/)
  assert.deepEqual(others.map(([, one]) => one), others.map(() => version))
  assert.match(read('compose.yml'), /image: ghcr\.io\/elsmr\/aplat:/)
})

test('the number has to be newer than the last one', () => {
  assert.deepEqual([wrongWith('1.4.0', null), wrongWith('1.10.0', '1.9.0')], [null, null])
  for (const wrong of [undefined, '1.4', 'v1.4.0', '1.04.0', '1.4.0-rc1', '1.4.0; rm -rf /']) assert.match(wrongWith(wrong, null)!, /like 1\.4\.0/)
  assert.match(wrongWith('1.4.0', '1.4.0')!, /not newer/)
})

const run = (...args: string[]) => spawnSync(process.execPath, [join(ROOT, 'release/release.ts'), ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } })
test('here nothing goes to others, and without a word more nothing happens at all', () => {
  const steps = stepsFor('1.4.0', '1.3.0', 'arm64')
  const outside = /\b(push|gh |imagetools|release\/page|npm publish)\b/
  assert.deepEqual(steps.filter(({ run }) => run.some((line) => outside.test(line))).map(({ name }) => name), steps.filter(({ only }) => only === 'github').map(({ name }) => name))
  for (const { name } of steps.filter(({ only }) => only === 'github')) assert.match(run('999.0.0', '--do', name).stderr, /only the workflow does it/)
  assert.deepEqual([run('999.0.0').status, /Nothing was done/.test(run('999.0.0').stdout)], [0, true])
  assert.match(run('999.0.0', '--look').stderr, /says .*, and the tag says 999\.0\.0/)
})

test('npm gets the command and the one that begins a project, with the number of the release', () => {
  const out = mkdtempSync(`${tmpdir()}/pack-`)
  const PACKAGE = v.object({ version: v.string(), dependencies: v.optional(v.record(v.string(), v.string()), {}) })
  const { version } = readJson(PACKAGE, read('package.json'))
  const steps = stepsFor(version, null, 'arm64')
  assert.ok(steps.find(({ name }) => name === 'parts')!.run.includes('node cli/pack.ts'))
  execFileSync(process.execPath, [join(ROOT, 'cli/pack.ts'), out])
  const published = steps.find(({ name }) => name === 'publish')!.run.filter((line) => line.startsWith('npm publish'))
  assert.deepEqual(published.map((line) => line.match(/release\/out\/npm\/(\S+)/)![1]), readdirSync(out).filter((one) => one.endsWith('.tgz')).toSorted())
  const inside = (name: string) => execFileSync('tar', ['-tzf', `elsmr-${name}-${version}.tgz`], { cwd: out, encoding: 'utf8' }).split('\n').filter(Boolean).map((path) => path.replace('package/', ''))
  const about = (name: string) => readJson(PACKAGE, readFileSync(`${out}/${name}/package.json`, 'utf8'))
  assert.deepEqual([about('aplat').version, about('create-aplat').version, about('create-aplat').dependencies], [version, version, { '@elsmr/aplat': version }])
  assert.deepEqual(inside('create-aplat').toSorted(), ['LICENSE', 'index.js', 'package.json'])
  const files = inside('aplat')
  assert.deepEqual(files.filter((path) => /(^|\/)test\//.test(path) || (path.endsWith('.ts') && !path.startsWith('dashboards/'))), [], 'Node takes no TypeScript from node_modules')
  assert.deepEqual(files.filter((path) => /^server\/src\/(actions|rehearse\/rehearse|areas|api)/.test(path)), [], 'only what runs')
  const wants = files.filter((path) => /^(cli|server|devices)\/.*\.js$/.test(path)).flatMap((path) => [...readFileSync(`${out}/aplat/${path}`, 'utf8').matchAll(/^(?:import|export) .*from ['"]([^.'"][^'"]*)['"]/gm)].map(([, one]) => one))
  assert.deepEqual([...new Set(wants)].filter((one) => !one.startsWith('node:') && !one.startsWith('/')).toSorted(), Object.keys(about('aplat').dependencies).toSorted())
})

test('the workflow does each step once, in an order in which nothing unsigned or untried gets out', () => {
  const steps = stepsFor('1.4.0', '1.3.0', 'arm64').map(({ name }) => name)
  const done = Object.entries(JOBS).flatMap(([job, text]) => [...text.matchAll(/--do (\w+)/g)].map(([, step]) => ({ job, step })))
  assert.deepEqual(done.map(({ step }) => step).toSorted(), steps.filter((one) => one !== 'check').toSorted(), 'check.yml does the check')
  const needs = (job: string): readonly string[] => { const own = JOBS[job].match(/needs: \[?([^\]\n]*)/)?.[1].split(', ') ?? []; return [...own, ...own.flatMap(needs)] }
  const before = (step: string) => { const { job } = done.find((one) => one.step === step)!; const all = done.map((one) => one.step); return [...done.filter((one) => needs(job).includes(one.job)).map((one) => one.step), ...all.filter((one) => done.find(({ step }) => step === one)!.job === job && all.indexOf(one) < all.indexOf(step))] }
  assert.ok(needs('sign').includes('check'))
  for (const [step, first] of [['image', 'sign'], ['try', 'image'], ['push', 'try'], ['push', 'measure'], ['publish', 'push']]) assert.ok(before(step).includes(first), `${step} comes before ${first}`)
})

test('only the job that signs has the key: it waits for the owner, and runs nothing of others with it', () => {
  const having = Object.entries(JOBS).filter(([, text]) => /secrets\./.test(text)).map(([job]) => job)
  assert.deepEqual(having, ['sign'])
  assert.match(JOBS.sign, /environment: release\n/)
  assert.doesNotMatch(JOBS.sign, /pnpm|cargo|npm |npx|docker|: write/)
  const workflow = read('.github/workflows/release.yml')
  assert.match(workflow, /^on:\n {2}push:\n {4}tags: \['v\*'\]\n/m)
  assert.deepEqual([...workflow.matchAll(/uses: ([^.\s]\S*)/g)].map(([, one]) => one).filter((one) => !/@[0-9a-f]{40}$/.test(one)), [], 'what others make is named by its commit')
})

test('the page keeps the firmware of older releases, and nothing else of them', () => {
  const root = mkdtempSync(`${tmpdir()}/page-`)
  const git = (folder: string, ...args: string[]) => execFileSync('git', args, { cwd: join(root, folder), encoding: 'utf8', env })
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@a', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@a' }
  mkdirSync(`${root}/here`)
  execFileSync('git', ['init', '-q', '--bare', `${root}/there`])
  git('here', 'init', '-q', '-b', 'main')
  git('here', 'remote', 'add', 'origin', '../there')
  cpSync(join(ROOT, 'release/page'), `${root}/here/page`)
  git('here', 'add', '.')
  git('here', 'commit', '-qm', 'one')
  for (const version of ['1.3.0', '1.4.0']) {
    mkdirSync(`${root}/here/dist-${version}`)
    writeFileSync(`${root}/here/dist-${version}/index-${version}.html`, 'x')
    for (const end of ['bin', 'licenses.txt']) writeFileSync(`${root}/here/${version}.${end}`, version)
    execFileSync('./page', [`dist-${version}`, `${version}.bin`, `${version}.licenses.txt`], { cwd: `${root}/here`, env })
  }
  assert.deepEqual(git('there', 'ls-tree', '-r', '--name-only', 'page').split('\n').filter(Boolean), ['firmware/1.3.0.bin', 'firmware/1.3.0.licenses.txt', 'firmware/1.4.0.bin', 'firmware/1.4.0.licenses.txt', 'index-1.4.0.html'].map((file) => `install/${file}`))
  assert.deepEqual([git('here', 'worktree', 'list').split('\n').filter(Boolean).length, git('there', 'log', '-1', '--format=%s', 'page').trim()], [1, 'The installer of 1.4.0'])
})

const SAID = `aplat:x, 1 screens: 165 MB to download
  renderer       90 MB
after 60 s      280 MB in 6 processes
at rest        0.3 % of a core
touched 40 of 40: middle 6.4 ms, 95% 9.0 ms, most 14.2 ms
after touches   285 MB in 6 processes
`
test('the numbers stand beside those of the release before, and one that became much worse is said', () => {
  const now = readMeasured(SAID)
  assert.deepEqual(now, { size: 165, rest: 280, touched: 285, processor: 0.3, tap: 6.4 })
  assert.match(tableOf({ 1: now }, { version: '1.3.0', numbers: { 1: { ...now, rest: 250 } } }), /\| Memory at rest \| 280 MB \(250\) \|[^]*In brackets: 1\.3\.0/)
  assert.deepEqual([worse({ 1: now }, null), worse({ 1: now }, { 1: { ...now, tap: 2, processor: 0 } })], [[], []])
  assert.deepEqual(worse({ 1: now }, { 1: { ...now, rest: 250 } }), ['Memory at rest with 1 screen: 280 MB, and it was 250.'])
  assert.throws(() => readMeasured('Error'), /did not say/)
})
