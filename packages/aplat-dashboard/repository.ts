import { spawn } from 'node:child_process'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { ABOUT } from './dashboard.ts'
import type { Origin, Release, Several } from './origin.ts'
import { MOST_BYTES, MOST_FILES, NONE, folderOf, foldersIn, isWanted, readFolder } from './package.ts'
import type { Package } from './package.ts'

/** `left` is what no page can have. One from a zip has no `origin`. */
export type Taken = Package & { origin: Origin | null, left: readonly string[] }
type Limits = { ms: number, bytes: number }
type Entry = { mode: string, oid: string, path: string }

const LIMITS: Limits = { ms: 60_000, bytes: 50_000_000 }
const MOST_PARTS = 12
const WATCH_EVERY = 100
/** Git hears nothing else of this computer: no settings, helpers or passwords. A home with a certificate of its own can name it. */
const PASSED = ['PATH', 'https_proxy', 'HTTPS_PROXY', 'no_proxy', 'NO_PROXY', 'GIT_SSL_CAINFO']
const ONLY_HTTPS = Object.entries({
  'protocol.allow': 'never', 'protocol.https.allow': 'always', 'credential.helper': '', 'core.askPass': '', 'core.hooksPath': '/dev/null', 'fetch.recurseSubmodules': 'false', 'gc.auto': '0', 'maintenance.auto': 'false',
  /** One that unpacks to much more than it was on the way goes to the disk and not to the memory. */
  'core.bigFileThreshold': '1m', 'pack.threads': '1',
}).flatMap(([name, value]) => ['-c', `${name}=${value}`])

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const NOT_ONE = 'Paste the address of a public repository, like https://github.com/ada/walls, or of a folder in it.'
const TOO_LARGE = 'This repository is too large to take a dashboard from.'

/** An address as people copy it from their browser. `inside` is the branch and the folder, in one text because both can have slashes. */
export const readAddress = (given: string): { url: string, inside: string | null } => {
  const text = given.trim()
  const address = /^https:\/\/[^\s\\]+$/.test(text) && URL.canParse(text) ? new URL(text) : null
  if (!address || address.username || address.password) throw new Error(NOT_ONE)
  const [, repository = address.pathname, kind, inside] = address.pathname.match(/^((?:\/[^/]+){2,}?)\/(?:-\/)?(tree|blob|src\/(?:branch|tag|commit))\/(.+)$/) ?? []
  const path = repository.replace(/\/+$/, '')
  need(path.split('/').length > 1 && path !== '', NOT_ONE)
  const decoded = inside === undefined ? null : decodeURIComponent(inside).replace(/\/+$/, '')
  return { url: address.origin + path, inside: kind === 'blob' ? dirname(decoded!) : decoded }
}

const entriesIn = (tree: Buffer): Entry[] => tree.toString().split('\0').filter(Boolean).map((line) => {
  const [about, path] = [line.slice(0, line.indexOf('\t')), line.slice(line.indexOf('\t') + 1)]
  const [mode, , oid] = about.split(' ')
  return { mode, oid, path }
})

/** What git says is for programmers, and part of it comes from the other side. So people read one of ours. */
class GitFailed extends Error {
  isClosed: boolean
  constructor(said: string) {
    super('Git could not do this.')
    this.isClosed = /could not read|authentication failed|not found|error: 40[134]/i.test(said)
  }
}
type Git = (args: readonly string[], input?: string) => Promise<Buffer>

