/**
 * Makes a release of Aplat.
 *
 *     node release/release.ts 1.4.0             says what it would do, and does nothing
 *     node release/release.ts 1.4.0 --trial     does all that stays on this computer, with a key that is only for this, in release/out
 *         --without-checks                      not the checks, which take ten minutes
 *
 * It never signs with the key of the owner, and never tags, pushes or publishes. Those steps are only said, for the owner to do.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isNewer } from '../server/src/newest.ts'

const ROOT = resolve(import.meta.dirname, '..')
const OUT = join(ROOT, 'release/out')
/** What was committed, in a folder of its own. So a file that somebody forgot to commit is missed here, and not by others. */
const COPY = join(OUT, 'aplat')
const IMAGE = 'ghcr.io/elsmr/aplat'
const ARCHES = ['arm64', 'amd64'] as const

/** Every file with the number of the release in it. package.json has it for all, the others need one of their own. */
export const NUMBERED: Readonly<Record<string, RegExp>> = {
  'package.json': /("version": ")([^"]+)(")/, 'cli/package.json': /("version": ")([^"]+)(")/, 'home-assistant/aplat/config.yaml': /(^version: ")([^"]+)(")/m,
}
export const numbersIn = (root: string) => Object.entries(NUMBERED).map(([file, at]) => [file, readFileSync(join(root, file), 'utf8').match(at)?.[2] ?? null] as const)
const setNumber = (root: string, version: string) => {
  for (const [file, at] of Object.entries(NUMBERED)) writeFileSync(join(root, file), readFileSync(join(root, file), 'utf8').replace(at, (_, start: string, _old, end: string) => `${start}${version}${end}`))
}

