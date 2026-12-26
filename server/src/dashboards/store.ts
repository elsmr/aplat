import { execFile } from 'node:child_process'
import { lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, sep } from 'node:path'
import { promisify } from 'node:util'
import { isDashboard, readDashboard } from './dashboard.ts'
import type { Changes, Dashboard } from './dashboard.ts'

export const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
}
/** Nothing that the owner has set for their own work may stop a save or ask a question. */
const OWN_WAY = Object.entries({
  'user.name': 'Screen server', 'user.email': 'screens@localhost', 'commit.gpgSign': 'false', 'core.hooksPath': '/dev/null', 'core.excludesFile': '/dev/null', 'core.autocrlf': 'false', 'core.fsmonitor': 'false', 'init.defaultBranch': 'main',
}).flatMap(([name, value]) => ['-c', `${name}=${value}`])

/** `asked` is what someone wanted, in their words, and `by` is the agent that did it. */
export type Version = { version: string, at: string, text: string, asked: string | null, by: string | null }
/** `isHidden`: screens that show this dashboard keep the version that they have, until `reveal`. */
export type Why = { asked?: string | null, by?: string | null, isHidden?: boolean }
/** `version` is null while it was never saved. `shown` is what screens show. `problem` says why it cannot be shown. */
export type Listed = { id: string, version: string | null, shown: string | null } & ({ dashboard: Dashboard, problem: null } | { dashboard: null, problem: string })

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

const runRaw = async (args: readonly string[]): Promise<Buffer> => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  try {
    return (await promisify(execFile)('git', [...OWN_WAY, ...args], { env, maxBuffer: 50_000_000, encoding: 'buffer' })).stdout
  } catch (error) {
    const { code, stderr } = error as { code: unknown, stderr?: Buffer }
    throw new Error(code === 'ENOENT' ? 'Git is not installed on this computer.' : `Git could not do this: ${stderr?.toString().trim()}`)
  }
}
const run = async (args: readonly string[]) => (await runRaw(args)).toString().trim()

/** The second line of a commit, null for one without. */
const whyOf = (line: string): Pick<Version, 'asked' | 'by'> => {
  try {
    const { asked = null, by = null } = JSON.parse(line)
    return { asked, by }
  } catch {
    return { asked: null, by: null }
  }
}
const HIDDEN = 'refs/shown/'

