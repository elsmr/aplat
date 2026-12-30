import { spawn } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, readFileSync, watch } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { text as textFrom } from 'node:stream/consumers'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as v from 'valibot'
import { known as devices } from '@elsmr/eink-devices'
import { demoChoices } from '@elsmr/aplat-kit/demo'
import { demoCode } from '@elsmr/aplat-kit/demo/script'
import { NAMED, readJson, readOr } from '@elsmr/aplat-core'
import { choicesFor, readPackage } from '../server/src/dashboards/dashboard.ts'
import type { Dashboard } from '../server/src/dashboards/dashboard.ts'
import { TYPES, typed } from '../server/src/dashboards/store.ts'
import { smallestText, wordsFor } from '../server/src/mcp/look.ts'
import type { Found } from '../server/src/mcp/look.ts'
import { measure } from '../server/src/mcp/measure.js'
import { known as panels } from '../server/src/panels/panel.ts'
import { openLive } from './live.ts'
import { readLogin } from './login.ts'
import { isTrusted, trust } from './trust.ts'
import { writeOwn } from './user.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PORT = 4190
/** So many ports after the usual one are tried, for who works on more than one. */
const MOST_PORTS = 20
/** An editor saves in more than one step. */
const TOGETHER = 60
/** Of one line in the terminal. */
const LONGEST = 500
/** As for a page on a screen: it loads only itself. Its frames stay here too, so that it cannot go elsewhere with what it knows. */
const ONLY_ITSELF = "default-src 'self' 'unsafe-inline' data: blob:; base-uri 'self'; form-action 'self'"
const folderOf = (name: string) => dirname(fileURLToPath(import.meta.resolve(name)))
const KIT = folderOf('@elsmr/aplat-kit/kit.css')
const DESIGN = folderOf('@elsmr/aplat-design/tokens.css')
/** What `/aplat/` has, besides what is made here. */
const OURS: Readonly<Record<string, string>> = { page: join(ROOT, 'cli/page'), emulator: folderOf('@elsmr/eink-emulator'), design: DESIGN }

const SMALLEST = Object.fromEntries(Object.entries(panels).map(([name, panel]) => [name, smallestText(panel)]))

const textOf = (path: string) => readFileSync(join(ROOT, path), 'utf8')
/** A file of the kit that wants `require`, as a function. */
const wrapped = (name: string) => `(require, process, module) => {\n${readFileSync(join(KIT, name), 'utf8')}\n}`
/** One script, because it has to be there before the first one of the page. */
const bridgeFor = (dashboard: Dashboard) => `(() => {
const dashboard = ${JSON.stringify(dashboard)}
const openDemo = ${demoCode}
const always = [${['hold.cjs', 'keyboard.cjs', 'scroll.cjs'].map(wrapped).join(', ')}]
const preload = ${wrapped('preload.cjs')}
const [look, css] = ${JSON.stringify(['keyboard.css', 'given.css'].map((name) => readFileSync(join(KIT, name), 'utf8')))}
const measure = ${measure}
${textOf('cli/page/bridge.js')}
})()`
const withBridge = (html: string) => html.replace(/^(\s*<!doctype[^>]*>)?/i, (start) => `${start}<script src="/aplat/bridge.js"></script>`)

const portOf = (server: Server) => (server.address() as { port: number }).port
const addressOf = (server: Server) => `http://localhost:${portOf(server)}`
/** What a dashboard can do in the real home, for who has to trust it. */
const wantsOf = ({ uses, needs }: Dashboard) => [
  ...Object.entries(uses).filter(([, actions]) => actions.length).map(([app, actions]) => `${app}: ${actions.join(', ')}`),
  ...Object.values(needs).filter(({ many }) => many).map(({ kind, can }) => `Every ${kind}${can.length ? `: ${can.join(', ')}` : ', only to see'}`),
].join('\n')
const parsed = (text: string | null) => readOr(NAMED, text ?? '{}', {})

/** What the page of the emulator tells. `found` is what our own `measure` gives there. */
const SAID = v.object({
  screen: v.picklist(Object.keys(panels) as (keyof typeof panels)[]), state: v.string(), problems: v.optional(v.array(v.string())), isRestless: v.optional(v.boolean()),
  found: v.nullish(v.custom<Found>((one) => typeof one === 'object')),
})

