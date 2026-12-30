import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import * as v from 'valibot'
import { maybe, read, readJson, readOr } from '@elsmr/aplat-core'
import { PUBLISHED, TOOLS, USES } from './commands.ts'
import type { Publish, Published, ToolInput, ToolOutput, UseName } from './commands.ts'

/** What went wrong, for a program. The README says each. */
export type Reason = 'wrong-input' | 'offline' | 'not-aplat' | 'outdated' | 'signed-out' | 'refused' | 'changed'
/** All that fails here fails with this. Its message is a sentence for a person. */
export class AplatError extends Error {
  override name = 'AplatError'
  reason: Reason
  constructor(reason: Reason, message: string) {
    super(message)
    this.reason = reason
  }
}
/** What `work` cannot read is wrong for this reason. `says` when the sentence is of no use to a person. */
const orFail = <T>(reason: Reason, work: () => T, says?: string): T => {
  try {
    return work()
  } catch (error) {
    throw new AplatError(reason, says ?? (error as Error).message)
  }
}

/** The key opens an Aplat, so it belongs where only its owner can read it. */
export const LOGIN = v.object({ address: v.string(), key: v.string() })
export type Login = v.InferOutput<typeof LOGIN>

const PORT = 4180
const LOOK_AGAIN = 1500
const PROBLEM = v.object({ problem: maybe(v.string()) })
const ASKED = v.object({ id: v.string(), sign: v.string() })
const STATE = v.object({ state: v.string() })

/** As someone types it, like 192.168.0.5. Without a port it is that of Aplat. */
const addressIn = (typed: string): string => {
  const text = String(typed).trim()
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `http://${text}`)
  if (!url?.hostname || url.username || url.password || !text) throw new AplatError('wrong-input', 'Give the address at which you open Aplat, like 192.168.0.5:4180.')
  const hasPort = url.port !== '' || url.protocol === 'https:' || /:80\/?$/.test(text)
  return `${url.protocol}//${url.hostname}${hasPort ? (url.port && `:${url.port}`) : `:${PORT}`}`
}

type Options = { method?: string, body?: object, signal?: AbortSignal }
/** The key goes nowhere else, also when something sends us on. */
const ask = async ({ address, key }: Omit<Login, 'key'> & { key?: string }, path: string, { method = 'GET', body, signal }: Options = {}): Promise<Response> => {
  const answer = await fetch(`${address}${path}`, { method, signal, redirect: 'error', headers: key ? { authorization: `Bearer ${key}` } : {}, ...(body && { body: JSON.stringify(body) }) })
    .catch(() => { signal?.throwIfAborted(); throw new AplatError('offline', `There is no Aplat that answers at ${address}.`) })
  if (answer.ok) return answer
  const { problem } = readOr(PROBLEM, await answer.text(), { problem: null })
  if (problem === null) throw notAplat(address)
  if (answer.status === 401) throw new AplatError('signed-out', `This key does not open ${address}, or not any more: somebody can take it out in the app. Ask again to sign in.`)
  if (answer.status === 404) throw new AplatError('outdated', `The Aplat at ${address} does not know this, so it is older than this program. Update it.`)
  throw new AplatError(answer.status === 409 ? 'changed' : 'refused', problem)
}
const notAplat = (address: string) => new AplatError('not-aplat', `What answers at ${address} is not an Aplat. Is the address right?`)
const readAnswer = async <const S extends v.GenericSchema>(schema: S, answer: Response, address: string): Promise<v.InferOutput<S>> => {
  const text = await answer.text()
  const told = orFail('not-aplat', () => readJson(v.unknown(), text), notAplat(address).message)
  return orFail('outdated', () => read(schema, told), `The Aplat at ${address} answers in another way than this program knows. Update the older of the two.`)
}

