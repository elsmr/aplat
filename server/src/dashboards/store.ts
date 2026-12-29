import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, sep } from 'node:path'
import { promisify } from 'node:util'
import { ABOUT, CHOSEN, OLD_ABOUT, OWN, fromOld, isDashboard, isOwn, isPackage, picturesIn, readPackage } from './dashboard.ts'
import type { Changes, Dashboard } from './dashboard.ts'
import type { Origin } from '../api.ts'
import type { Lost } from '../screens/round.ts'

export const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
}
export const typed = (path: string, bytes: Buffer | null) => bytes && { type: TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', bytes }
/** Nothing that the owner has set for their own work may stop a save or ask a question. */
const OWN_WAY = Object.entries({
  'user.name': 'Screen server', 'user.email': 'screens@localhost', 'commit.gpgSign': 'false', 'core.hooksPath': '/dev/null', 'core.excludesFile': '/dev/null', 'core.autocrlf': 'false', 'core.fsmonitor': 'false', 'init.defaultBranch': 'main',
}).flatMap(([name, value]) => ['-c', `${name}=${value}`])

/** `asked` is what someone wanted, in their words, `by` is the agent that did it, and `reply` what that says about it. */
export type Version = { version: string, at: string, text: string, asked: string | null, by: string | null, reply: string | null }
/** The screens in `keepFor` go on with the version before, until `reveal`. All others show the newest. */
export type Why = { asked?: string | null, by?: string | null, reply?: string | null, keepFor?: readonly string[], /** It is exactly what this repository has. */ from?: Origin | null }
/** Where the files of a version came from: a repository, or the older version that somebody went back to. */
type Whence = { from?: Origin, back?: string }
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
/** Where the app put the pictures of a person before they had a folder of their own. */
const OLD_PICTURES = 'photos/'
const isPicture = (path: string) => /^image\//.test(TYPES[extname(path).toLowerCase()] ?? '')
/** A lock of git that is older than this has nobody any more: the power went, or git was stopped. */
const LEFT_BEHIND = 10_000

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
const runRaw = async (args: readonly string[], env: NodeJS.ProcessEnv = withoutGit()): Promise<Buffer> => {
  try {
    return (await promisify(execFile)('git', [...OWN_WAY, ...args], { env, maxBuffer: 50_000_000, encoding: 'buffer' })).stdout
  } catch (error) {
    const { code, stderr } = error as { code: unknown, stderr?: Buffer }
    throw new Error(code === 'ENOENT' ? 'Git is not installed on this computer.' : `Git could not do this: ${stderr?.toString().trim()}`)
  }
}
const run = async (args: readonly string[], env?: NodeJS.ProcessEnv) => (await runRaw(args, env)).toString().trim()

/** The second line of a commit, null for one without. */
const whyOf = (line: string): Pick<Version, 'asked' | 'by' | 'reply'> & Whence => {
  try {
    const { asked = null, by = null, reply = null, from, back } = JSON.parse(line)
    return { asked, by, reply, ...(from && { from }), ...(back && { back }) }
  } catch {
    return { asked: null, by: null, reply: null }
  }
}
/** The start of the commit that takes one away, with its name behind it. The second line says which screens had it. */
const DELETED = 'Deleted '
const lostIn = (line = ''): readonly Lost[] => {
  try {
    return JSON.parse(line).on ?? []
  } catch {
    return []
  }
}
const KEPT = 'refs/shown/'
const WORKED = 'refs/worked/'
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
  /** For each dashboard and screen the version that it keeps while there are newer ones. In git too, for after a restart. */
  let kept: ReadonlyMap<string, string> = new Map()
  /** The last version of each that drew something. In git too. */
  let worked: ReadonlyMap<string, string> = new Map()
  /** Where the version that should be shown does not work, with the one that is shown instead, null without one. */
  let failing: ReadonlyMap<string, string | null> = new Map()
  /** Who made the first version of each. */
  let begun: ReadonlyMap<string, string | null> = new Map()
  const versionOn = (key: string) => failing.get(key) ?? kept.get(key)

  /** Says which dashboard is being saved, and what it was before. When it is there at a start, that save was cut short. */
  const saving = join(root, '.git', 'aplat-saving')
  const locks = async () => (await readdir(join(root, '.git'), { recursive: true }).catch(() => [])).filter((path) => path.endsWith('.lock')).map((path) => join(root, '.git', path))
  const openLocks = async () => {
    for (const lock of await locks()) {
      while (await stat(lock).then(({ mtimeMs }) => Math.abs(Date.now() - mtimeMs) < LEFT_BEHIND, () => false)) await wait(200)
      await rm(lock, { force: true })
    }
  }
  /** Half a save is no change of the person. It is kept as a version, so that nothing is lost, and what was there before is back. */
  const undoHalf = async () => {
    const text = await readFile(saving, 'utf8').catch(() => null)
    if (text === null) return
    const { name, base = null } = (() => { try { return Object(JSON.parse(text)) } catch { return {} } })()
    if (isDashboard(name) && await isChanged(name)) {
      if (base === null) {
        await git('reset', '-q', '--', name)
        await git('clean', '-fdxq', '--', name)
      } else {
        await git('add', '-A', '--', name)
        await git('commit', '-q', '-m', `Half of a save of ${name}, that was cut short`, '--', name)
        await git('restore', `--source=${base}`, '--staged', '--worktree', '--', name)
        await git('commit', '-q', '-m', `Back to ${name} from before that`, '-m', JSON.stringify({ back: base }), '--', name)
      }
    }
    await rm(saving, { force: true })
  }

  const make = async () => {
    await mkdir(root, { recursive: true })
    if (!await lstat(join(root, '.git')).catch(() => null)) await run(['init', '-q', root])
    await openLocks()
    await undoHalf()
    if (!await git('rev-parse', '-q', '--verify', 'HEAD').catch(() => '')) await git('commit', '-q', '--allow-empty', '-m', 'Start')
    const refsIn = async (start: string) => new Map((await git('for-each-ref', '--format=%(refname) %(objectname)', start)).split('\n').filter(Boolean).map((line) => line.slice(start.length).split(' ') as [string, string]))
    kept = await refsIn(KEPT)
    worked = await refsIn(WORKED)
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
    file: async (name: string, path: string) => (isDashboard(name) ? typed(path, await file(name, path)) : null),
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
    await git('add', '-A', '--', name)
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
  const contentsOf = async (...of: readonly string[]) => new Map((await git(...of)).split('\0').filter(Boolean).map((line) => [line.slice(line.indexOf('\t') + 1), line.match(/[0-9a-f]{40}/)![0]]))
  /**
   * The files that a person added. Before there was a folder for them they were in `photos/`, or somewhere else when an agent put them there: all pictures
   * there are theirs, except those that came with the package and are still the same.
   */
  const ownIn = async (name: string, all: Awaited<ReturnType<typeof versions>>): Promise<string[]> => {
    const within = (path: string) => path.slice(name.length + 1)
    const now = await contentsOf('ls-files', '-s', '-z', '--', name)
    const own = [...now.keys()].filter((path) => isOwn(within(path)))
    const { choices } = await read(name).catch(() => ({ choices: {} }))
    const pictures = [...now.keys()].filter((path) => isPicture(path) && !isOwn(within(path)))
    if (!pictures.length || !Object.values(choices).some((one) => 'files' in one)) return own.map(within)
    const chosen = picturesIn(choices, await newestFile(name, CHOSEN).then((text) => JSON.parse(String(text ?? '{}'))).catch(() => ({})))
    const came = all[cameIn(all)]
    const theirs = came ? await contentsOf('ls-tree', '-r', '-z', came.version, '--', name) : new Map()
    return [...own, ...pictures.filter((path) => theirs.get(path) !== now.get(path) && (within(path).startsWith(OLD_PICTURES) || chosen.includes(within(path))))].map(within)
  }
  const exceptOwn = (name: string, own: readonly string[]) => [CHOSEN, OWN.slice(0, -1), ...own.filter((path) => !isOwn(path))].map((path) => `:(exclude,literal)${name}/${path}`)

  /** All or nothing: a dashboard that cannot be shown is never saved. */
  const change = (name: string, base: unknown, text: string, { asked = null, by = null, reply = null, keepFor = [], from = null, back = null }: Why & { back?: string | null }, work: () => Promise<unknown>) => inTurn(async () => {
    await known(name)
    await keepChanges(name)
    const before = await newest(name)
    if (before !== null && !await lstat(join(root, name)).catch(() => null)) throw new Error(`"${name}" was deleted. Give a new dashboard another name.`)
    if (before !== base) throw new Outdated(`"${name}" was changed after the version that you started from. Look at the newest version first.`)
    const wanted = keepFor.map((screen) => keptBy(screen, name))
    const first = before === null ? [] : wanted.filter((key) => !kept.has(key) && !failing.has(key))
    try {
      for (const key of first) await keep(key, before!)
      await writeFile(saving, JSON.stringify({ name, base: before }), { flush: true })
      await work()
      await read(name)
      if (await isChanged(name)) await git('commit', '-q', '-m', text, ...(asked || by || from || back ? ['-m', JSON.stringify({ asked, by, ...(reply && { reply }), ...(from && { from }), ...(back && { back }) })] : []), '--', name)
      for (const key of kept.keys()) if (key.startsWith(keptBy('', name)) && (!keepFor.length || failing.has(key))) await letGo(key)
    } catch (error) {
      for (const key of first) await letGo(key)
      await git('reset', '-q', '--', name)
      await git('clean', '-fdq', '--', name)
      if (before) await git('checkout', '-q', 'HEAD', '--', name)
      await rm(saving, { force: true })
      throw error
    }
    await rm(saving, { force: true })
    return await newest(name) as string
  })

  return {
    ready,
    read,
    /** Its newest version, null when it was never saved. */
    newest: async (name: string) => { await ready; return newest(name) },
    /** What a person chose and added. It stays whatever version of the package is there. */
    ownOf: (name: string) => inTurn(async () => { await known(name); return ownIn(name, await versions(name)) }),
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
    /** Older versions that screens still show, or come back to. */
    keptOf: (name: string) => [...kept, ...worked].filter(([key]) => key.startsWith(keptBy('', name))).map(([, version]) => version),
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
      return (await versions(name)).map(({ from, back, ...one }) => one)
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
      const but = exceptOwn(name, await ownIn(name, all))
      const changed = [await git('diff', '--name-only', came.version, '--', name, ...but), await git('ls-files', '--others', '--', name, ...but)]
      return { origin, isChanged: changed.some(Boolean) }
    }),
    /** Who made its first version, as they called themselves. Null for a person. */
    begunBy: (name: string) => inTurn(async () => {
      await known(name)
      if (!begun.has(name)) begun = new Map([...begun, [name, (await versions(name)).at(-1)?.by ?? null]])
      return begun.get(name)!
    }),
    /** `base` is the version that the changes were made on, null for a new dashboard. Resolves with the new version. */
    save: (name: string, base: unknown, changes: Changes, why: Why = {}) => change(name, base, `Saved ${name}`, why, async () => {
      await refuseLinks(name)
      const isNew = isPackage(String(changes.get(ABOUT) ?? await newestFile(name, ABOUT)))
      if (isNew && changes.get(OLD_ABOUT)) throw new Error(`"${name}" has a ${ABOUT}, so write that and no ${OLD_ABOUT}.`)
      for (const [path, bytes] of changes) {
        const file = join(root, name, path)
        if (!bytes && !await find(name, path)) throw new Error(`There is no file "${path}" to delete.`)
        await rm(file, { force: true })
        if (!bytes) continue
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, bytes, { flag: 'wx' })
      }
      await git('add', '-A', '-f', '--', ...[...changes.keys()].map((path) => `${name}/${path}`))
      // Both would be two truths. The versions before keep it.
      if (isNew && await newestFile(name, OLD_ABOUT)) await git('rm', '-qf', '--ignore-unmatch', '--', `${name}/${OLD_ABOUT}`, ...(changes.has(OLD_SAMPLES) ? [] : [`${name}/${OLD_SAMPLES}`]))
    }),
    /** Saves the page of an old version again, so that this can be undone too. What the person chose and added stays as it is. */
    goBack: async (name: string, base: unknown, to: unknown, why: Why = {}) => change(name, base, `Back to an older version of ${name}`, { ...why, back: String(to) }, async () => {
      const all = await versions(name)
      if (!all.some(({ version }) => version === to)) throw new Error(`"${name}" does not have this version.`)
      await git('restore', `--source=${to}`, '--staged', '--worktree', '--', name, ...exceptOwn(name, await ownIn(name, all)))
    }),
  }
}
export type Store = ReturnType<typeof openStore>
