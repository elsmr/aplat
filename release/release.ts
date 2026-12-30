/**
 * Makes a release of Aplat. `.github/workflows/release.yml` does it for a tag, with these same steps.
 *
 *     node release/release.ts 1.4.0             says what happens, and does nothing
 *     node release/release.ts 1.4.0 --number    writes the number in the files that have it, for the commit that gets the tag
 *     node release/release.ts 1.4.0 --trial     does all that can be done on this computer, with a key that is only for this, in release/out
 *         --without-checks                      not the checks, which take ten minutes
 *     node release/release.ts 1.4.0 --look      for the workflow: whether this tag can be a release
 *     node release/release.ts 1.4.0 --do sign   for the workflow: one step
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { isNewer } from '../server/src/newest.ts'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = join(ROOT, 'release/out')
/** What was committed, in a folder of its own. So a file that somebody forgot to commit is missed here, and not by others. */
const COPY = join(OUT, 'aplat')
const IMAGE = 'ghcr.io/elsmr/aplat'
const ARCHES = ['arm64', 'amd64'] as const
const ARCH = process.arch === 'x64' ? 'amd64' : 'arm64'

/** Every file with the number of the release in it. package.json has it for all, the others need one of their own. */
export const NUMBERED: Readonly<Record<string, RegExp>> = {
  'package.json': /("version": ")([^"]+)(")/, 'cli/package.json': /("version": ")([^"]+)(")/, 'home-assistant/aplat/config.yaml': /(^version: ")([^"]+)(")/m,
}
export const numbersIn = (root: string) => Object.entries(NUMBERED).map(([file, at]) => [file, readFileSync(join(root, file), 'utf8').match(at)?.[2] ?? null] as const)
const setNumber = (root: string, version: string) => {
  for (const [file, at] of Object.entries(NUMBERED)) writeFileSync(join(root, file), readFileSync(join(root, file), 'utf8').replace(at, (_, start: string, _old, end: string) => `${start}${version}${end}`))
}