type Asking = {
  /** Who asks, as a person sees it in the app. */
  name: string
  /** Hears what a person has to do now: say yes to the one with this sign, on this page of the app. */
  say: (what: { sign: string, page: string }) => void
  /** Stops waiting. Then it fails as `fetch` does. */
  signal?: AbortSignal
}
/** Asks to come in, and waits until somebody says yes in the app. */
export const signIn = async (address: string, { name, say, signal }: Asking): Promise<Login> => {
  const mine = { address: addressIn(address), key: randomBytes(32).toString('base64url') }
  // Only the hash, because the first request comes before anybody knows who answers there.
  const asked = await ask({ address: mine.address }, '/door/computers', { method: 'POST', body: { name, hash: createHash('sha256').update(mine.key).digest('hex') }, signal })
  const { id, sign } = await readAnswer(ASKED, asked, mine.address).catch(() => { throw notAplat(mine.address) })
  say({ sign, page: `${mine.address}/settings/access` })
  for (;;) {
    await wait(LOOK_AGAIN, undefined, { signal })
    const answer = await ask(mine, `/door/computers/${id}`, { signal }).catch((error) => { throw error.reason === 'outdated' ? new AplatError('refused', 'Nobody said yes in time. Ask again.') : error })
    const { state } = await readAnswer(STATE, answer, mine.address)
    if (state === 'no') throw new AplatError('refused', 'Somebody said no in Aplat.')
    if (state === 'yes') return mine
  }
}

/** By their path. A text is as good as its bytes. */
type Files = ReadonlyMap<string, Uint8Array | string> | Readonly<Record<string, Uint8Array | string>>
type Given<Name extends UseName> = {} extends ToolInput<Name> ? [input?: ToolInput<Name>] : [input: ToolInput<Name>]
const entriesOf = (files: Files) => [...(files instanceof Map ? files : Object.entries(files))] as readonly (readonly [string, Uint8Array | string])[]

/** The way into one Aplat. It asks nothing until somebody uses it, and remembers nothing. */
export const connect = ({ address: given, key }: Login) => {
  const login = { address: addressIn(given), key }
  const { address } = login
  return {
    address,
    /** Does one of the list, and gives its answer. */
    use: async <Name extends UseName>(name: Name, ...[input]: Given<Name>): Promise<ToolOutput<Name>> => {
      if (!USES.includes(name)) throw new AplatError('wrong-input', `There is no "${name}", only: ${USES.join(', ')}.`)
      const body = orFail('wrong-input', () => read(TOOLS[name].input, input ?? {})) as object
      return await readAnswer(TOOLS[name].output, await ask(login, `/computer/tools/${name}`, { method: 'POST', body }), address) as ToolOutput<Name>
    },
    /** Puts the files of a dashboard in it, as a new version. `version` is the one that they began from, null for a new dashboard. */
    publish: async (id: string, { files, version, overwrite = false, isFromOthers = false }: { files: Files, version: string | null, overwrite?: boolean, isFromOthers?: boolean }): Promise<Published> => {
      const body: Publish = { version, isOver: overwrite, isFromOthers, files: Object.fromEntries(entriesOf(files).map(([path, file]) => [path, typeof file === 'string' ? file : { base64: Buffer.from(file).toString('base64') }])) }
      return readAnswer(PUBLISHED, await ask(login, `/computer/dashboards/${encodeURIComponent(id)}`, { method: 'POST', body }), address)
    },
    /** The newest version of a dashboard, as the bytes of a zip. */
    download: async (id: string): Promise<{ zip: Uint8Array, version: string, isFromOthers: boolean }> => {
      const answer = await ask(login, `/computer/dashboards/${encodeURIComponent(id)}.zip`)
      const version = answer.headers.get('x-version')
      if (!version) throw notAplat(address)
      return { zip: new Uint8Array(await answer.arrayBuffer()), version, isFromOthers: answer.headers.has('x-from-others') }
    },
    /** It forgets this key. */
    signOut: async (): Promise<void> => { await ask(login, '/computer', { method: 'DELETE' }) },
  }
}
export type Connected = ReturnType<typeof connect>