/** An empty place for git that is gone afterwards. Ends all of git when it takes too long or gets too much. */
const inEmpty = async <T>({ ms, bytes }: Limits, work: (git: Git, folder: string) => Promise<T>): Promise<T> => {
  const folder = await mkdtemp(join(tmpdir(), 'aplat-git-'))
  const stop = new AbortController()
  const tooLate = setTimeout(() => stop.abort(new Error('The repository does not answer in time.')), ms)
  const sizeOf = async () => (await Promise.all((await readdir(folder, { recursive: true }).catch(() => [])).map((path) => stat(join(folder, path)).then(({ size }) => size, () => 0)))).reduce((sum, one) => sum + one, 0)
  const watching = setInterval(async () => { if (await sizeOf() > bytes) stop.abort(new Error(TOO_LARGE)) }, WATCH_EVERY)
  const git: Git = (args, input) => new Promise((resolve, reject) => {
    if (stop.signal.aborted) return reject(stop.signal.reason)
    const env = { ...Object.fromEntries(PASSED.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []))), HOME: folder, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'false', GIT_ALLOW_PROTOCOL: 'https', GIT_NO_LAZY_FETCH: '1' }
    const child = spawn('git', [...ONLY_HTTPS, `--git-dir=${folder}`, ...args], { cwd: folder, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const [out, said]: [Buffer[], Buffer[]] = [[], []]
    let size = 0
    /** With the programs that it started itself. */
    const kill = () => { try { process.kill(-child.pid!, 'SIGKILL') } catch {} }
    const hear = (parts: Buffer[]) => (part: Buffer) => {
      size += part.length
      if (size > bytes) stop.abort(new Error(TOO_LARGE))
      else parts.push(part)
    }
    child.stdout.on('data', hear(out))
    child.stderr.on('data', hear(said))
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    stop.signal.addEventListener('abort', kill)
    child.once('error', () => reject(new Error('Git is not installed where Aplat runs.')))
    child.once('close', (code) => {
      stop.signal.removeEventListener('abort', kill)
      if (stop.signal.aborted) reject(stop.signal.reason)
      else if (code) reject(new GitFailed(Buffer.concat(said).toString()))
      else resolve(Buffer.concat(out))
    })
  })
  try {
    await git(['init', '-q', '--bare'])
    return await work(git, folder)
  } finally {
    clearTimeout(tooLate)
    clearInterval(watching)
    await rm(folder, { recursive: true, force: true })
  }
}

