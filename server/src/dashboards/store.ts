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

export type Version = { version: string, at: string, text: string }
/** `version` is null while it was never saved. `problem` says why it cannot be shown. */
export type Listed = { id: string, version: string | null } & ({ dashboard: Dashboard, problem: null } | { dashboard: null, problem: string })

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

const run = async (args: readonly string[]) => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  try {
    return (await promisify(execFile)('git', [...OWN_WAY, ...args], { env, maxBuffer: 50_000_000 })).stdout.trim()
  } catch (error) {
    const { code, stderr } = error as { code: unknown, stderr?: string }
    throw new Error(code === 'ENOENT' ? 'Git is not installed on this computer.' : `Git could not do this: ${stderr?.trim()}`)
  }
}

/** All dashboards: a folder for each, in one git repository. Every save is a commit. */
export const openStore = (root: string) => {
  const inTurn = oneAtATime()
  const git = (...args: string[]) => run([`--git-dir=${join(root, '.git')}`, `--work-tree=${root}`, '-C', root, ...args])

  const make = async () => {
    await mkdir(root, { recursive: true })
    if (!await lstat(join(root, '.git')).catch(() => null)) await run(['init', '-q', root])
    if (!await git('rev-parse', '-q', '--verify', 'HEAD').catch(() => '')) await git('commit', '-q', '--allow-empty', '-m', 'Start')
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

  const read = async (name: string): Promise<Dashboard> => {
    const file = await find(name, 'dashboard.json')
    if (!file) throw new Error(`There is no dashboard "${name}" with a dashboard.json.`)
    if (!await find(name, 'index.html')) throw new Error(`The dashboard "${name}" has no index.html.`)
    return readDashboard(await readFile(file, 'utf8'))
  }

  const versions = async (name: string, ...most: string[]): Promise<Version[]> =>
    (await git('log', '--format=%H%x09%cI%x09%s', ...most, '--', name)).split('\n').filter(Boolean).map((line) => {
      const [version, at, ...text] = line.split('\t')
      return { version, at, text: text.join('\t') }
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

  /** All or nothing: a dashboard that cannot be shown is never saved. */
  const change = (name: string, base: unknown, text: string, work: () => Promise<unknown>) => inTurn(async () => {
    await known(name)
    await keepChanges(name)
    const before = await newest(name)
    if (before !== base) throw new Outdated(`"${name}" was changed after the version that you started from. Look at the newest version first.`)
    try {
      await work()
      await read(name)
      if (await isChanged(name)) await git('commit', '-q', '-m', text, '--', name)
    } catch (error) {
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
    file: async (name: string, path: string) => {
      const file = await find(name, path)
      return file && { type: TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', bytes: await readFile(file) }
    },
    list: () => inTurn(async (): Promise<Listed[]> => {
      await ready
      const folders = (await readdir(root, { withFileTypes: true })).filter((one) => one.isDirectory() && isDashboard(one.name))
      return Promise.all(folders.map(async ({ name: id }) => {
        const version = await newest(id)
        return read(id).then((dashboard) => ({ id, version, dashboard, problem: null }), ({ message }) => ({ id, version, dashboard: null, problem: message }))
      }))
    }),
    /** The newest first. */
    versions: (name: string) => inTurn(async () => {
      await known(name)
      await keepChanges(name)
      return versions(name)
    }),
    /** `base` is the version that the changes were made on, null for a new dashboard. Resolves with the new version. */
    save: (name: string, base: unknown, changes: Changes) => change(name, base, `Saved ${name}`, async () => {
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
    goBack: async (name: string, base: unknown, to: unknown) => change(name, base, `Back to an older version of ${name}`, async () => {
      if (!(await versions(name)).some(({ version }) => version === to)) throw new Error(`"${name}" does not have this version.`)
      await git('restore', `--source=${to}`, '--staged', '--worktree', '--', name)
    }),
  }
}
export type Store = ReturnType<typeof openStore>