/** `docker` only where that runs, `checks` can be left out of a trial, and what goes to others only happens on `github`. */
export type Step = { name: string, what: string, /** Lines for bash. */ run: readonly string[], only?: 'docker' | 'checks' | 'github' }
const KINDS = { aplat: 'aplat', 'aplat-home-assistant': 'home-assistant' }
/** `before` is the last release, null for the first. Each image is built and tried on a computer of its own kind. */
export const stepsFor = (version: string, before: string | null, arch: string): readonly Step[] => {
  const each = (line: (image: string, target: string) => string) => Object.entries(KINDS).map(([kind, target]) => line(kind, target))
  const own = `aplat:${version}-${arch}`
  const changes = before ? `git log --no-merges --format='- %s' v${before}..HEAD` : `echo 'The first release.'`
  return [
    { name: 'check', what: 'Check everything', run: ['pnpm install --frozen-lockfile --prefer-offline', 'node check.ts all'], only: 'checks' },
    { name: 'parts', what: 'Build the app and the installer, and pack the command for npm', run: ['pnpm install --frozen-lockfile --prefer-offline', '(cd app && pnpm build)', '(cd installer && pnpm build)', 'node cli/pack.ts'] },
    { name: 'firmware', what: 'Build the firmware, for Wi-Fi and for the cable. The key is not here', run: [`(cd firmware && RELEASE=${version} IMAGE=target/${version}.bin LATER=yes SIGN=aplat.firmware ./run screen)`] },
    { name: 'sign', what: 'Sign it, when the owner said yes', run: ['cd firmware', `[ "$(sed -n 2p target/screen.version)" = ${version} ]`, `node sign.ts target/screen.bin "$(sed -n 1p target/screen.version)" ${version} aplat.firmware`] },
    {
      name: 'image', what: 'Build the images, with that firmware in them', only: 'docker',
      run: each((kind, target) => `docker build --target ${target} --build-arg VERSION=${version} --build-arg FIRMWARE=needed --label org.opencontainers.image.source=https://github.com/elsmr/aplat -t ${kind}:${version}-${arch} .`),
    },
    { name: 'try', what: `Start the image, use it, go on with the data of ${before ?? 'itself'}, and go back`, run: [`docker/try ${own} ${before ? `${IMAGE}:${before}` : own}`], only: 'docker' },
    { name: 'measure', what: 'Measure size, memory, processor and a tap, beside the release before', run: ['mkdir -p release/out', `node release/numbers.ts ${own} ${before ? `${IMAGE}:${before}` : 'none'} release/out/numbers-${arch}.md`], only: 'docker' },
    { name: 'push', what: 'Put the images where people get them. Nobody hears of them yet', run: each((kind) => `docker tag ${kind}:${version}-${arch} ghcr.io/elsmr/${kind}:${version}-${arch} && docker push ghcr.io/elsmr/${kind}:${version}-${arch}`), only: 'github' },
    {
      name: 'publish', what: 'Tell everybody: the installer first, and last the release, because then each Aplat says that there is a newer one', only: 'github',
      run: [
        ...each((kind) => `docker buildx imagetools create -t ghcr.io/elsmr/${kind}:${version} ${ARCHES.map((one) => `ghcr.io/elsmr/${kind}:${version}-${one}`).join(' ')}`),
        `release/page installer/dist firmware/target/${version}.bin firmware/target/${version}.licenses.txt`,
        `{ ${changes}; for one in ${ARCHES.join(' ')}; do printf '\\n## On %s\\n\\n' $one; cat release/out/numbers-$one.md; done; } > release/out/notes.md`,
        ...['aplat', 'create-aplat'].map((name) => `npm publish ./release/out/npm/elsmr-${name}-${version}.tgz --access public --provenance`),
        `docker buildx imagetools create -t ${IMAGE}:latest ${IMAGE}:${version}`,
        `gh release create v${version} --verify-tag --title 'Aplat ${version}' --notes-file release/out/notes.md firmware/aplat.firmware firmware/aplat.licenses.txt firmware/target/${version}.bin`,
        // Only now, because Home Assistant reads there which version there is.
        `git push origin HEAD:main || echo 'The branch main has something else by now. Merge v${version} into it.'`,
      ],
    },
  ]
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
/** On GitHub it says itself which one was the last: a tag can be of a release that failed. */
const lastRelease = (version: string | undefined) => (process.env.BEFORE !== undefined ? process.env.BEFORE || null
  : git('tag', '--list', 'v*.*.*', '--sort=-v:refname').split('\n').map((tag) => tag.slice(1)).find((one) => one !== version && isNewer(one, '0.0.0')) ?? null)
/** Null when this can be the number of the next release. */
export const wrongWith = (version: string | undefined, before: string | null): string | null => {
  if (!version || !/^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(version)) return 'Give the number of the release, like 1.4.0.'
  return before && !isNewer(version, before) ? `${version} is not newer than the last release, ${before}.` : null
}

const makeCopy = (version: string) => {
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  git('clone', '--quiet', '--no-hardlinks', ROOT, COPY)
  setNumber(COPY, version)
}
/** So that nothing from here can go on a real screen: its firmware is signed with a new key, and only knows that one. */
const trialKey = () => {
  const env = { ...process.env, APLAT_KEY: join(OUT, 'trial.pem') }
  execFileSync(process.execPath, ['firmware/sign.ts', 'new-key'], { cwd: COPY, env })
  return env
}

/** What the workflow asks before all else. */
const look = (version: string, before: string | null) => {
  const other = numbersIn(ROOT).find(([, number]) => number !== version)
  if (other) throw new Error(`${other[0]} says ${other[1]}, and the tag says ${version}. Write it with --number, commit that, and make the tag again.`)
  if (spawnSync('git', ['merge-base', '--is-ancestor', 'origin/main', 'HEAD'], { cwd: ROOT }).status !== 0) throw new Error('This tag does not have all of main in it.')
  console.log(`version=${version}\nbefore=${before ?? ''}`)
}
const doStep = ({ what, run, only }: Step, cwd: string, env = process.env) => {
  if (only === 'github' && process.env.GITHUB_ACTIONS !== 'true') throw new Error('This goes to others, so only the workflow does it.')
  console.log(`\n→ ${what}\n${run.map((line) => `    ${line}`).join('\n')}`)
  const began = performance.now()
  const { status } = spawnSync('bash', ['-euo', 'pipefail', '-c', run.join('\n')], { cwd, env, stdio: 'inherit' })
  if (status !== 0) throw new Error(`This went wrong, so the release stops here: ${what}.`)
  console.log(`✔ ${((performance.now() - began) / 1000).toFixed(0)} s`)
}
const say = ({ what, run, only }: Step) => console.log(`\n- ${what}${only === 'github' ? ' (only on GitHub)' : ''}\n${run.map((line) => `    ${line}`).join('\n')}`)

const tryOut = (version: string, steps: readonly Step[], hasChecks: boolean) => {
  makeCopy(version)
  const env = trialKey()
  const hasDocker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0
  const left = steps.filter(({ only }) => only === 'github' || (only === 'docker' && !hasDocker) || (only === 'checks' && !hasChecks))
  for (const step of steps) if (!left.includes(step)) doStep(step, COPY, env)
  for (const from of ['installer/dist', 'firmware/aplat.firmware', 'firmware/aplat.licenses.txt', `firmware/target/${version}.bin`, `release/out/numbers-${ARCH}.md`, 'release/out/npm']) if (existsSync(join(COPY, from))) cpSync(join(COPY, from), join(OUT, from === 'installer/dist' ? 'installer' : basename(from)), { recursive: true })
  rmSync(COPY, { recursive: true, force: true })
  console.log(`\nThis is a trial: no real screen takes this firmware. It is in ${OUT}.\nNOT done:`)
  left.forEach(say)
}

const main = ([version, how, name, ...more]: readonly string[]) => {
  const before = lastRelease(version)
  const wrong = wrongWith(version, before)
  if (wrong) throw new Error(wrong)
  const steps = stepsFor(version, before, ARCH)
  if (how === '--look') return look(version, before)
  if (how === '--number') return setNumber(ROOT, version)
  if (how === '--do') {
    const step = steps.find((one) => one.name === name)
    if (!step) throw new Error(`There is no step "${name}", only: ${steps.map((one) => one.name).join(', ')}.`)
    return doStep(step, ROOT)
  }
  const dirty = git('status', '--short')
  console.log(`Aplat ${version}, from ${git('log', '-1', '--format=%h %s')}. The release before: ${before ?? 'none'}.${dirty ? `\nNot committed, so not in it:\n${dirty}` : ''}`)
  if (how === '--trial') return tryOut(version, steps, ![name, ...more].includes('--without-checks'))
  steps.forEach(say)
  console.log(`\nNothing was done. To make it a release, the owner does this, and says yes on GitHub when it asks:\n    node release/release.ts ${version} --number\n    git commit -am 'Aplat ${version}'\n    git tag -s v${version} -m 'Aplat ${version}'\n    git push origin v${version}`)
}
if (import.meta.main) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error((error as Error).message)
    process.exitCode = 1
  }
}
