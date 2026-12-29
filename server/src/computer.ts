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
import { isWanted, readFolder } from './share/package.ts'

/** A page asks more than this only by mistake. The preload has the same for the pages of screens. */
const MOST_IN_A_SECOND = 200
const MOST_GIVEN = 6
export const MOST_BYTES = 100_000
/** Why a connection ended, for the command. */
/** A computer that sleeps or left says no goodbye. */
const LOOK_EVERY = 20_000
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
      let isThere = true
      const looking = setInterval(() => {
        if (!isThere) return socket.terminate()
        isThere = false
        socket.ping()
        // The other side cannot see a ping, and wants to know that we are there too.
        socket.send('{}')
      }, LOOK_EVERY)
      open.set(socket, device)
      socket.on('pong', () => { isThere = true })
      socket.on('close', () => {
        clearInterval(looking)
        open.delete(socket)
      })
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
  /**
   * Saves it as one that waits for a yes in the app before it uses anything, and that never gets locks or alarms: nobody here saw what a computer
   * puts here. A yes from before counts for what it had then. The versions before stay as they are.
   */
  save: (id: string, base: string | null, changes: Changes, next: Dashboard, by: string) => Promise<Published>
  zip: (id: string) => Promise<Buffer>
  isFromOthers: (id: string) => boolean
  tools: readonly Tool[]
}
type Answer = { code: number, type: string, body: string | Buffer, more?: Record<string, string> }
const json = (body: unknown, code = 200): Answer => ({ code, type: 'application/json', body: JSON.stringify(body) })
/** What one can type that an agent has too. The rest an agent does with a key of its own. */
const SHARED = Object.keys(TOOLS).filter((name) => Object.hasOwn(TYPED, name.replace('_', ' ')))

/** What the command asks besides the pages: the tools that it shares with agents, a dashboard as a zip, and to put one here. `by` is the name of the computer. Null for any other address. */
export const answerComputer = async ({ store, changesFor, save, zip, isFromOthers, tools }: Parts, method: string, path: string, body: () => Promise<string>, by: string): Promise<Answer | null> => {
  const [, tool] = path.match(/^\/computer\/tools\/([a-z_]+)$/) ?? []
  const [, id, isZip] = path.match(/^\/computer\/dashboards\/([a-z0-9-]+?)(\.zip)?$/) ?? []
  const publish = async (): Promise<Published> => {
    const { files, version, isOver } = readJson(PUBLISH, await body())
    const { files: next, dashboard } = readFolder(new Map([...readChanges(files)].flatMap(([name, bytes]) => (bytes ? [[name, bytes] as const] : []))))
    const now = (await store.list()).find((one) => one.id === id)?.version ?? null
    if (now !== null && now !== version && !isOver) {
      throw new Outdated(version === null ? `There is a dashboard "${id}" in Aplat already. Give this one another name with --as, or let it take the place of that one with --over.`
        : `"${id}" was changed in Aplat since you got or published it. Look at that first, or let yours take its place with --over. What is there now stays as a version.`)
    }
    // What no page can have never was in the folder of the command, so that it is not there says nothing.
    const changes = now === null ? next : new Map([...await changesFor(id, next)].filter(([name, bytes]) => bytes || isWanted(name)))
    return save(id, now, changes, dashboard, by)
  }
  /** The version belongs to the files, also when somebody saves at that moment. */
  const give = async (): Promise<Answer> => {
    const versionNow = async () => String((await store.open(id)).version)
    const [before, bytes, after] = [await versionNow(), await zip(id), await versionNow()]
    return before === after ? { code: 200, type: 'application/zip', body: bytes, more: { 'x-version': after, ...(isFromOthers(id) && { 'x-from-others': '1' }) } } : give()
  }
  try {
    if (tool && method === 'POST' && SHARED.includes(tool)) return json((await tools.find(({ name }) => name === tool)!.run(readJson(NAMED, await body()), by)).output)
    if (!id) return null
    if (!isDashboard(id)) return json({ problem: 'This cannot be the name of a dashboard.' }, 400)
    if (method === 'GET' && isZip) return await give()
    return method === 'POST' && !isZip ? json(await publish()) : null
  } catch (error) {
    return json({ problem: (error as Error).message }, error instanceof Outdated ? 409 : 400)
  }
}
