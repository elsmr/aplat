import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { CHOSEN, MOST_BYTES, MOST_FILES, PREVIEW, isForPages, readFolder } from './package.ts'
import type { Files, Package } from './package.ts'

/** Where something came from. It stays at this commit. `folder` is "" for the repository itself. */
export type Origin = { address: string, folder: string, commit: string }
/** `left` is what no page can have. */
export type Taken = Package & { origin: Origin, left: readonly string[] }
/** Several dashboards, to choose one from. */
export type Several = { address: string, folders: readonly string[] }
type Limits = { ms: number, bytes: number }
type Entry = { mode: string, oid: string, path: string }

const LIMITS: Limits = { ms: 60_000, bytes: 50_000_000 }
const MOST_FOLDERS = 100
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
const NONE = 'There is no dashboard at this address: a folder with a dashboard.json and an index.html.'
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

/** Every folder with a dashboard. Not in what is hidden. */
const foldersIn = (entries: readonly Entry[]) => {
  const files = new Set(entries.filter(({ mode }) => mode.startsWith('100')).map(({ path }) => path))
  return [...files].filter((path) => path === 'dashboard.json' || path.endsWith('/dashboard.json')).map((path) => path.slice(0, -'dashboard.json'.length))
    .filter((start) => files.has(`${start}index.html`) && !start.split('/').some((part) => part.startsWith('.') || part === 'node_modules')).map((start) => start.replace(/\/$/, ''))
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

/** The contents by their id. Git says first how large each is, so nothing that is too large is read. */
const contentsOf = async (git: Git, url: string, oids: readonly string[]): Promise<ReadonlyMap<string, Buffer>> => {
  const lines = oids.map((oid) => `${oid}\n`).join('')
  const sizes = async () => (await git(['cat-file', '--batch-check=%(objectname) %(objectsize)'], lines)).toString().trim().split('\n').map((line) => line.split(' '))
  const missing = (await sizes()).filter(([, size]) => size === 'missing').map(([oid]) => oid)
  if (missing.length) await git(['fetch', '-q', '--no-tags', '--no-filter', '--stdin', url], missing.map((oid) => `${oid}\n`).join(''))
  const total = (await sizes()).reduce((sum, [, size]) => sum + Number(size), 0)
  need(total <= MOST_BYTES, `This is too large: at most ${MOST_BYTES / 1_000_000} MB.`)
  const all = await git(['cat-file', '--batch'], lines)
  let at = 0
  return new Map(oids.map((oid) => {
    const start = all.indexOf('\n', at) + 1
    const size = Number(all.subarray(at, start).toString().split(' ')[2])
    at = start + size + 1
    return [oid, all.subarray(start, start + size)]
  }))
}

/**
 * A dashboard from a public repository, or the folders to choose from when it has several. Nothing of it is put on the disk as a file
 * or runs: git keeps it packed, and only the contents of ordinary files are read out of that.
 */
export const fromRepository = async (given: string, chosen?: string, limits = LIMITS): Promise<Taken | Several> => {
  const { url, inside } = readAddress(given)
  return inEmpty(limits, async (git) => {
    const { ref, folder: named } = inside === null ? { ref: 'HEAD', folder: '' } : await placeIn(git, url, inside)
    await git(['fetch', '-q', '--depth=1', '--no-tags', '--filter=blob:none', url, ref])
    const commit = (await git(['rev-parse', '--verify', 'FETCH_HEAD^{commit}'])).toString().trim()
    const all = entriesIn(await git(['ls-tree', '-r', '-z', commit]))
    const folders = foldersIn(all).filter((one) => named === '' || one === named || one.startsWith(`${named}/`))
    const folder = chosen ?? (folders.length === 1 || folders.includes(named) && named !== '' ? folders.find((one) => one === named) ?? folders[0] : undefined)
    need(folders.length && (folder === undefined || folders.includes(folder)), NONE)
    if (folder === undefined) return { address: url, folders: folders.slice(0, MOST_FOLDERS) }

    const start = folder && `${folder}/`
    const own = all.filter(({ path }) => path.startsWith(start)).map((one) => ({ ...one, path: one.path.slice(start.length) }))
    need(own.every(({ mode }) => mode.startsWith('100')), 'There is a link or another repository in it, and that is never followed.')
    const isWanted = ({ path }: Entry) => isForPages(path) && path !== CHOSEN && path !== PREVIEW
    const wanted = own.filter(isWanted)
    need(wanted.length <= MOST_FILES, `There are too many files in it: at most ${MOST_FILES}.`)
    const contents = await contentsOf(git, url, [...new Set(wanted.map(({ oid }) => oid))])
    return { ...readFolder(new Map(wanted.map(({ path, oid }) => [path, contents.get(oid)!]))), origin: { address: url, folder, commit }, left: own.filter((one) => !isWanted(one) && one.path !== PREVIEW).map(({ path }) => path) }
  }).catch((error) => {
    if (!(error instanceof GitFailed)) throw error
    throw new Error(error.isClosed ? `There is no public repository at this address. One that wants a password cannot be taken from.` : 'This address does not answer as a repository.')
  })
}

/** These files in a folder with this name, as one file to download. */
export const zipOf = (name: string, files: Files) => inEmpty(LIMITS, async (git, folder) => {
  const work = join(folder, 'work')
  for (const [path, bytes] of files) {
    await mkdir(dirname(join(work, path)), { recursive: true })
    await writeFile(join(work, path), bytes)
  }
  await git([`--work-tree=${work}`, 'add', '-A', '-f', work])
  return git(['archive', '--format=zip', `--prefix=${name}/`, (await git(['write-tree'])).toString().trim()])
})
