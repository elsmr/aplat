import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'

const AUTHOR = ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.org', '-c', 'commit.gpgSign=false', '-c', 'init.defaultBranch=main']
export const LINK = '120000'
export const SUBMODULE = '160000'
/** A text is an ordinary file. */
type Entry = string | Buffer | { mode: string, to: string }
type Tree = Map<string, { mode: string, oid: string } | Tree>

/** What `git hash-object -w` does, without a program for each file. */
const keep = (repository: string, content: string | Buffer) => {
  const whole = Buffer.concat([Buffer.from(`blob ${Buffer.byteLength(content)}\0`), Buffer.from(content)])
  const oid = createHash('sha1').update(whole).digest('hex')
  mkdirSync(join(repository, 'objects', oid.slice(0, 2)), { recursive: true })
  writeFileSync(join(repository, 'objects', oid.slice(0, 2), oid.slice(2)), deflateSync(whole, { level: 1 }))
  return oid
}

/** Places like GitHub, over https with a certificate of its own. `ca` is the file that knows it. */
export const pretendGit = async () => {
  const root = mkdtempSync(`${tmpdir()}/pretend-git-`)
  const [key, ca] = [join(root, 'key.pem'), join(root, 'ca.pem')]
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', ca, '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' })
  const backend = join(execFileSync('git', ['--exec-path']).toString().trim(), 'git-http-backend')
  const heard: { method: string, url: string, authorization: string | undefined }[] = []
  /** What happens at an address instead of a repository, by its first part. */
  const odd = new Map<string, (request: IncomingMessage, response: ServerResponse) => void>()

  const serve = (request: IncomingMessage, response: ServerResponse) => {
    const { pathname, search } = new URL(request.url!, 'https://x')
    const child = spawn(backend, { env: {
      PATH: process.env.PATH, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: pathname, QUERY_STRING: search.slice(1), REQUEST_METHOD: request.method, CONTENT_TYPE: request.headers['content-type'] ?? '',
      HTTP_CONTENT_ENCODING: request.headers['content-encoding'] as string ?? '', GIT_PROTOCOL: request.headers['git-protocol'] as string ?? '',
    } })
    request.pipe(child.stdin)
    child.stdin.on('error', () => {})
    let head: Buffer | null = Buffer.alloc(0)
    child.stdout.on('data', (part: Buffer) => {
      if (!head) return void response.write(part)
      head = Buffer.concat([head, part])
      const end = head.indexOf('\r\n\r\n')
      if (end < 0) return
      const lines = head.subarray(0, end).toString().split('\r\n').map((line) => line.split(/:\s*(.*)/s) as [string, string])
      response.writeHead(Number(lines.find(([name]) => name === 'Status')?.[1].slice(0, 3) ?? 200), Object.fromEntries(lines.filter(([name]) => name !== 'Status')))
      response.write(head.subarray(end + 4))
      head = null
    })
    child.stdout.on('end', () => response.end())
  }
  const server = createServer({ key: readFileSync(key), cert: readFileSync(ca) }, (request, response) => {
    heard.push({ method: request.method!, url: request.url!, authorization: request.headers.authorization })
    const special = odd.get(request.url!.split('/')[1])
    if (special) special(request, response)
    else serve(request, response)
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const url = `https://127.0.0.1:${(server.address() as AddressInfo).port}`

  /** A commit with these files on a branch, and a tag with a text of its own as a release has it. Names and kinds that git itself would refuse to add are possible. */
  const commit = (name: string, files: Readonly<Record<string, Entry>>, { branch = 'main', canPick = true, tag }: { branch?: string, canPick?: boolean, tag?: string } = {}) => {
    const folder = join(root, `${name}.git`)
    mkdirSync(folder, { recursive: true })
    const git = (args: readonly string[], input?: string | Buffer) => execFileSync('git', [...AUTHOR, `--git-dir=${folder}`, ...args], { input, maxBuffer: 1e9 }).toString().trim()
    git(['init', '-q', '--bare'])
    for (const what of ['allowFilter', 'allowAnySHA1InWant']) git(['config', `uploadpack.${what}`, String(canPick)])
    const tree: Tree = new Map()
    for (const [path, entry] of Object.entries(files)) {
      const parts = path.split('/')
      const under = parts.slice(0, -1).reduce<Tree>((at, part) => { if (!at.has(part)) at.set(part, new Map()); return at.get(part) as Tree }, tree)
      const isFile = typeof entry === 'string' || Buffer.isBuffer(entry)
      const [mode, content] = isFile ? ['100644', entry] : [entry.mode, entry.to]
      under.set(parts.at(-1)!, { mode, oid: mode === SUBMODULE ? String(content) : keep(folder, content) })
    }
    const write = (one: Tree): string => git(['mktree', '--missing'], [...one].map(([path, entry]) => (entry instanceof Map ? `040000 tree ${write(entry)}\t${path}\n` : `${entry.mode} ${entry.mode === SUBMODULE ? 'commit' : 'blob'} ${entry.oid}\t${path}\n`)).join(''))
    const before = git(['for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`])
    const id = git(['commit-tree', write(tree), ...(before ? ['-p', before] : []), '-m', 'Dashboards'])
    git(['update-ref', `refs/heads/${branch}`, id])
    if (tag) git(['tag', '-a', '-m', 'A release', tag, id])
    return id
  }
  return { url, ca, root, heard, odd, commit, stop: () => { server.closeAllConnections(); server.close(); rmSync(root, { recursive: true, force: true }) } }
}
