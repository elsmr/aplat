import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { lstat, mkdir, readFile, readdir, readlink, realpath, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'
import { dirname, extname, join, sep } from 'node:path'
import { promisify } from 'node:util'
import * as v from 'valibot'
import { maybe, readOr, whatFits } from '@elsmr/aplat-core'
import { LOST } from '../screens/round.ts'
import { ABOUT, CHOSEN, OLD_ABOUT, ORIGIN, OWN, chosenIn, fromOld, isDashboard, isOwn, isPackage, readPackage } from './dashboard.ts'
import type { Changes, Dashboard } from './dashboard.ts'
import type { Origin } from '../api.ts'
import type { Lost } from '../screens/round.ts'

export const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.ts': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
}
/** Spaces take the place of the types, so an error in the page names the line of the file. What cannot be read is an error in the page too. */
const withoutTypes = (path: string, code: string) => {
  try {
    return stripTypeScriptTypes(code)
  } catch (error) {
    const { message, stack } = error as Error
    // Node says the line only at the top of the stack.
    const line = stack?.match(/^\S*:(\d+)\n/)?.[1]
    return `throw new SyntaxError(${JSON.stringify(`${path.replace(/^\//, '')}${line ? `, line ${line}` : ''}: ${message}`)})`
  }
}
/** A file as a browser gets it. */
export const typed = (path: string, bytes: Buffer | null) => {
  const kind = extname(path).toLowerCase()
  return bytes && { type: TYPES[kind] ?? 'application/octet-stream', bytes: kind === '.ts' ? Buffer.from(withoutTypes(path, bytes.toString())) : bytes }
}
/** Nothing that the owner has set for their own work may stop a save or ask a question. */
const OWN_WAY = Object.entries({
  'user.name': 'Screen server', 'user.email': 'screens@localhost', 'commit.gpgSign': 'false', 'core.hooksPath': '/dev/null', 'core.excludesFile': '/dev/null', 'core.autocrlf': 'false', 'core.fsmonitor': 'false', 'init.defaultBranch': 'main',
}).flatMap(([name, value]) => ['-c', `${name}=${value}`])

/** `asked` is what someone wanted, in their words, `by` is the agent that did it, and `reply` what that says about it. */
export type Version = { version: string, at: string, text: string, asked: string | null, by: string | null, reply: string | null }
/** The screens in `keepFor` go on with the version before, until `reveal`. All others show the newest. */
export type Why = { asked?: string | null, by?: string | null, reply?: string | null, keepFor?: readonly string[], /** It is exactly what this repository has. */ from?: Origin | null, /** Something from someone else is in it. */ hasOthers?: boolean }
/** Where the files of a version came from: a repository, or the older version that somebody went back to. */
type Whence = { from?: Origin, back?: string, hasOthers?: boolean }
/** `version` is null while it was never saved. `problem` says why it cannot be shown. */
export type Listed = { id: string, version: string | null } & ({ dashboard: Dashboard, problem: null } | { dashboard: null, problem: string })

/** The text of its package.json, or what that would be for one from before. */
export const aboutOf = async (name: string, file: (name: string, path: string) => Promise<Buffer | null>): Promise<string> => {
  const text = (await file(name, ABOUT))?.toString()
  if (text !== undefined && isPackage(text)) return text
  const old = (await file(name, OLD_ABOUT))?.toString()
  if (old !== undefined) return fromOld(name, old)
  if (text !== undefined) return text
  throw new Error(`There is no dashboard "${name}" with a package.json.`)
}

/** Who brought a dashboard from elsewhere, in the version that it came with. */
export const OTHERS = 'Someone else'
/** What `dashboard.json` had beside it, with made-up answers. */
const OLD_SAMPLES = 'sample.json'
const OLD_PICTURES = 'photos/'
const isPicture = (path: string) => /^image\//.test(TYPES[extname(path).toLowerCase()] ?? '')

/** Someone else was first. */
export class Outdated extends Error {}

/** Starts each piece of work when the one before it has ended, well or not. */
export const oneAtATime = () => {
  let last: Promise<unknown> = Promise.resolve()
  return <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(work)
    last = next.catch(() => {})
    return next
  }
}

const withoutGit = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
const runRaw = async (args: readonly string[], env: NodeJS.ProcessEnv = withoutGit(), input?: string | Buffer): Promise<Buffer> => {
  try {
    const running = promisify(execFile)('git', [...OWN_WAY, ...args], { env, maxBuffer: 50_000_000, encoding: 'buffer' })
    if (input !== undefined) running.child.stdin!.on('error', () => {}).end(input)
    return (await running).stdout
  } catch (error) {
    const { code, stderr } = error as { code: unknown, stderr?: Buffer }
    const [, lock] = stderr?.toString().match(/'([^'\n]+\.lock)': File exists/) ?? []
    if (lock) throw new Error(`Another git is at work in the dashboards, or one was stopped there. If none is, delete the file ${lock}.`)
    throw new Error(code === 'ENOENT' ? 'Git is not installed on this computer.' : `Git could not do this: ${stderr?.toString().trim()}`)
  }
}
const run = async (args: readonly string[], env?: NodeJS.ProcessEnv) => (await runRaw(args, env)).toString().trim()