type Answer = { type: string, body: string | Buffer, more?: Record<string, string> }
/** Null for what is not there, or not in this folder. */
const fileIn = async (folder: string, path: string): Promise<Answer | null> => {
  const at = await realpath(join(folder, path)).catch(() => null)
  const body = at?.startsWith(folder + sep) ? await readFile(at).catch(() => null) : null
  const file = typed(path, body)
  return file && { type: file.type, body: file.bytes }
}

/** Shows a dashboard as on a screen, for a browser on this computer. */
export const startDev = async (given: string, { port, say }: { port?: string, say: (text: string) => void }) => {
  if (port !== undefined && !(Number(port) >= 0 && Number(port) < 65_536)) throw new Error(`"${port}" is not a port. Take a number like ${PORT}.`)
  const folder = await realpath(resolve(given)).catch(() => { throw new Error(`There is no folder "${given}".`) })
  if (!existsSync(join(folder, 'package.json'))) throw new Error(`There is no dashboard in ${folder}: it needs a package.json. Make one with: npm create @elsmr/aplat@latest my-dashboard`)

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
  const told = async (request: IncomingMessage) => {
    const { screen, state, problems = [], found, isRestless } = readJson(SAID, await textFrom(request))
    const all = [
      ...problems, ...(found ? wordsFor(panels[screen], found) : []),
      ...(isRestless ? ['The page never comes to rest. No movement and no seconds: change something only when it is different.'] : []),
    ]
    for (const one of all) tell(`${one} [${panels[screen].name}, ${state}]`)
    return { type: TYPES['.json'], body: JSON.stringify(all) }
  }
  const answerTo = async (request: IncomingMessage, path: string): Promise<Answer | null> => {
    const [, ours, rest] = path.match(/^\/aplat\/(\w+)\/(.+)$/) ?? []
    if (path === '/aplat/') return fileIn(join(ROOT, 'cli'), 'page/emulator.html')
    if (path === '/aplat/told' && request.method === 'POST') return told(request)
    if (path === '/aplat/about.json') {
      const { problem } = await read()
      return { type: TYPES['.json'], body: JSON.stringify({ problem, devices, smallest: SMALLEST, bar: addressOf(bar) }) }
    }
    if (ours) return Object.hasOwn(OURS, ours) ? fileIn(OURS[ours], rest) : null
    if (path.startsWith('/kit/')) return fileIn(KIT, path.slice('/kit/'.length))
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

  /** What another page can never say: the name that this computer has for itself. */
  const isOurs = (request: IncomingMessage, server: Server) => {
    const hosts = ['localhost', '127.0.0.1'].map((name) => `${name}:${portOf(server)}`)
    const { host, origin } = request.headers
    return hosts.includes(host ?? '') && (origin === undefined || hosts.some((one) => origin === `http://${one}`))
  }
  const pathOf = (request: IncomingMessage) => decodeURIComponent(URL.parse(request.url ?? '/', 'http://aplat')?.pathname ?? '/')
  const send = (response: ServerResponse, answer: Answer | null, policy: string) => {
    response.writeHead(answer ? 200 : 404, { 'content-type': answer?.type ?? 'text/plain', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-dns-prefetch-control': 'off', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'content-security-policy': policy })
      .end(answer?.body ?? 'There is nothing here.')
  }
  const serverFor = (work: (request: IncomingMessage, response: ServerResponse, server: Server) => Promise<void>): Server => {
    const server = createServer((request, response) => {
      if (!isOurs(request, server)) return void response.writeHead(403).end()
      work(request, response, server).catch(() => { if (response.headersSent) response.end(); else response.writeHead(400).end() })
    })
    return server
  }

  /** The dashboard and its emulator. All that is here is made up, or in the folder. */
  const page = serverFor(async (request, response) => {
    const path = pathOf(request)
    if (path === '/aplat/changes') {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }).write(': \n\n')
      watching = [...watching, response]
      return void response.on('close', () => { watching = watching.filter((one) => one !== response) })
    }
    // Who opens the page by itself wants to see it on a screen.
    if (request.headers['sec-fetch-dest'] === 'document' && !path.startsWith('/aplat/')) return void response.writeHead(302, { location: '/aplat/' }).end()
    send(response, await answerTo(request, path).catch((error: Error) => { tell(error.message); return null }), `${ONLY_ITSELF}; frame-ancestors 'self' ${addressOf(bar)}`)
  })

  const secret = randomBytes(24).toString('base64url')
  /** Only the terminal has it, and the browser that was opened from there: not a page, and no other program or user here. */
  const isKnown = ({ headers: { 'x-aplat-key': key } }: IncomingMessage) => typeof key === 'string' && key.length === secret.length && timingSafeEqual(Buffer.from(key), Buffer.from(secret))
  const json200 = (body: object): Answer => ({ type: TYPES['.json'], body: JSON.stringify(body) })
  /** The bar around it, of another origin: the page of a dashboard cannot reach it. Only here is the way to the real home. */
  const bar = serverFor(async (request, response) => {
    const [path, { method }] = [pathOf(request), request]
    // The emulator talks to one origin. A browser keeps what is behind the #.
    if (path === '/' && request.headers.host !== new URL(addressOf(bar)).host) return void response.writeHead(302, { location: addressOf(bar) }).end()
    const answer = async (): Promise<Answer | null> => {
      if (path === '/') return fileIn(join(ROOT, 'cli'), 'page/bar.html')
      if (path === '/page/bar.js') return fileIn(join(ROOT, 'cli'), 'page/bar.js')
      if (path.startsWith('/design/')) return fileIn(DESIGN, path.slice('/design/'.length))
      if (path !== '/about.json') return null
      const { dashboard } = await read()
      return json200({ title: dashboard?.name ?? 'Aplat', page: addressOf(page), home: readLogin()?.address ?? null, wants: dashboard ? wantsOf(dashboard) : '', screens: Object.fromEntries(Object.entries(devices).map(([id, one]) => [id, one.name])) })
    }
    if (path !== '/trust' && path !== '/live') return send(response, await answer(), `${ONLY_ITSELF}; frame-src ${addressOf(page)}; frame-ancestors 'none'`)
    const problem = !isKnown(request) ? 'For Live open the address that the terminal shows.' : path === '/live' && !isTrusted(folder) ? 'Nobody trusts the code of this dashboard yet.' : null
    if (problem) return void response.writeHead(403, { 'content-type': TYPES['.json'] }).end(JSON.stringify({ problem }))
    if (path === '/live') return method === 'POST' ? live.pass(request, response) : live.begin(response)
    if (method === 'POST') trust(folder)
    send(response, json200({ isTrusted: isTrusted(folder) }), ONLY_ITSELF)
  })

  const listenAt = async (server: Server, at: number) => {
    server.listen(at, '127.0.0.1')
    return once(server, 'listening').then(() => null, (error: NodeJS.ErrnoException) => error)
  }
  /** Two next to each other, so that both are the same the next time: what a page keeps in the browser belongs to its port. */
  const listen = async (at: number, left: number): Promise<void> => {
    const first = await listenAt(bar, at)
    const problem = first ?? await listenAt(page, at && at + 1)
    if (!problem) return
    if (!first) await new Promise((done) => { bar.close(done) })
    if (problem.code !== 'EADDRINUSE') throw problem
    if (!left) throw new Error(`Something else uses port ${at} or ${at + 1}. Take another one: npx @elsmr/aplat dev --port 5000`)
    return listen(at + 2, left - 1)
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

  return {
    /** With what opens the real home behind the #, for who has one. */
    address: `${addressOf(bar)}/${readLogin() ? `#${secret}` : ''}`,
    /** Only the emulator, with nothing but Demo. */
    page: `${addressOf(page)}/aplat/`,
    close: () => {
      clearTimeout(soon)
      watcher.close()
      live.close()
      for (const server of [bar, page]) {
        server.closeAllConnections()
        server.close()
      }
    },
  }
}

const OPENS: Readonly<Record<string, readonly string[]>> = { darwin: ['open'], win32: ['cmd', '/c', 'start', ''] }
/** Best effort: the address stands in the terminal too. What a program is started with everybody on this computer can see, so a file that only the user can read leads there. */
export const openInBrowser = (address: string) => {
  const [program, ...args] = OPENS[process.platform] ?? ['xdg-open']
  const start = address.includes('#') ? writeOwn('open.html', `<!doctype html><meta charset="utf-8"><title>Aplat</title><script>location.replace(${JSON.stringify(address)})</script>`) : address
  spawn(program, [...args, start], { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}