/** The branch, tag or commit at the start of `inside`, and the folder behind it. The longest name that is there. */
const placeIn = async (git: Git, url: string, inside: string): Promise<{ ref: string, folder: string }> => {
  const parts = inside.split('/')
  if (/^[0-9a-f]{40}$/.test(parts[0])) return { ref: parts[0], folder: parts.slice(1).join('/') }
  const names = parts.slice(0, MOST_PARTS).map((_, i) => parts.slice(0, i + 1).join('/'))
  const there = new Set((await git(['ls-remote', url, ...names.flatMap((name) => [`refs/heads/${name}`, `refs/tags/${name}`])])).toString().split('\n').map((line) => line.split('\t')[1]))
  const ref = names.toReversed().flatMap((name) => [`refs/heads/${name}`, `refs/tags/${name}`]).find((one) => there.has(one))
  if (!ref) throw new Error('There is no branch with this name in the repository.')
  return { ref, folder: inside.slice(ref.replace(/^refs\/(heads|tags)\//, '').length + 1) }
}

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
/** The contents by their id. Git says first how large each is, so nothing that is too large is read. */
const contentsOf = async (git: Git, url: string, oids: readonly string[]): Promise<ReadonlyMap<string, Buffer>> => {
  const lines = oids.map((oid) => `${oid}\n`).join('')
  const sizes = async () => (await git(['cat-file', '--batch-check=%(objectname) %(objectsize)'], lines)).toString().trim().split('\n').map((line) => line.split(' '))
  const missing = (await sizes()).filter(([, size]) => size === 'missing').map(([oid]) => oid)
  if (missing.length) await git(['fetch', '-q', '--no-tags', '--no-filter', '--stdin', url], missing.map((oid) => `${oid}\n`).join(''))
  const total = (await sizes()).reduce((sum, [, size]) => sum + Number(size), 0)
  need(total <= MOST_BYTES, `This is too large: at most ${MOST_BYTES / 1_000_000} MB.`)
  return contentsIn(await git(['cat-file', '--batch'], lines), oids)
}

type Remote = { main: string | null, head: string | null, tags: readonly (Release & { version: string })[] }
const numbersIn = (version: string) => version.match(/^(?=v|\d+\.)v?(\d{1,6})(?:\.(\d{1,6}))?(?:\.(\d{1,6}))?$/)?.slice(1).map((one) => Number(one ?? 0)) ?? null
/** Above 0 when the first is newer. Only tags like v1.2.0, 1.2 or v3 count as versions, and not a year. */
const compare = (a: string, b: string) => {
  const [one, other] = [numbersIn(a) ?? [], numbersIn(b) ?? []]
  return one.map((number, i) => number - (other[i] ?? 0)).find((by) => by !== 0) ?? 0
}
/** The versions of a repository, the newest first, and its main branch. A tag with a text of its own names its commit on a line with ^{}. */
const remoteOf = async (git: Git, url: string): Promise<Remote> => {
  const lines = (await git(['ls-remote', '--symref', url, 'HEAD', 'refs/tags/*'])).toString().split('\n').map((line) => line.split('\t'))
  const commits = new Map(lines.filter(([oid]) => /^[0-9a-f]{40}$/.test(oid)).map(([oid, name]) => [name, oid]))
  const tags = [...commits].flatMap(([name, oid]) => {
    const version = name.slice('refs/tags/'.length)
    return name.startsWith('refs/tags/') && numbersIn(version) ? [{ version, commit: commits.get(`${name}^{}`) ?? oid }] : []
  })
  return { main: lines.find(([start, name]) => start.startsWith('ref: ') && name === 'HEAD')?.[0].slice('ref: '.length) ?? null, head: commits.get('HEAD') ?? null, tags: tags.toSorted((a, b) => compare(b.version, a.version)) }
}
const fetched = async (git: Git, url: string, ref: string) => {
  await git(['fetch', '-q', '--depth=1', '--no-tags', '--filter=blob:none', url, ref])
  return (await git(['rev-parse', '--verify', 'FETCH_HEAD^{commit}'])).toString().trim()
}
/** What git calls the contents of a folder: the same as long as nothing in it changed. Null when it is not there. */
const treeOf = async (git: Git, commit: string, folder: string) => {
  if (!folder) return (await git(['rev-parse', `${commit}^{tree}`])).toString().trim()
  const [one] = entriesIn(await git(['ls-tree', '-z', commit, '--', folder]))
  return one?.mode === '040000' ? one.oid : null
}
const inWords = (error: unknown): never => {
  if (!(error instanceof GitFailed)) throw error
  throw new Error(error.isClosed ? 'There is no public repository at this address. One that wants a password does not work here.' : 'This address does not answer as a repository.')
}

/**
 * A dashboard from a public repository, or the folders to choose from when it has several: of `to`, else of the newest version, else as
 * it is now on the main branch or on that of the address. Nothing of it is put on the disk as a file or runs: git keeps it packed, and only
 * the contents of ordinary files are read out of that.
 */
export const fromRepository = async (given: string, chosen?: string, to?: Release, limits = LIMITS): Promise<Taken | Several> => {
  const { url, inside } = readAddress(given)
  return inEmpty(limits, async (git) => {
    const { main, tags } = await remoteOf(git, url)
    const place = inside === null ? null : await placeIn(git, url, inside)
    const named = place?.folder ?? ''
    /** Whoever copies the address of a folder has the main branch in it, and means the dashboard. */
    const branch = place && place.ref !== main ? place.ref.replace(/^refs\/(heads|tags)\//, '') : null
    const take = async (ref: string, version: string | null): Promise<Taken | Several> => {
      const commit = await fetched(git, url, ref)
      const all = entriesIn(await git(['ls-tree', '-r', '-z', commit]))
      const files = new Map(all.filter(({ mode }) => mode.startsWith('100')).map(({ path, oid }) => [path, oid]))
      const folders = foldersIn([...files.keys()])
      const aboutOf = (folder: string) => files.get(folder ? `${folder}/${ABOUT}` : ABOUT)!
      need(folders.length, NONE)
      const abouts = await contentsOf(git, url, [...new Set(folders.map(aboutOf))])
      const folder = folderOf(new Map(folders.map((one) => [one, abouts.get(aboutOf(one))!.toString()])), named, chosen)
      if (typeof folder !== 'string') return { address: url, folders: folder }

      const start = folder && `${folder}/`
      const own = all.filter(({ path }) => path.startsWith(start)).map((one) => ({ ...one, path: one.path.slice(start.length) }))
      need(own.every(({ mode }) => mode.startsWith('100')), 'There is a link or another repository in it, and that is never followed.')
      const wanted = own.filter(({ path }) => isWanted(path))
      need(wanted.length <= MOST_FILES, `There are too many files in it: at most ${MOST_FILES}.`)
      const contents = await contentsOf(git, url, [...new Set(wanted.map(({ oid }) => oid))])
      const tree = await treeOf(git, commit, folder)
      return {
        ...readFolder(new Map(wanted.map(({ path, oid }) => [path, contents.get(oid)!]))), left: own.filter(({ path }) => !isWanted(path)).map(({ path }) => path),
        origin: { address: url, folder, commit, version, ...(branch && { branch }), ...(tree && { tree }) },
      }
    }
    if (to) return take(to.version === null ? to.commit : `refs/tags/${to.version}`, to.version)
    if (branch) return take(place!.ref, numbersIn(branch) ? branch : null)
    if (!tags.length) return take('HEAD', null)
    // One that came after the last version is there too.
    return take(`refs/tags/${tags[0].version}`, tags[0].version).catch((error) => { if ((error as Error).message === NONE) return take('HEAD', null); throw error })
  }).catch(inWords)
}

/** The versions that one can choose, the newest first. Without tags that is only the newest commit. */
export const releasesOf = async ({ address }: Origin, limits = LIMITS): Promise<readonly Release[]> => inEmpty(limits, async (git) => {
  const { head, tags } = await remoteOf(git, address)
  return tags.length ? tags : head ? [{ version: null, commit: head }] : []
}).catch(inWords)

/** Whether what is here already has all of this version. For that it takes the history, without any files. */
const isIn = (address: string, { version, commit }: Release, here: string, limits: Limits) => inEmpty(limits, async (git) => {
  // After a history that somebody wrote anew, what is here is not there any more.
  const isThere = await git(['fetch', '-q', '--no-tags', '--filter=tree:0', address, `refs/tags/${version}`, here]).then(() => true, () => false)
  if (!isThere) return false
  const [common] = (await git(['merge-base', commit, here]).catch(() => Buffer.of())).toString().split('\n')
  return common === commit
})

/** A newer version, when something in the folder of this dashboard is different in it. Who chose one commit or one tag by its address has no newer one, and the first tag of a repository can be older than what was taken before it. */
export const newerOf = async ({ address, folder, commit, version = null, branch = null, tree }: Origin, limits = LIMITS): Promise<Release | null> => inEmpty(limits, async (git) => {
  const { head, tags } = await remoteOf(git, address)
  const ofBranch = async (): Promise<Release | null> => {
    const oid = (await git(['ls-remote', address, `refs/heads/${branch}`])).toString().split('\t')[0]
    return oid ? { version: null, commit: oid } : null
  }
  const newest = branch ? await ofBranch() : tags[0] ?? (head ? { version: null, commit: head } : null)
  if (!newest || newest.commit === commit || (newest.version && version && compare(newest.version, version) <= 0)) return null
  const next = await treeOf(git, await fetched(git, address, newest.version ? `refs/tags/${newest.version}` : newest.commit), folder)
  const before = tree ?? await fetched(git, address, commit).then((known) => treeOf(git, known, folder), () => null)
  if (next === null || next === before) return null
  return newest.version && !version && await isIn(address, newest, commit, limits) ? null : newest
}).catch(inWords)