/** What `git cat-file --batch` says about these, each with its contents behind a line. */
export const contentsIn = (all: Buffer, oids: readonly string[]): ReadonlyMap<string, Buffer> => {
  let at = 0
  return new Map(oids.map((oid) => {
    const start = all.indexOf('\n', at) + 1
    const size = Number(all.subarray(at, start).toString().split(' ')[2])
    at = start + size + 1
    return [oid, all.subarray(start, start + size)]
  }))
}
const MOST_FOR_GIT = 5000
/** Whether a program called git works in this folder now. When nobody can say, it may. */
const isGitIn = async (root: string): Promise<boolean> => {
  const folder = await realpath(root)
  const isHere = (text: string) => [root, folder].some((one) => text.includes(one))
  try {
    if (process.platform === 'linux') {
      const all = (await readdir('/proc')).filter((one) => /^\d+$/.test(one))
      return (await Promise.all(all.map(async (pid) => {
        const [command, at] = await Promise.all([readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => ''), readlink(`/proc/${pid}/cwd`).catch(() => '')])
        return /(^|\/)git\0/.test(command) && (isHere(command) || isHere(at))
      }))).some(Boolean)
    }
    const ask = async (program: string, ...args: string[]) => (await promisify(execFile)(program, args, { maxBuffer: 20_000_000 })).stdout
    const commands = (await ask('ps', '-axo', 'command=')).split('\n').some((line) => /^(\S*\/)?git /.test(line) && isHere(line))
    // It fails when no git runs at all.
    return commands || isHere(await ask('lsof', '-a', '-c', 'git', '-d', 'cwd', '-Fn').catch(() => ''))
  } catch {
    return true
  }
}
const oidOf = (bytes: Buffer) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
/** Something that is in git already. */
type Kept = { mode: string, oid: string }
/** What becomes of a file: other contents, or null when it goes. What is not named stays. */
type Wanted = ReadonlyMap<string, Buffer | Kept | null>

/** The second line of a commit, null for one without. */
const TEXT = maybe(v.string())
const WHY = v.object({ asked: TEXT, by: TEXT, reply: TEXT, from: maybe(ORIGIN), back: TEXT, hasOthers: maybe(v.boolean()) })
const whyOf = (line: string): Pick<Version, 'asked' | 'by' | 'reply'> & Whence => {
  const { from, back, hasOthers, ...why } = readOr(WHY, line, { asked: null, by: null, reply: null, from: null, back: null, hasOthers: null })
  return { ...why, ...(from && { from }), ...(back && { back }), ...(hasOthers && { hasOthers }) }
}
/** What a save writes down before it changes the folder. */
const SAVE = v.object({ from: maybe(v.string()), to: maybe(v.string()) })
/** The start of the commit that takes one away, with its name behind it. The second line says which screens had it. */
const DELETED = 'Deleted '
const lostIn = (line = ''): readonly Lost[] => readOr(v.object({ on: whatFits(LOST) }), line, { on: [] }).on
const KEPT = 'refs/shown/'
const WORKED = 'refs/worked/'
/** A version that is being made. */
const NEXT = 'refs/aplat/next'
const keptBy = (screen: string, name: string) => `${name}/${screen}`

/**
 * Makes the folder of all dashboards again from what `bundle` gave, with all versions and marks. The file can come from anywhere:
 * git takes only commits and our marks from it, and no settings, hooks or links. What the dashboards are is for `list` to say.
 */
export const openBundle = async (bundle: string, root: string) => {
  const env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' }
  const git = (...args: string[]) => run(['-c', 'protocol.allow=never', '-c', 'protocol.file.allow=always', '-c', 'transfer.fsckObjects=true', '-C', root, ...args], env)
  await mkdir(root, { mode: 0o700 })
  await git('init', '-q', '--template=')
  await git('config', 'core.symlinks', 'false')
  await git('symbolic-ref', 'HEAD', 'refs/heads/main')
  await git('fetch', '-q', '--no-tags', '--no-write-fetch-head', '--update-head-ok', bundle, '+HEAD:refs/heads/main', ...[KEPT, WORKED].map((start) => `+${start}*:${start}*`))
  await git('reset', '-q', '--hard')
}

