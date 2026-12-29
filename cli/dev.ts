import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, watch } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { json } from 'node:stream/consumers'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { known as devices } from '../devices/devices.ts'
import { demoChoices } from '../kit/demo/demo.js'
import { demoCode } from '../kit/demo/script.js'
import { choicesFor, readPackage } from '../server/src/dashboards/dashboard.ts'
import type { Dashboard } from '../server/src/dashboards/dashboard.ts'
import { TYPES } from '../server/src/dashboards/store.ts'
import { smallestText, wordsFor } from '../server/src/mcp/look.ts'
import type { Found } from '../server/src/mcp/look.ts'
import { measure } from '../server/src/mcp/measure.js'
import { known as panels } from '../server/src/panels/panel.ts'
import { openLive } from './live.ts'
import { readLogin } from './login.ts'
import { fromOthers } from './publish.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PORT = 4190
/** So many ports after the usual one are tried, for who works on more than one. */
const MOST_PORTS = 20
/** An editor saves in more than one step. */
const TOGETHER = 60
/** Of one line in the terminal. */
const LONGEST = 500
/** As for a page on a screen: it loads only itself. */
const ONLY_ITSELF = "default-src 'self' 'unsafe-inline' data: blob:; base-uri 'self'; form-action 'self'"
/** What `/aplat/` has, besides what is made here. */
const OURS: Readonly<Record<string, string>> = { page: 'cli/page', emulator: 'emulator', design: 'design' }

const SMALLEST = Object.fromEntries(Object.entries(panels).map(([name, panel]) => [name, smallestText(panel)]))

const textOf = (path: string) => readFileSync(join(ROOT, path), 'utf8')
/** A file of the kit that wants `require`, as a function. */
const wrapped = (name: string) => `(require, process, module) => {\n${textOf(`kit/${name}`)}\n}`
/** One script, because it has to be there before the first one of the page. */
const bridgeFor = (dashboard: Dashboard) => `(() => {
const dashboard = ${JSON.stringify(dashboard)}
const openDemo = ${demoCode}
const always = [${['hold.cjs', 'keyboard.cjs', 'scroll.cjs'].map(wrapped).join(', ')}]
const preload = ${wrapped('../server/src/preload.cjs')}
const [look, css] = ${JSON.stringify([textOf('kit/keyboard.css'), textOf('kit/given.css')])}
const measure = ${measure}
${textOf('cli/page/bridge.js')}
})()`
const withBridge = (html: string) => html.replace(/^(\s*<!doctype[^>]*>)?/i, (start) => `${start}<script src="/aplat/bridge.js"></script>`)

const parsed = (text: string | null) => { try { return JSON.parse(text ?? '{}') } catch { return {} } }