/** All dashboards: a folder for each, in one git repository. Every save is a commit. */
export const openStore = (root: string) => {
  const inTurn = oneAtATime()
  const here = [`--git-dir=${join(root, '.git')}`, `--work-tree=${root}`, '-C', root]
  const git = (...args: string[]) => run([...here, ...args])
  /** For each dashboard with newer versions that nobody showed yet, the one that screens keep. In git too, for after a restart. */
  let kept: ReadonlyMap<string, string> = new Map()

  const make = async () => {
    await mkdir(root, { recursive: true })
    if (!await lstat(join(root, '.git')).catch(() => null)) await run(['init', '-q', root])
    if (!await git('rev-parse', '-q', '--verify', 'HEAD').catch(() => '')) await git('commit', '-q', '--allow-empty', '-m', 'Start')
    const refs = await git('for-each-ref', '--format=%(refname) %(objectname)', HIDDEN)
    kept = new Map(refs.split('\n').filter(Boolean).map((line) => line.slice(HIDDEN.length).split(' ') as [string, string]))
  }
  const ready = make()
  ready.catch(() => {})

  /** Where a file really is, or null when that is not in the folder of its dashboard. */
  const find = async (name: string, path: string) => {
    if (!isDashboard(name) || path.split('/').some((part) => part.startsWith('.'))) return null
    const folder = join(await realpath(root), name)
    const real = await realpath(join(folder, path)).catch(() => null)
    return real?.startsWith(folder + sep) && (await stat(real)).isFile() ? real : null
  }

  /** A file of the newest version, null when there is none. */
  const newestFile = async (name: string, path: string) => {
    const file = await find(name, path)
    return file && readFile(file)
  }
  /** The same of the version that screens show. */
  const shownFile = async (name: string, path: string) => {
    await ready
    const version = kept.get(name)
    if (!version) return newestFile(name, path)
    return path.split('/').some((part) => part.startsWith('.')) ? null : runRaw([...here, 'cat-file', 'blob', `${version}:${name}/${path}`]).catch(() => null)
  }
  const readWith = async (name: string, file: typeof newestFile): Promise<Dashboard> => {
    const text = await file(name, 'dashboard.json')
    if (!text) throw new Error(`There is no dashboard "${name}" with a dashboard.json.`)
    if (!await file(name, 'index.html')) throw new Error(`The dashboard "${name}" has no index.html.`)
    return readDashboard(text.toString())
  }
  const read = (name: string) => readWith(name, newestFile)
  const typed = (path: string, bytes: Buffer | null) => bytes && { type: TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', bytes }

  const versions = async (name: string, ...most: string[]): Promise<Version[]> =>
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

  const keepShown = async (name: string, version: string) => {
    await git('update-ref', HIDDEN + name, version)
    kept = new Map([...kept, [name, version]])
  }
  /** From now on screens show the newest version. Whether they did not before. */
  const reveal = async (name: string) => {
    if (!kept.has(name)) return false
    await git('update-ref', '-d', HIDDEN + name)
    kept = new Map([...kept].filter(([one]) => one !== name))
    return true
  }

  /** All or nothing: a dashboard that cannot be shown is never saved. */
  const change = (name: string, base: unknown, text: string, { asked = null, by = null, isHidden = false }: Why, work: () => Promise<unknown>) => inTurn(async () => {
    await known(name)
    await keepChanges(name)
    const before = await newest(name)
    if (before !== base) throw new Outdated(`"${name}" was changed after the version that you started from. Look at the newest version first.`)
    const isFirstHidden = isHidden && before !== null && !kept.has(name)
    try {
      if (isFirstHidden) await keepShown(name, before)
      await work()
      await read(name)
      if (await isChanged(name)) await git('commit', '-q', '-m', text, ...(asked || by ? ['-m', JSON.stringify({ asked, by })] : []), '--', name)
      if (!isHidden) await reveal(name)
    } catch (error) {
      if (isFirstHidden) await reveal(name)
      await git('reset', '-q', '--', name)
      await git('clean', '-fdq', '--', name)
      if (before) await git('checkout', '-q', 'HEAD', '--', name)
      throw error
    }
    return await newest(name) as string
  })

  return {
    ready,
    read,
    /** A file for the page itself, null when there is none. */
    file: async (name: string, path: string) => typed(path, await newestFile(name, path)),
    /** The same as screens show it. */
    shown: {
      read: (name: string) => readWith(name, shownFile),
      file: async (name: string, path: string) => (isDashboard(name) ? typed(path, await shownFile(name, path)) : null),
    },
    reveal: (name: string) => inTurn(() => reveal(name)),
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
        const version = await newest(id)
        const versions = { id, version, shown: kept.get(id) ?? version }
        return read(id).then((dashboard) => ({ ...versions, dashboard, problem: null }), ({ message }) => ({ ...versions, dashboard: null, problem: message }))
      }))
    }),
    /** The newest first. */
    versions: (name: string) => inTurn(async () => {
      await known(name)
      await keepChanges(name)
      return versions(name)
    }),
    /** `base` is the version that the changes were made on, null for a new dashboard. Resolves with the new version. */
    save: (name: string, base: unknown, changes: Changes, why: Why = {}) => change(name, base, `Saved ${name}`, why, async () => {
      await refuseLinks(name)
      for (const [path, bytes] of changes) {
        const file = join(root, name, path)
        if (!bytes && !await find(name, path)) throw new Error(`There is no file "${path}" to delete.`)
        await rm(file, { force: true })
        if (!bytes) continue
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, bytes, { flag: 'wx' })
      }
      await git('add', '-A', '-f', '--', ...[...changes.keys()].map((path) => `${name}/${path}`))
    }),
    /** Saves an old version again, so that this can be undone too. */
    goBack: async (name: string, base: unknown, to: unknown, why: Why = {}) => change(name, base, `Back to an older version of ${name}`, why, async () => {
      if (!(await versions(name)).some(({ version }) => version === to)) throw new Error(`"${name}" does not have this version.`)
      await git('restore', `--source=${to}`, '--staged', '--worktree', '--', name)
    }),
  }
}
export type Store = ReturnType<typeof openStore>