export type Step = { what: string, /** Lines for bash, in the copy. */ run: readonly string[], /** `docker` only when that runs, `checks` can be left out, and `owner` is never done here. */ only?: 'docker' | 'checks' | 'owner', /** The owner signs. A trial does it with a key of its own. */ isSigned?: boolean }
/** `before` is the last release, null for the first. */
export const stepsFor = (version: string, before: string | null): readonly Step[] => {
  const tagOf = (kind: string, arch: string) => `${kind}:${version}-${arch}`
  const both = (line: (kind: string, target: string, arch: string) => string) => ARCHES.flatMap((arch) => [['aplat', 'aplat'], ['aplat-home-assistant', 'home-assistant']].map(([kind, target]) => line(kind, target, arch)))
  const old = before && `${IMAGE}:${before}`
  return [
    { what: 'Get all that the parts need', run: ['pnpm install --frozen-lockfile --prefer-offline'] },
    { what: 'Check everything', run: ['node check.ts all'], only: 'checks' },
    { what: 'Build the app and the installer', run: ['(cd app && pnpm build)', '(cd installer && pnpm build)'] },
    {
      what: 'Build the firmware and sign it, before the image that has it in it. The installer gets the same one', isSigned: true,
      run: [`mkdir -p installer/dist/firmware`, `(cd firmware && RELEASE=${version} IMAGE=../installer/dist/firmware/${version}.bin SIGN=aplat.firmware ./run screen)`],
    },
    { what: 'Build the images, for ARM and Intel', run: both((kind, target, arch) => `docker build --platform linux/${arch} --target ${target} --build-arg VERSION=${version} --build-arg FIRMWARE=needed -t ${tagOf(kind, arch)} .`), only: 'docker' },
    { what: `Start the image, use it, go on with the data of ${before ?? 'itself'}, and go back`, run: [`docker/try ${tagOf('aplat', 'arm64')} ${old ?? tagOf('aplat', 'arm64')}`], only: 'docker' },
    { what: 'Measure size, memory, processor and a tap, next to the release before', run: [`node release/numbers.ts ${tagOf('aplat', 'arm64')} ${version}`], only: 'docker' },
    { what: 'Give it its number', run: [`git commit -am 'Aplat ${version}'`, `git tag -s v${version} -m 'Aplat ${version}'`, `git push origin main v${version}`], only: 'owner' },
    { what: 'Put the images where people get them, not yet as the newest', run: [...both((kind, _, arch) => `docker tag ${tagOf(kind, arch)} ghcr.io/elsmr/${tagOf(kind, arch)} && docker push ghcr.io/elsmr/${tagOf(kind, arch)}`), ...['aplat', 'aplat-home-assistant'].map((kind) => `docker buildx imagetools create -t ghcr.io/elsmr/${kind}:${version} ${ARCHES.map((arch) => `ghcr.io/elsmr/${tagOf(kind, arch)}`).join(' ')}`)], only: 'owner' },
    { what: 'Put the installer on its page, with the firmware of all releases: an older Aplat asks for its own', run: [`for one in $(git tag --list 'v*.*.*' | grep -vx v${version}); do gh release download $one --pattern '*.bin' --dir installer/dist/firmware; done`, `npx wrangler pages deploy installer/dist --project-name aplat`], only: 'owner' },
    {
      what: 'Tell everybody. From here on each Aplat says that there is a newer one, so this comes last',
      run: [`docker buildx imagetools create -t ${IMAGE}:latest ${IMAGE}:${version}`, `gh release create v${version} --title 'Aplat ${version}' --notes-file release/out/notes.md firmware/aplat.firmware firmware/aplat.licenses.txt installer/dist/firmware/${version}.bin`], only: 'owner',
    },
  ]
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
const lastRelease = () => git('tag', '--list', 'v*.*.*', '--sort=-v:refname').split('\n').map((tag) => tag.slice(1)).find((one) => isNewer(one, '0.0.0')) ?? null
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

const main = (args: readonly string[]) => {
  const [version] = args
  const before = lastRelease()
  const wrong = wrongWith(version, before)
  if (wrong) throw new Error(wrong)
  const isTrial = args.includes('--trial')
  const dirty = git('status', '--porcelain')
  const steps = stepsFor(version, before)
  const say = ({ what, run, only, isSigned }: Step, how: string) => console.log(`\n${how} ${what}${only === 'owner' ? ' (only the owner)' : isSigned ? ' (with the key of the owner, or of the trial)' : ''}\n${run.map((line) => `    ${line}`).join('\n')}`)
  console.log(`Aplat ${version}, from ${git('log', '-1', '--format=%h %s')}. The release before: ${before ?? 'none'}.${dirty ? '\nNot committed, so not in it:\n' + dirty : ''}`)
  if (!isTrial) {
    steps.forEach((step, i) => say(step, `${i + 1}.`))
    return console.log('\nNothing was done. With --trial all but the steps of the owner are done, with a key that is only for that.')
  }
  makeCopy(version)
  const env = trialKey()
  const hasDocker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0
  const left = steps.filter(({ only }) => only === 'owner' || (only === 'docker' && !hasDocker) || (only === 'checks' && args.includes('--without-checks')))
  for (const step of steps) {
    if (left.includes(step)) continue
    say(step, '→')
    const began = performance.now()
    const { status } = spawnSync('bash', ['-euo', 'pipefail', '-c', step.run.join('\n')], { cwd: COPY, env, stdio: 'inherit' })
    if (status !== 0) throw new Error(`This went wrong, so the release stops here: ${step.what}.`)
    console.log(`✔ ${((performance.now() - began) / 1000).toFixed(0)} s`)
  }
  for (const [from, to] of [['installer/dist', 'installer'], ['firmware/aplat.firmware', 'aplat.firmware'], ['firmware/aplat.licenses.txt', 'aplat.licenses.txt'], ['release/out/notes.md', 'notes.md']]) if (existsSync(join(COPY, from))) cpSync(join(COPY, from), join(OUT, to), { recursive: true })
  rmSync(COPY, { recursive: true, force: true })
  console.log(`\nThis is a trial: no real screen takes this firmware. It is in ${OUT}.\nNOT done:`)
  for (const step of left) say(step, '-')
}
if (import.meta.main) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error((error as Error).message)
    process.exitCode = 1
  }
}
