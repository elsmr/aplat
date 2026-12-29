import type { WebSocket } from 'ws'
import * as v from 'valibot'
import { PUBLISH, TOOLS, TYPED } from './commands.ts'
import type { Published } from './commands.ts'
import { NAMED, readJson } from './contract.ts'
import { REFUSED, openBridge } from './bridge.ts'
import type { Gets, Wire } from './bridge.ts'
import { isDashboard, readChanges, readPackage } from './dashboards/dashboard.ts'
import type { Changes, Dashboard } from './dashboards/dashboard.ts'
import { Outdated } from './dashboards/store.ts'
import type { Store } from './dashboards/store.ts'
import type { Tool } from './mcp/mcp.ts'
import { readFolder } from './share/package.ts'

/** A page asks more than this only by mistake. The preload has the same for the pages of screens. */
const MOST_IN_A_SECOND = 200
const MOST_GIVEN = 6
export const MOST_BYTES = 100_000
/** Why a connection ended, for the command. */
const REMOVED = 4001
const WRONG = 4002

/** What a computer sends after its package: `n` when it waits for an answer. */
const ASKED = v.object({ what: v.string(), given: v.optional(v.pipe(v.array(v.unknown()), v.maxLength(MOST_GIVEN)), []), n: v.optional(v.pipe(v.number(), v.integer())) })

/**
 * The pages that somebody makes on another computer with `aplat dev`, and that see this home. Each has a connection of its own: first it says
 * its package.json, and from then on it is as a page on a screen, with the names of `preload.cjs`. `getsFor` says what a dashboard may have.
 */
export const openComputers = (getsFor: (dashboard: Dashboard) => Gets) => {
  const open = new Map<WebSocket, string>()

  const begin = (socket: WebSocket, about: string) => {
    const ons = new Map<string, (...given: unknown[]) => void>()
    const handles = new Map<string, (...given: unknown[]) => unknown>()
    const send = (told: object) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(told)) }
    const wire: Wire = { on: (what, fn) => { ons.set(what, fn) }, handle: (what, fn) => { handles.set(what, fn) }, tell: (what, ...news) => send({ what, news }) }
    const nothing = () => {}
    const bridge = openBridge(getsFor(readPackage(about)), wire, { hear: nothing, refused: nothing, sawHome: nothing, sawAnswer: nothing, showsStatus: nothing, hasPages: nothing })
    socket.on('close', bridge.close)
    return async (text: string) => {
      const { what, given, n } = readJson(ASKED, text)
      if (n === undefined) return ons.get(what)?.(...given)
      try {
        send({ n, answer: await Promise.resolve(handles.get(what)?.(...given) ?? { problem: REFUSED }) })
      } catch (error) {
        send({ n, answer: { problem: (error as Error).message } })
      }
    }
  }

  return {
    /** `device` is who it is, as one can remove it. */
    meet: (socket: WebSocket, device: string) => {
      let hear: ReturnType<typeof begin> | null = null
      let second = { start: 0, count: 0 }
      open.set(socket, device)
      socket.on('close', () => open.delete(socket))
      socket.on('error', () => socket.terminate())
      socket.on('message', async (data) => {
        // One that was removed can still send until its connection is closed.
        if (!open.has(socket)) return
        const now = performance.now()
        second = now - second.start > 1000 ? { start: now, count: 1 } : { ...second, count: second.count + 1 }
        try {
          if (second.count > MOST_IN_A_SECOND) throw new Error('Too much at once.')
          if (hear) await hear(String(data))
          else hear = begin(socket, String(data))
        } catch (error) {
          // A reason has at most 123 bytes.
          socket.close(WRONG, (error as Error).message.replace(/[^ -~]/g, '').slice(0, 120))
        }
      })
    },
    /** It may not come in any more, so what it has open ends too. */
    remove: (device: string) => {
      for (const [socket, one] of open) if (one === device) {
        open.delete(socket)
        socket.close(REMOVED, 'This computer was removed in Aplat.')
      }
    },
  }
}

type Parts = {
  store: Pick<Store, 'list' | 'open'>
  /** What has to change so that it has these files, without the pictures and choices of this home. */
  changesFor: (id: string, files: Changes & ReadonlyMap<string, Buffer>) => Promise<Changes>
  /** Saves it, and shows it where it is already. */
  save: (id: string, base: string | null, changes: Changes, by: string) => Promise<string>
  zip: (id: string) => Promise<Buffer>
  /** Marks one that came from somebody else, so that it waits for a yes in the app. */
  mark: (id: string) => Promise<void>
  isWaiting: (id: string) => boolean
  tools: readonly Tool[]
}
type Answer = { code: number, type: string, body: string | Buffer, more?: Record<string, string> }
const json = (body: unknown, code = 200): Answer => ({ code, type: 'application/json', body: JSON.stringify(body) })
/** What one can type that an agent has too. The rest an agent does with a key of its own. */
const SHARED = Object.keys(TOOLS).filter((name) => Object.hasOwn(TYPED, name.replace('_', ' ')))

/** What the command asks besides the pages: the tools that it shares with agents, a dashboard as a zip, and to put one here. `by` is the name of the computer. Null for any other address. */
export const answerComputer = async ({ store, changesFor, save, zip, mark, isWaiting, tools }: Parts, method: string, path: string, body: () => Promise<string>, by: string): Promise<Answer | null> => {
  const [, tool] = path.match(/^\/computer\/tools\/([a-z_]+)$/) ?? []
  const [, id, isZip] = path.match(/^\/computer\/dashboards\/([a-z0-9-]+?)(\.zip)?$/) ?? []
  const publish = async (): Promise<Published> => {
    const { files, version, isOver, isFromOthers } = readJson(PUBLISH, await body())
    const next = readFolder(new Map([...readChanges(files)].flatMap(([name, bytes]) => (bytes ? [[name, bytes] as const] : [])))).files
    const now = (await store.list()).find((one) => one.id === id)?.version ?? null
    if (now !== null && now !== version && !isOver) {
      throw new Outdated(version === null ? `There is a dashboard "${id}" in Aplat already. Give this one another name with --as, or let it take the place of that one with --over.`
        : `"${id}" was changed in Aplat since you got or published it. Look at that first, or let yours take its place with --over. What is there now stays as a version.`)
    }
    if (isFromOthers && now === null) await mark(id)
    return { version: await save(id, now, now === null ? next : await changesFor(id, next), by), isWaiting: isWaiting(id) }
  }
  try {
    if (tool && method === 'POST' && SHARED.includes(tool)) return json((await tools.find(({ name }) => name === tool)!.run(readJson(NAMED, await body()), by)).output)
    if (!id) return null
    if (!isDashboard(id)) return json({ problem: 'This cannot be the name of a dashboard.' }, 400)
    if (method === 'GET' && isZip) return { code: 200, type: 'application/zip', body: await zip(id), more: { 'x-version': String((await store.open(id)).version) } }
    return method === 'POST' && !isZip ? json(await publish()) : null
  } catch (error) {
    return json({ problem: (error as Error).message }, error instanceof Outdated ? 409 : 400)
  }
}