type Answer = { type: string, body: string | Buffer, more?: Record<string, string> }
/** Null for what is not there, or not in this folder. */
const fileIn = async (folder: string, path: string): Promise<Answer | null> => {
  const at = await realpath(join(folder, path)).catch(() => null)
  const body = at?.startsWith(folder + sep) ? await readFile(at).catch(() => null) : null
  return body && { type: TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', body }
}

/** Shows a dashboard as on a screen, for a browser on this computer. */
export const startDev = async (given: string, { port, say, isTrusted = false, isOnlyDemo = false }: { port?: string, say: (text: string) => void, isTrusted?: boolean, isOnlyDemo?: boolean }) => {
  if (port !== undefined && !(Number(port) >= 0 && Number(port) < 65_536)) throw new Error(`"${port}" is not a port. Take a number like ${PORT}.`)
  const folder = await realpath(resolve(given)).catch(() => { throw new Error(`There is no folder "${given}".`) })
  if (!existsSync(join(folder, 'package.json'))) throw new Error(`There is no dashboard in ${folder}: it needs a package.json. Make one with: aplat dashboard create my-dashboard`)

  const read = async () => {
    try {
      const dashboard = readPackage(await readFile(join(folder, 'package.json'), 'utf8'))
      return { dashboard, problem: existsSync(join(folder, 'index.html')) ? null : 'There is no index.html.' }
    } catch (error) {
      return { dashboard: null, problem: (error as Error).message }
    }
  }
  /** What was said since the last save. */
  let said: ReadonlySet<string> = new Set()
  const tell = (given: string) => {
    // It can come from the page, and a terminal does what some letters say.
    const problem = given.replace(/\p{Cc}+/gu, ' ').slice(0, LONGEST)
    if (said.has(problem)) return
    said = new Set([...said, problem])
    say(problem)
  }
  let watching: readonly ServerResponse[] = []
  const live = openLive(() => readFile(join(folder, 'package.json'), 'utf8'))
  const from = fromOthers(folder)
  /** The page reaches all that this program answers, so one of somebody else gets no way to the home before a person said so. */
  const mayBeLive = !isOnlyDemo && (from === null || isTrusted)

  const told = async (request: IncomingMessage) => {
    const { screen, state, problems = [], found, isRestless } = await json(request) as { screen: keyof typeof panels, state: string, problems?: string[], found?: Found | null, isRestless?: boolean }
    const all = [
      ...problems, ...(found ? wordsFor(panels[screen], found) : []),
      ...(isRestless ? ['The page never comes to rest. No movement and no seconds: change something only when it is different.'] : []),
    ]
    for (const one of all) tell(`${one} [${panels[screen].name}, ${state}]`)
    return { type: TYPES['.json'], body: JSON.stringify(all) }
  }
  const answerTo = async (request: IncomingMessage, path: string): Promise<Answer | null> => {
    const [, ours, rest] = path.match(/^\/aplat\/(\w+)\/(.+)$/) ?? []
    if (path === '/aplat/') return fileIn(join(ROOT, 'cli'), 'page/index.html')
    if (path === '/aplat/told' && request.method === 'POST') return told(request)
    if (path === '/aplat/about.json') {
      const { dashboard, problem } = await read()
      return { type: TYPES['.json'], body: JSON.stringify({ title: dashboard?.name ?? 'Aplat', problem, devices, smallest: SMALLEST, home: mayBeLive ? readLogin()?.address ?? null : null }) }
    }
    if (ours) return Object.hasOwn(OURS, ours) ? fileIn(join(ROOT, OURS[ours]), rest) : null
    if (path.startsWith('/kit/')) return fileIn(join(ROOT, 'kit'), path.slice('/kit/'.length))
    const { dashboard } = await read()
    if (path === '/aplat/bridge.js') return dashboard && { type: TYPES['.js'], body: bridgeFor(dashboard) }
    if (path === '/choices.json' || path === '/aplat/choices.json') {
      const text = await readFile(join(folder, 'choices.json'), 'utf8').catch(() => null)
      return { type: TYPES['.json'], body: JSON.stringify(!dashboard ? {} : path === '/aplat/choices.json' ? choicesFor(dashboard.choices, text) : demoChoices(dashboard.choices, parsed(text))) }
    }
    const file = await fileIn(folder, path.endsWith('/') ? `${path}index.html` : path)
    if (!file?.type.startsWith('text/html') || !dashboard) return file
    return { ...file, body: withBridge(String(file.body)) }
  }

  const answerAll = async (request: IncomingMessage, response: ServerResponse) => {
    const { host, 'sec-fetch-dest': where, 'sec-fetch-site': from, origin } = request.headers
    const at = (server.address() as { port: number }).port
    const hosts = ['localhost', '127.0.0.1'].map((name) => `${name}:${at}`)
    // A page on the internet can lead a name of its own to this computer, or send something here.
    if (!hosts.includes(host ?? '') || (origin && !hosts.some((one) => origin === `http://${one}`))) return void response.writeHead(403).end()
    // Behind this are the connections of a home, so not even a page of another port here gets it.
    if (![undefined, 'same-origin', 'none'].includes(from as string | undefined)) return void response.writeHead(403).end()
    const path = decodeURIComponent(URL.parse(request.url ?? '/', 'http://aplat')?.pathname ?? '/')
    const isLive = path === '/aplat/live'
    if (isLive && !mayBeLive) return void response.writeHead(403).end()
    if (request.method === 'GET' && (isLive || path === '/aplat/changes')) {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }).write(': \n\n')
      watching = [...watching, response]
      response.on('close', () => { watching = watching.filter((one) => one !== response) })
      return isLive ? live.begin(response) : undefined
    }
    if (isLive) return live.pass(request, response)
    // Who opens the page by itself wants to see it on a screen.
    if (where === 'document' && !path.startsWith('/aplat/')) return void response.writeHead(302, { location: '/aplat/' }).end()
    const answer = await answerTo(request, path).catch((error: Error) => { tell(error.message); return null })
    response.writeHead(answer ? 200 : 404, { 'content-type': answer?.type ?? 'text/plain', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': ONLY_ITSELF })
      .end(answer?.body ?? 'There is nothing here.')
  }
  const server = createServer((request, response) => {
    answerAll(request, response).catch(() => { if (response.headersSent) response.end(); else response.writeHead(400).end() })
  })

  const listen = async (at: number, left: number): Promise<void> => {
    server.listen(at, '127.0.0.1')
    const problem = await once(server, 'listening').then(() => null, (error: NodeJS.ErrnoException) => error)
    if (!problem) return
    if (problem.code !== 'EADDRINUSE') throw problem
    if (!left) throw new Error(`Something else uses port ${at}. Take another one: aplat dev --port 5000`)
    return listen(at + 1, left - 1)
  }
  await listen(Number(port ?? PORT), port === undefined ? MOST_PORTS : 0)

  const check = async () => {
    const { problem } = await read()
    if (problem) tell(problem)
  }
  let soon: NodeJS.Timeout | undefined
  const watcher = watch(folder, { recursive: true }, (_, name) => {
    // What git, an editor and `aplat dashboard picture` keep for themselves.
    if (name?.split(sep).some((part) => part.startsWith('.') || part === 'node_modules' || part.endsWith('~'))) return
    clearTimeout(soon)
    soon = setTimeout(() => {
      said = new Set()
      void check()
      for (const one of watching) one.write('data: {"saved":true}\n\n')
    }, TOGETHER)
  })
  await check()
  if (from !== null && !isTrusted && !isOnlyDemo && readLogin()) say(`This dashboard is from ${from}, so there is only made-up data. Read its code, because with your real home it can read and change what its package.json names. Then: aplat dev --trust`)

  return {
    address: `http://localhost:${(server.address() as { port: number }).port}/aplat/`,
    close: () => {
      clearTimeout(soon)
      watcher.close()
      live.close()
      server.closeAllConnections()
      server.close()
    },
  }
}

const OPENS: Readonly<Record<string, readonly string[]>> = { darwin: ['open'], win32: ['cmd', '/c', 'start', ''] }
/** Best effort: the address stands in the terminal too. */
export const openInBrowser = (address: string) => {
  const [program, ...args] = OPENS[process.platform] ?? ['xdg-open']
  spawn(program, [...args, address], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}
