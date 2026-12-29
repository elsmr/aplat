/**
 * Whole flows from the outside. Each file starts its own Aplat, so one can run alone and all can run together, in the root of the project:
 *
 *     node --test --test-force-exit 'e2e/*.test.ts'
 *
 * It needs the packages of `server/` and the app, built with `bun run build` in `app/`.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { openNews } from './news.ts'

const SERVER = fileURLToPath(new URL('../server/', import.meta.url))
export const fromServer = createRequire(`${SERVER}package.json`)
const ELECTRON: string = fromServer('electron')
/** Enough to see why something did not happen. */
const LAST_LINES = 25
/** Aplat takes who says this for another computer at home, which is where people are. */
export const ELSEWHERE = { 'x-forwarded-for': '192.0.2.1' }

export type Aplat = Awaited<ReturnType<typeof startAplat>>

/** Below the ports that a computer gives to its own connections, so nobody takes it between this look and the start. */
const freePort = async (): Promise<number> => {
  const port = 20_000 + randomInt(10_000)
  const probe = createServer().listen(port)
  const isFree = await once(probe, 'listening').then(() => true, () => false)
  probe.close()
  return isFree ? port : freePort()
}

const running = new Set<ReturnType<typeof spawn>>()
process.on('exit', () => { for (const one of running) one.kill('SIGKILL') })
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1))

/** Another program with the Electron of the server. It keeps what a browser keeps in `folder`, away from the Aplat of this computer. */
export const startElectron = (folder: string, given: readonly string[], hasChannel = false) => {
  const child = spawn(ELECTRON, [...given, `--user-data-dir=${folder}/electron`], { stdio: ['ignore', 'pipe', 'pipe', ...(hasChannel ? ['ipc' as const] : [])] })
  running.add(child)
  const gone = once(child, 'exit').finally(() => running.delete(child))
  return { child, gone }
}

/** An Aplat of its own, as people start it: a program with a port and a folder. All that a test knows of it comes from the outside. */
export const startAplat = async (settings: object = {}) => {
  const folder = mkdtempSync(`${tmpdir()}/aplat-e2e-`)
  const file = `${folder}/screens.json`
  const port = await freePort()
  const news = openNews()
  let said: readonly string[] = []
  const explain = () => `\n${said.slice(-LAST_LINES).join('\n')}`
  const until = <T>(what: string, look: () => T | Promise<T>, most?: number) => news.until(what, look, most, explain)

  const start = async (ready = /Ready on port/) => {
    const { child, gone } = startElectron(folder, [SERVER, file])
    const from = said.length
    for (const stream of [child.stdout!, child.stderr!]) createInterface(stream).on('line', (line) => {
      said = [...said, line]
      news.tell()
    })
    const isGone = gone.then(() => { throw new Error(`Aplat stopped.${explain()}`) })
    await Promise.race([isGone, until('Aplat is ready', () => said.slice(from).some((line) => ready.test(line)))])
    isGone.catch(() => {})
    return { child, gone }
  }
  writeFileSync(file, JSON.stringify({ port, screens: [], ...settings }))
  let program = await start()
  const stop = async () => {
    program.child.kill('SIGKILL')
    await program.gone
  }

  /** The first line of its log with this, as soon as it is there. With `from`, one that comes after so many lines. */
  const says = (words: RegExp, from = 0) => until(`Aplat says ${words}`, () => said.slice(from).map((line) => line.match(words)).find(Boolean))
  const lines = () => said.length
  /** The code that somebody asked for after so many lines. */
  const codeAfter = async (from: number) => (await says(/The code is ([A-Z]{4}-[A-Z]{4})/, from))[1]

  const at = (path: string) => `http://127.0.0.1:${port}/${path}`
  const comeIn = async () => {
    const from = lines()
    const post = (path: string, body = '') => fetch(at(path), { method: 'POST', body, headers: ELSEWHERE, redirect: 'manual' })
    await post('door/code')
    const { status, headers } = await post('door', `code=${await codeAfter(from)}`)
    assert.equal(status, 303)
    return headers.get('set-cookie')!.split(';')[0]
  }
  let cookie: Promise<string> | undefined
  /** As a browser on another computer, that typed its code once. */
  const get = async (path: string, options: RequestInit = {}) => fetch(at(path), { ...options, headers: { ...ELSEWHERE, cookie: await (cookie ??= comeIn()) } })
  const ask = async (path: string, body?: object, method = body ? 'POST' : 'GET') => {
    const answer = await get(`api/${path}`, { method, body: body && JSON.stringify(body) })
    const text = await answer.text()
    assert.equal(answer.status, 200, `${method} ${path}: ${text}`)
    return JSON.parse(text)
  }
  return {
    port, folder, file, news, until, says, lines, codeAfter, at, get, ask, stop,
    read: (name: string) => readFileSync(`${folder}/${name}`, 'utf8'),
    /** Without a goodbye, as when the power is gone. `ready` is what it says when it is there. */
    startAgain: async (ready?: RegExp) => {
      await stop()
      program = await start(ready)
    },
    [Symbol.asyncDispose]: async () => {
      await stop()
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}