/** All dashboards: a folder for each, in one git repository. Every save is a commit. */
export const openStore = (root: string) => {
  const inTurn = oneAtATime()
  const here = [`--git-dir=${join(root, '.git')}`, `--work-tree=${root}`, '-C', root]
  const git = (...args: string[]) => run([...here, ...args])
  const gitWith = (input: string | Buffer, ...args: string[]) => runRaw([...here, ...args], undefined, input)
  /** For each dashboard and screen the version that it keeps while there are newer ones. In git too, for after a restart. */
  let kept: ReadonlyMap<string, string> = new Map()
  /** The last version of each that drew something. In git too. */
  let worked: ReadonlyMap<string, string> = new Map()
  /** Where the version that should be shown does not work, with the one that is shown instead, null without one. */
  let failing: ReadonlyMap<string, string | null> = new Map()
  /** Who made the first version of each. */
  let begun: ReadonlyMap<string, string | null> = new Map()
  /** Where the files of each came from, as of a version. The list of dashboards asks it every few seconds. */
  let origins: ReadonlyMap<string, { version: string, origin: Origin | null }> = new Map()
  const versionOn = (key: string) => failing.get(key) ?? kept.get(key)

  /** The files of a version, or of any other tree, by their path in the dashboard. */
  const filesAt = async (tree: string, name: string): Promise<ReadonlyMap<string, Kept>> => new Map((await git('ls-tree', '-r', '-z', tree, '--', name)).split('\0').filter(Boolean).map((line) => {
    const [about, path] = [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)]
    const [mode, , oid] = about.split(' ')
    return [path.slice(name.length + 1), { mode, oid }]
  }))

  /**
   * A save first makes its commit, and only then the folder follows. A note for each dashboard says from which version to which it is on its way. When it is there at a start, the
   * power went in between, and the folder follows then. `comingOf` has the new files until each takes the place of the old one in one step.
   */
  const SAVING = 'aplat-saving-'
  const savingOf = (name: string) => join(root, '.git', `${SAVING}${name}`)
  const comingOf = (name: string) => join(root, '.git', `aplat-coming-${name}`)
  /** Why the folder of a dashboard could not follow yet. */
  let halves: ReadonlyMap<string, string> = new Map()
  type Step = { name: string, from: string | null, to: string }
  /** Puts what is different between two versions at hand. All that can go wrong, like a full disk, goes wrong here. */
  const bring = async ({ name, from, to }: Step) => {
    await refuseLinks(name)
    const [old, next] = [from ? await filesAt(from, name) : new Map<string, Kept>(), await filesAt(to, name)]
    const paths = [...new Set([...old.keys(), ...next.keys()])].filter((path) => old.get(path)?.oid !== next.get(path)?.oid)
    const oids = [...new Set(paths.flatMap((path) => next.get(path)?.oid ?? []))]
    const coming = comingOf(name)
    const contents = contentsIn(await gitWith(oids.map((oid) => `${oid}\n`).join(''), 'cat-file', '--batch'), oids)
    await rm(coming, { recursive: true, force: true })
    await mkdir(coming)
    await Promise.all(oids.map((oid) => writeFile(join(coming, oid), contents.get(oid)!, { flush: true })))
    return paths.map((path) => ({ path, was: old.get(path)?.oid ?? null, is: next.get(path) ?? null }))
  }
  /** Each file that is as it was becomes the new one. What somebody changed meanwhile stays, as a change by hand. */
  const follow = async (name: string, steps: Awaited<ReturnType<typeof bring>>) => {
    const coming = comingOf(name)
    for (const { path, was, is } of steps.toSorted((a, b) => Number(a.is !== null) - Number(b.is !== null))) {
      const file = join(root, name, path)
      const now = await readFile(file).then(oidOf, () => null)
      if (now !== was) continue
      if (!is) { await rm(file, { force: true }); await removeEmpty(name, dirname(path)); continue }
      await mkdir(dirname(file), { recursive: true })
      await writeFile(`${join(coming, is.oid)}.one`, await readFile(join(coming, is.oid)), { mode: is.mode === '100755' ? 0o755 : 0o644, flush: true })
      await rename(`${join(coming, is.oid)}.one`, file)
    }
    await rm(coming, { recursive: true, force: true })
    await rm(savingOf(name), { force: true })
    // Whoever looks with git sees the same. When its index is locked now, the next save brings it up to date.
    await git('reset', '-q', '--', name).catch(() => {})
    halves = new Map([...halves].filter(([one]) => one !== name))
  }
  const removeEmpty = async (name: string, folder: string): Promise<void> => {
    if (folder === '.' || await rmdir(join(root, name, folder)).then(() => false, () => true)) return
    await removeEmpty(name, dirname(folder))
  }
  /** Goes on where a save of this one was stopped. */
  const goOn = async (name: string) => {
    const text = await readFile(savingOf(name), 'utf8').catch(() => null)
    if (text === null) return
    const { from, to } = readOr(SAVE, text, { from: null, to: null })
    if (await newest(name) !== to) return rm(savingOf(name), { force: true })
    try {
      await follow(name, await bring({ name, from, to }))
    } catch (error) {
      isHalf(name, error)
    }
  }
  const isHalf = (name: string, error: unknown) => {
    const problem = `The last save of "${name}" is not in its folder yet: ${(error as Error).message}`
    if (halves.get(name) !== problem) console.error(problem)
    halves = new Map([...halves, [name, problem]])
  }
  const goOnWithAll = async () => {
    for (const note of await readdir(join(root, '.git'))) if (note.startsWith(SAVING) && isDashboard(note.slice(SAVING.length))) await goOn(note.slice(SAVING.length))
  }
  /** Before we start any git here, a lock is of one that was stopped with the Aplat before, unless a git is at work here now. Then it can go by itself. */
  const dropLocks = async () => {
    const locks = async () => (await readdir(join(root, '.git'), { recursive: true }).catch(() => [])).filter((one) => one.endsWith('.lock')).map((one) => join(root, '.git', one))
    const end = performance.now() + MOST_FOR_GIT
    while ((await locks()).length && await isGitIn(root)) {
      if (performance.now() > end) return
      await wait(200)
    }
    for (const lock of await locks()) await rm(lock, { force: true })
  }

  const make = async () => {
    await mkdir(root, { recursive: true })
    if (!await lstat(join(root, '.git')).catch(() => null)) await run(['init', '-q', root])
    await dropLocks()
    if (!await git('rev-parse', '-q', '--verify', 'HEAD').catch(() => '')) await git('commit', '-q', '--allow-empty', '-m', 'Start')
    const refsIn = async (start: string) => new Map((await git('for-each-ref', '--format=%(refname) %(objectname)', start)).split('\n').filter(Boolean).map((line) => line.slice(start.length).split(' ') as [string, string]))
    kept = await refsIn(KEPT)
    worked = await refsIn(WORKED)
    await goOnWithAll()
  }

  /** Where a file really is, or null when that is not in the folder of its dashboard. */
  const find = async (name: string, path: string) => {
    if (!isDashboard(name) || path.split('/').some((part) => part.startsWith('.'))) return null
    const folder = join(await realpath(root), name)
    const real = await realpath(join(folder, path)).catch(() => null)
    return real?.startsWith(folder + sep) && (await stat(real)).isFile() ? real : null
  }

  /** A file of the newest version, null when there is none. */
  const newestFile = async (name: string, path: string): Promise<Buffer | null> => {
    // Else a page could be made of two versions.
    if (halves.has(name)) return fileAt('HEAD')(name, path)
    const file = await find(name, path)
    return file ? readFile(file) : null
  }
  const fileAt = (version: string) => async (name: string, path: string) => {
    await ready
    return !isDashboard(name) || path.split('/').some((part) => part.startsWith('.')) ? null : runRaw([...here, 'cat-file', 'blob', `${version}:${name}/${path}`]).catch(() => null)
  }
  /** The same of the version that this screen shows. */
  const fileOn = (screen: string) => async (name: string, path: string) => {
    await ready
    const version = versionOn(keptBy(screen, name))
    return (version ? fileAt(version) : newestFile)(name, path)
  }
  const reader = (file: typeof newestFile) => ({
    read: (name: string) => readWith(name, file),
    /** What a person chose and added is not of a version: an older page that hangs on the wall has it as it is now. */
    file: async (name: string, path: string) => (isDashboard(name) ? typed(path, await (isOwn(path) ? newestFile : file)(name, path)) : null),
  })
  const readWith = async (name: string, file: typeof newestFile): Promise<Dashboard> => {
    const text = await aboutOf(name, file)
    if (!await file(name, 'index.html')) throw new Error(`The dashboard "${name}" has no index.html.`)
    return readPackage(text)
  }
  const read = (name: string) => readWith(name, newestFile)

  const versions = async (name: string, ...most: string[]): Promise<(Version & Whence)[]> =>
    (await git('log', '--format=%x1e%H%x09%cI%x09%s%n%b', ...most, '--', name)).split('\x1e').slice(1).map((one) => {
      const [first, why = ''] = one.split('\n')
      const [version, at, ...text] = first.split('\t')
      return { version, at, text: text.join('\t'), ...whyOf(why) }
    })
  const newest = async (name: string) => (await versions(name, '-1'))[0]?.version ?? null
  const isChanged = async (name: string) => await git('status', '--porcelain', '--', name) !== ''

  const known = async (name: string) => {
    if (!isDashboard(name)) throw new Error('The name of a dashboard may only have small letters, digits and dashes, at most 32.')
    await ready
  }
  /** What someone changed in the folder by hand becomes a version of its own, so that no save can lose it. */
  const keepChanges = async (name: string) => {
    if (!await isChanged(name)) return
    if (halves.has(name)) await goOn(name)
    if (halves.has(name)) throw new Error(halves.get(name))
    await git('add', '-A', '--', name)
    if (!await isChanged(name)) return
    await git('commit', '-q', '-m', `Changed ${name} by hand`, '--', name)
  }
  const refuseLinks = async (name: string) => {
    const folder = join(root, name)
    const self = await lstat(folder).catch(() => null)
    const all = self?.isDirectory() ? await readdir(folder, { recursive: true, withFileTypes: true }) : []
    if ([self, ...all].some((one) => one?.isSymbolicLink())) throw new Error(`There is a link in the folder of "${name}". Replace it with the file itself.`)
  }

  const keep = async (key: string, version: string) => {
    await git('update-ref', KEPT + key, version)
    kept = new Map([...kept, [key, version]])
  }
  const letGo = async (key: string) => {
    if (!kept.has(key)) return false
    await git('update-ref', '-d', KEPT + key)
    kept = new Map([...kept].filter(([one]) => one !== key))
    return true
  }

  /** Another version that drew something, first of all on this screen. */
  const olderThan = (name: string, screen: string, version: string) => {
    const own = worked.get(keptBy(screen, name))
    return own === version ? null : own ?? [...worked].find(([key, one]) => key.startsWith(keptBy('', name)) && one !== version)?.[1] ?? null
  }

  const ready = make()
  ready.catch(() => {})

  /** Where the files are from that it has now: its place in `all`, the newest first. Going back leads to where that version was from. */
  const cameIn = (all: Awaited<ReturnType<typeof versions>>) => {
    let at = 0
    while (all[at] && !all[at].from) at = all[at].back ? all.findIndex(({ version }) => version === all[at].back) : at + 1
    return at in all ? at : all.at(-1)?.by === OTHERS ? all.length - 1 : -1
  }
  /**
   * Before there was a folder for them the pictures of a person were anywhere. In a dashboard from before packages those that any version of its choices names
   * are theirs. When it becomes a package they go to that folder, and after that nobody has to look for them.
   */
  const oldPictures = async (name: string): Promise<string[]> => {
    const now = await filesAt('HEAD', name)
    if (!now.has(OLD_ABOUT) || await fileAt('HEAD')(name, ABOUT).then((text) => text && isPackage(text.toString()))) return []
    const all = (await git('log', '--format=%H', '--', `${name}/${CHOSEN}`)).split('\n').filter(Boolean)
    const named = (await Promise.all(all.map(async (version) => chosenIn((await fileAt(version)(name, CHOSEN))?.toString())))).flatMap((chosen) => Object.values(chosen).flat())
    return [...new Set(named)].filter((path): path is string => typeof path === 'string' && isPicture(path) && !isOwn(path) && now.has(path))
  }
  const exceptOwn = (name: string, pictures: readonly string[]) => [CHOSEN, OWN.slice(0, -1), ...pictures].map((path) => `:(exclude,literal)${name}/${path}`)
  /** Those pictures in the folder of the person, each under a name that nobody has there, and the choices that name them. */
  const movedOld = async (name: string, given: Changes): Promise<Wanted> => {
    const [now, pictures] = [await filesAt('HEAD', name), await oldPictures(name)]
    const places = pictures.reduce<ReadonlyMap<string, string>>((all, path) => {
      const [end, isFree] = [extname(path), (place: string) => ![...all.values()].includes(place) && [undefined, now.get(path)!.oid].includes(now.get(place)?.oid)]
      const names = [`${OWN}${path}`, ...Array.from({ length: pictures.length + now.size }, (_, i) => `${OWN}${path.slice(0, -end.length)}-${i + 2}${end}`)]
      return new Map([...all, [path, names.find(isFree)!]])
    }, new Map())
    if (!places.size) return new Map()
    const chosen = Object.entries(chosenIn((given.get(CHOSEN) ?? await newestFile(name, CHOSEN))?.toString())).map(([choice, value]) => [choice, Array.isArray(value) ? value.map((one) => places.get(one) ?? one) : value])
    return new Map<string, Buffer | Kept | null>([...[...places].flatMap(([path, place]) => [[path, null], [place, now.get(path)!]] as const), [CHOSEN, Buffer.from(`${JSON.stringify(Object.fromEntries(chosen), null, 2)}\n`)]])
  }

  /** Makes a commit out of the newest version and what is wanted, that is nowhere yet. Null when that is the same. */
  const prepare = async (name: string, wanted: Wanted, lines: readonly string[]): Promise<string | null> => {
    const now = await filesAt('HEAD', name)
    const after = [...new Set([...[...now.keys()].filter((path) => wanted.get(path) !== null), ...[...wanted].flatMap(([path, one]) => (one ? [path] : []))])]
    const known = new Set(after.map((path) => path.toLowerCase()))
    if (known.size !== after.length || after.some((path) => path.split('/').some((_, i, parts) => i > 0 && known.has(parts.slice(0, i).join('/').toLowerCase())))) throw new Error('Two files have the same name. Capitals make no difference.')
    const message = Buffer.from(lines.join('\n\n'))
    const parts = [...wanted].filter(([path, one]) => one || now.has(path)).toSorted(([, a], [, b]) => Number(a !== null) - Number(b !== null)).flatMap(([path, one]) => (!one ? [`D ${name}/${path}\n`]
      : Buffer.isBuffer(one) ? [`M 100644 inline ${name}/${path}\ndata ${one.length}\n`, one, '\n'] : [`M ${one.mode} ${one.oid} ${name}/${path}\n`]))
    const stream = [`commit ${NEXT}\ncommitter Screen server <screens@localhost> now\ndata ${message.length}\n`, message, `\nfrom ${await git('rev-parse', 'HEAD')}\n`, ...parts, '\ndone\n']
    await gitWith(Buffer.concat(stream.map((one) => Buffer.from(one))), 'fast-import', '--quiet', '--force', '--done', '--date-format=now')
    const [commit, tree, before] = (await git('rev-parse', NEXT, `${NEXT}^{tree}`, 'HEAD^{tree}')).split('\n')
    return tree === before ? null : commit
  }

  /** All or nothing: a dashboard that cannot be shown is never saved, and when it is there the folder follows. */
  const change = (name: string, base: unknown, text: string, { asked = null, by = null, reply = null, keepFor = [], from = null, back = null, hasOthers = false }: Why & { back?: string | null }, want: () => Promise<Wanted>) => inTurn(async () => {
    await known(name)
    await keepChanges(name)
    const before = await newest(name)
    if (before !== null && !await lstat(join(root, name)).catch(() => null)) throw new Error(`"${name}" was deleted. Give a new dashboard another name.`)
    if (before !== base) throw new Outdated(`"${name}" was changed after the version that you started from. Look at the newest version first.`)
    await refuseLinks(name)
    const why = { asked, by, ...(reply && { reply }), ...(from && { from }), ...(back && { back }), ...(hasOthers && { hasOthers }) }
    const next = await prepare(name, await want(), [text, ...(Object.values(why).some(Boolean) ? [JSON.stringify(why)] : [])])
    await readWith(name, fileAt(next ?? 'HEAD'))
    const wanted = keepFor.map((screen) => keptBy(screen, name))
    const first = before === null ? [] : wanted.filter((key) => !kept.has(key) && !failing.has(key))
    try {
      for (const key of first) await keep(key, before!)
      if (next) {
        const steps = await bring({ name, from: before, to: next })
        await writeFile(savingOf(name), JSON.stringify({ name, from: before, to: next }), { flush: true })
        await git('update-ref', 'HEAD', next)
        await follow(name, steps).catch((error) => isHalf(name, error))
      }
    } catch (error) {
      for (const key of first) await letGo(key).catch(() => {})
      for (const one of [savingOf(name), comingOf(name)]) await rm(one, { recursive: true, force: true }).catch(() => {})
      throw error
    }
    for (const key of kept.keys()) if (key.startsWith(keptBy('', name)) && (!keepFor.length || failing.has(key))) await letGo(key)
    return next ?? before as string
  })

  return {
    ready,
    read,
    /** Its newest version, null when it was never saved. */
    newest: async (name: string) => { await ready; return newest(name) },
    /** What a person chose and added. It stays whatever version of the package is there. */
    ownOf: (name: string) => inTurn(async () => { await known(name); return [...[...(await filesAt('HEAD', name)).keys()].filter(isOwn), ...await oldPictures(name)] }),
    /** Pictures where the app put those of a person before there was a folder for them, when one can choose pictures. Only those that did not come with the package. */
    photosIn: (name: string) => inTurn(async () => {
      await known(name)
      const [now, own, all, { choices }] = [await filesAt('HEAD', name), await oldPictures(name), await versions(name), await read(name)]
      const came = all[cameIn(all)]
      const theirs = came ? await filesAt(came.version, name) : new Map<string, Kept>()
      return !Object.values(choices).some((one) => 'files' in one) ? [] : [...now].filter(([path, { oid }]) => path.startsWith(OLD_PICTURES) && isPicture(path) && !own.includes(path) && theirs.get(path)?.oid !== oid).map(([path]) => path)
    }),
    /** What to save so that it has exactly these files of a package. What the person chose and added is not named, so it stays. */
    changesTo: (name: string, files: ReadonlyMap<string, Buffer>): Promise<Changes> => inTurn(async () => {
      await known(name)
      await keepChanges(name)
      const stays = [OLD_ABOUT, OLD_SAMPLES, ...await oldPictures(name)]
      return new Map<string, Buffer | null>([...[...(await filesAt('HEAD', name)).keys()].filter((path) => !files.has(path) && !isOwn(path) && (!files.has(ABOUT) || !stays.includes(path))).map((path) => [path, null] as const), ...files])
    }),
    /** Whether any version of it says that something from someone else came in. */
    hasOthers: async (name: string) => { await ready; return (await versions(name)).some(({ by, from, hasOthers }) => by === OTHERS || from || hasOthers) },
    /** A file for the page itself, null when there is none. */
    file: async (name: string, path: string) => typed(path, await newestFile(name, path)),
    /** The same as this screen shows it. */
    on: (screen: string) => reader(fileOn(screen)),
    /** The same of an older version. */
    at: (version: string) => reader(fileAt(version)),
    /** The older version that this screen still shows, null when it shows the newest. */
    keptOn: (name: string, screen: string) => versionOn(keptBy(screen, name)) ?? null,
    /** Whether this screen still shows an older version. */
    isBehind: (name: string, screen: string) => versionOn(keptBy(screen, name)) !== undefined,
    /** The version that this screen shows, or the newest one. Null when it was never saved. */
    versionOn: async (name: string, screen: string | null) => (screen && versionOn(keptBy(screen, name))) ?? newest(name),
    /** All its versions, the newest first. */
    idsOf: async (name: string) => { await known(name); return (await git('log', '--format=%H', '--', name)).split('\n').filter(Boolean) },
    /** From now on this screen shows the newest version. Whether it did not before, or that one did not work. */
    reveal: (name: string, screen: string) => inTurn(async () => await letGo(keptBy(screen, name)) || failing.has(keptBy(screen, name))),
    /** The version that this screen gets when it opens the dashboard now, and whether that is instead of one that does not work. */
    opens: (name: string, screen: string) => inTurn(async () => {
      await known(name)
      const key = keptBy(screen, name)
      if (!versionOn(key)) await keepChanges(name)
      return { version: versionOn(key) ?? await newest(name), isInstead: !!failing.get(key) }
    }),
    hasOlder: (name: string, screen: string, version: string) => olderThan(name, screen, version) !== null,
    /** Remembers that this version drew something on this screen. */
    works: (name: string, screen: string, version: string) => inTurn(async () => {
      const key = keptBy(screen, name)
      if (worked.get(key) === version) return
      worked = new Map([...worked, [key, version]])
      await git('update-ref', WORKED + key, version)
    }),
    /** From now on this screen gets the last version that worked, until `tryAgain`, and also the next save. Whether there is one. */
    fails: (name: string, screen: string, version: string) => {
      const older = olderThan(name, screen, version)
      failing = new Map([...failing, [keptBy(screen, name), older]])
      return older !== null
    },
    tryAgain: (name: string, screen: string) => { failing = new Map([...failing].filter(([key]) => key !== keptBy(screen, name))) },
    /** Another text after any change of a file. */
    marksOf: async (name: string) => {
      const folder = join(root, name)
      const paths = await readdir(folder, { recursive: true }).catch(() => [])
      return (await Promise.all(paths.toSorted().map((path) => stat(join(folder, path)).then(({ mtimeMs, size }) => `${path} ${mtimeMs} ${size}`, () => path)))).join('\n')
    },
    /** All files of the newest version. */
    open: (name: string) => inTurn(async () => {
      await known(name)
      await keepChanges(name)
      const version = await newest(name)
      if (!version) throw new Error(`There is no dashboard "${name}".`)
      const paths = (await git('ls-files', '-z', '--', name)).split('\0').filter(Boolean).map((path) => path.slice(name.length + 1))
      return { version, files: new Map(await Promise.all(paths.map(async (path) => [path, await newestFile(name, path)] as const))) }
    }),
    list: () => inTurn(async (): Promise<Listed[]> => {
      await ready
      const folders = (await readdir(root, { withFileTypes: true })).filter((one) => one.isDirectory() && isDashboard(one.name))
      return Promise.all(folders.map(async ({ name: id }) => {
        const version = await newest(id).catch(() => null)
        return read(id).then((dashboard) => ({ id, version, dashboard, problem: null }), ({ message }) => ({ id, version, dashboard: null, problem: message }))
      }))
    }),
    /** All dashboards with all their versions and our marks, for `openBundle`. What someone changed by hand is in it. */
    bundle: () => inTurn(async () => {
      await ready
      for (const { name } of await readdir(root, { withFileTypes: true })) if (isDashboard(name)) await keepChanges(name)
      const child = spawn('git', [...OWN_WAY, ...here, 'bundle', 'create', '-q', '-', 'HEAD', `--glob=${KEPT}`, `--glob=${WORKED}`], { env: withoutGit(), stdio: ['ignore', 'pipe', 'ignore'] })
      return Object.assign(child.stdout, { isWhole: once(child, 'close').then(([code]) => code === 0, () => false) })
    }),
    /** Its versions stay, so it can be put back. No other dashboard gets its name, because that has rights and marks of its own. */
    remove: (name: string, on: readonly Lost[] = []) => inTurn(async () => {
      await known(name)
      await keepChanges(name)
      const { name: called } = await read(name).catch(() => ({ name }))
      await git('rm', '-rqf', '--', name)
      await git('commit', '-q', '-m', `${DELETED}${called}`, '-m', JSON.stringify({ on }), '--', name)
      await rm(join(root, name), { recursive: true, force: true })
      for (const key of kept.keys()) if (key.startsWith(keptBy('', name))) await letGo(key)
    }),
    /** Resolves with what it was on. */
    putBack: (name: string) => inTurn(async () => {
      await known(name)
      const [last] = await versions(name, '-1')
      if (!last?.text.startsWith(DELETED)) throw new Error(`"${name}" was not deleted.`)
      await git('restore', `--source=${last.version}^`, '--staged', '--worktree', '--', name)
      await git('commit', '-q', '-m', `Put ${name} back`, '--', name)
      return lostIn(await git('log', '-1', '--format=%b', last.version))
    }),
    /** Those that can be put back, the last one first. */
    deleted: () => inTurn(async () => {
      await ready
      const all = (await git('log', '--diff-filter=D', '--format=%x1e%cI%x09%s%n%b', '--name-only', '--', `:(glob)*/${ABOUT}`, `:(glob)*/${OLD_ABOUT}`)).split('\x1e').slice(1).flatMap((one) => {
        const [first, ...more] = one.split('\n').filter(Boolean)
        const [paths, [on]] = [more.filter((line) => !line.startsWith('{')), more.filter((line) => line.startsWith('{'))]
        const [at, text] = first.split('\t')
        return text.startsWith(DELETED) ? paths.map((path) => ({ id: dirname(path), at, name: text.slice(DELETED.length), on: lostIn(on) })) : []
      })
      const isGone = await Promise.all(all.map(async ({ id }, i) => all.findIndex((one) => one.id === id) === i && await lstat(join(root, id)).then(() => false, () => true)))
      return all.filter((_, i) => isGone[i])
    }),
    /** The newest first. */
    versions: (name: string) => inTurn(async () => {
      await known(name)
      await keepChanges(name)
      return (await versions(name)).map(({ from, back, hasOthers, ...one }) => one)
    }),
    /**
     * The repository whose files this dashboard has, and whether somebody changed them since. `usual` is for one that was taken before versions said where
     * they came from. What a person chose and added does not count. It only reads, also what somebody changed in the folder.
     */
    takenFrom: (name: string, usual: Origin | null) => inTurn(async () => {
      await known(name)
      const all = await versions(name)
      const came = all[cameIn(all)] ?? all.at(-1)
      const origin = came?.from ?? usual
      if (!origin || !came) return null
      const but = exceptOwn(name, await oldPictures(name))
      const changed = [await git('diff', '--name-only', came.version, '--', name, ...but), await git('ls-files', '--others', '--', name, ...but)]
      return { origin, isChanged: changed.some(Boolean) }
    }),
    /** Only the repository, for the list. `version` is the newest, when that is known. */
    originOf: (name: string, version: string | null = null) => inTurn(async (): Promise<Origin | null> => {
      await known(name)
      const last = version ?? await newest(name)
      const before = origins.get(name)
      if (!last || before?.version === last) return before?.origin ?? null
      const all = await versions(name)
      const origin = all[cameIn(all)]?.from ?? null
      origins = new Map([...origins, [name, { version: last, origin }]])
      return origin
    }),
    /** Who made its first version, as they called themselves. Null for a person. */
    begunBy: (name: string) => inTurn(async () => {
      await known(name)
      if (!begun.has(name)) begun = new Map([...begun, [name, (await versions(name)).at(-1)?.by ?? null]])
      return begun.get(name)!
    }),
    /** `base` is the version that the changes were made on, null for a new dashboard. Resolves with the new version. */
    save: (name: string, base: unknown, changes: Changes, why: Why = {}) => change(name, base, `Saved ${name}`, why, async () => {
      const now = await filesAt('HEAD', name)
      for (const [path, bytes] of changes) if (!bytes && !now.has(path)) throw new Error(`There is no file "${path}" to delete.`)
      if (!isPackage(String(changes.get(ABOUT) ?? await newestFile(name, ABOUT)))) return changes
      if (changes.get(OLD_ABOUT)) throw new Error(`"${name}" has a ${ABOUT}, so write that and no ${OLD_ABOUT}.`)
      if (!now.has(OLD_ABOUT)) return changes
      // Two that say what it is would be two truths. The versions before keep the old one.
      const moved = await movedOld(name, changes)
      return new Map([[OLD_ABOUT, null], [OLD_SAMPLES, null], ...moved, ...[...changes].filter(([path]) => path !== CHOSEN || !moved.has(CHOSEN))])
    }),
    /** Saves the page of an old version again, so that this can be undone too. What the person chose and added stays as it is. */
    goBack: async (name: string, base: unknown, to: unknown, why: Why = {}) => change(name, base, `Back to an older version of ${name}`, { ...why, back: String(to) }, async () => {
      if (!(await versions(name)).some(({ version }) => version === to)) throw new Error(`"${name}" does not have this version.`)
      const [now, then, pictures] = [await filesAt('HEAD', name), await filesAt(String(to), name), await oldPictures(name)]
      const isTheirs = (path: string) => !isOwn(path) && !pictures.includes(path)
      return new Map<string, Kept | null>([...[...now.keys()].filter((path) => isTheirs(path) && !then.has(path)).map((path) => [path, null] as const), ...[...then].filter(([path]) => isTheirs(path))])
    }),
  }
}
export type Store = ReturnType<typeof openStore>
