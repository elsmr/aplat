import * as v from 'valibot'
import { LOOSELY, maybe, read, whatFits } from '@elsmr/aplat-core'
import { MOST_FOR_PICTURE, PICTURES, bytesOf, typeOf } from '../../things/connection.ts'
import type { Action, KnownAction, Offer } from '../../things/connection.ts'
import { Refused, ask, pictureText, readText, withoutKey } from './web.ts'
import type { Door } from './web.ts'

/** Until this version a client greets first and may get a session. */
const GREETS = '2025-11-25'
/** From this one on, every request says all by itself. */
const EACH_ALONE = '2026-07-28'
const CLIENT = { name: 'Aplat', version: '1' }
const MOST_PAGES = 20
const MOST_FOR_NAME = 40
const MOST_NAMED = 5000
const GET_PICTURE: Action = {
  name: 'get_picture', changes: false,
  what: 'A picture that an answer of this app names with an address of the app itself, like a poster "/images/1". Gives it as the address for an img.',
  input: { type: 'object', properties: { address: { type: 'string', description: 'As it is in the answer.' } }, required: ['address'] },
}

/** How to talk to this server. */
type Talk = { version: string, session: string | null, isAlone: boolean, name: string }
type Json = Readonly<Record<string, unknown>>

/** What we read of the answers of a server. Everything else in them is passed over. */
const TEXT = maybe(v.string())
const ANSWER = v.object({ jsonrpc: v.literal('2.0'), id: v.optional(v.unknown()), error: v.nullish(v.pipe(LOOSELY, v.object({ message: TEXT }))), result: v.optional(LOOSELY, {}) })
type Answer = v.InferOutput<typeof ANSWER>
const ABOUT = maybe(v.object({ title: TEXT, name: TEXT }))
const GREETED = v.object({ protocolVersion: v.string(), serverInfo: ABOUT })
const SERVER = 'io.modelcontextprotocol/serverInfo'
const DISCOVERED = v.object({ supportedVersions: v.array(v.unknown()), _meta: maybe(v.object({ [SERVER]: ABOUT })) })
const TOOLS = v.object({
  nextCursor: TEXT,
  tools: whatFits(v.object({ name: v.string(), title: TEXT, description: TEXT, inputSchema: v.optional(LOOSELY, {}), outputSchema: maybe(LOOSELY), annotations: maybe(v.object({ readOnlyHint: maybe(v.boolean()) })) })),
})
const PART = v.pipe(LOOSELY, v.object({ type: TEXT, text: TEXT, data: TEXT, mimeType: TEXT, uri: TEXT, name: TEXT, resource: maybe(v.object({ text: TEXT })) }))
const CALLED = v.object({ content: maybe(v.array(PART)), structuredContent: v.optional(v.unknown()), isError: maybe(v.boolean()), resultType: TEXT })

/** It answered, but not as an MCP server. */
export class NotMcp extends Error {}
/** The server does not know our session any more. */
class Forgotten extends Error {}

/** The messages in a stream, one by one. Whoever stops reading closes the stream. */
async function* messagesIn(door: Door, body: AsyncIterable<Uint8Array>) {
  const decoder = new TextDecoder()
  let [rest, size] = ['', 0]
  const dataOf = (event: string) => event.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5)).join('\n')
  for await (const part of body) {
    size += part.length
    if (size > MOST_FOR_PICTURE) throw new Error('This is too much to load.')
    const events = (rest + decoder.decode(part, { stream: true })).split(/\r?\n\r?\n/)
    rest = events.pop()!
    for (const event of events) yield readText(door, dataOf(event))
  }
  yield readText(door, dataOf(rest))
}

const answerIn = async (door: Door, response: Response, id: number): Promise<Answer | null> => {
  const ours = (message: unknown) => {
    const told = v.safeParse(ANSWER, message)
    return told.success && (told.output.id === id || (told.output.error && (told.output.id ?? null) === null)) ? told.output : null
  }
  if (typeOf(response) === 'text/event-stream' && response.body) {
    for await (const message of messagesIn(door, response.body)) {
      const answer = ours(message)
      if (answer) return answer
    }
    return null
  }
  return ours(readText(door, (await bytesOf(response)).toString()))
}

/** Every address in an answer that can be one of the app itself. */
const addressesIn = (value: unknown, origin: string): string[] => (typeof value === 'string' ? (/^\/(?!\/)/.test(value) || value.startsWith(`${origin}/`) ? [value] : [])
  : typeof value === 'object' && value !== null ? Object.values(value).flatMap((one) => addressesIn(one, origin)) : [])

/** One of the parts that a tool answers with. */
const partOf = (door: Door, { type, text, data, mimeType, resource, uri, name }: v.InferOutput<typeof PART>) => {
  if (type === 'text') return readText(door, text ?? '')
  if (type === 'image' && PICTURES.includes(mimeType ?? '')) return `data:${mimeType};base64,${data}`
  if (type === 'resource') return readText(door, resource?.text ?? '')
  if (type === 'resource_link') return { uri, name }
  return null
}

/** Speaks MCP over Streamable HTTP, old and new. */
export const openMcp = (door: Door, signal?: AbortSignal): Offer & { name: () => Promise<string> } => {
  let talking: Promise<Talk> | null = null
  let count = 0
  let named: ReadonlySet<string> = new Set()
  let hasOwnPictures = false

  const send = async (talk: Talk | null, method: string, params: Json = {}, isNotice = false) => {
    const id = ++count
    const about = { 'io.modelcontextprotocol/protocolVersion': talk?.version, 'io.modelcontextprotocol/clientInfo': CLIENT, 'io.modelcontextprotocol/clientCapabilities': {} }
    const response = await ask(door, new URL(door.url), {
      method: 'POST', signal,
      headers: {
        accept: 'application/json, text/event-stream',
        ...(talk && { 'mcp-protocol-version': talk.version }), ...(talk?.session && { 'mcp-session-id': talk.session }),
        ...(talk?.isAlone && { 'mcp-method': method, ...(params.name ? { 'mcp-name': String(params.name) } : {}) }),
      },
      body: { jsonrpc: '2.0', ...(!isNotice && { id }), method, params: talk?.isAlone ? { ...params, _meta: about } : params },
    })
    if (talk?.session && [400, 404].includes(response.status)) {
      await response.body?.cancel()
      throw new Forgotten('The app forgot us.')
    }
    if (isNotice) {
      await response.body?.cancel()
      return { response, result: {} }
    }
    const answer = await answerIn(door, response, id)
    if (!answer) throw new NotMcp(`This is not an MCP server, it answered ${response.status}.`)
    if (answer.error) throw new Error((answer.error.message ?? 'The app says that something is wrong.').slice(0, 300))
    return { response, result: answer.result }
  }

  const nameOf = (about: v.InferOutput<typeof ABOUT> | undefined) => (about?.title ?? about?.name ?? '').trim().slice(0, MOST_FOR_NAME)
  const greet = async (): Promise<Talk> => {
    const { response, result } = await send(null, 'initialize', { protocolVersion: GREETS, capabilities: {}, clientInfo: CLIENT })
    const told = v.safeParse(GREETED, result)
    if (!told.success) throw new NotMcp('This is not an MCP server.')
    const talk = { version: told.output.protocolVersion, session: response.headers.get('mcp-session-id'), isAlone: false, name: nameOf(told.output.serverInfo) }
    await send(talk, 'notifications/initialized', {}, true)
    return talk
  }
  const discover = async (): Promise<Talk> => {
    const talk = { version: EACH_ALONE, session: null, isAlone: true, name: '' }
    const { result } = await send(talk, 'server/discover')
    const told = v.safeParse(DISCOVERED, result)
    if (!told.success) throw new NotMcp('This is not an MCP server.')
    return { ...talk, name: nameOf(told.output._meta?.[SERVER]) }
  }
  const start = () => {
    const started = greet().catch((error) => {
      if (error instanceof Refused) throw error
      return discover().catch(() => { throw error })
    })
    talking = started
    started.catch(() => { if (talking === started) talking = null })
    return started
  }
  const request = async (method: string, params: Json): Promise<Json> => {
    const before = talking ?? start()
    try {
      return (await send(await before, method, params)).result
    } catch (error) {
      if (!(error instanceof Forgotten)) throw error
      if (talking === before) talking = null
      return (await send(await (talking ?? start()), method, params)).result
    }
  }

  const tools = async (cursor?: string, page = 1): Promise<v.InferOutput<typeof TOOLS>['tools']> => {
    const { tools: some, nextCursor } = read(TOOLS, await request('tools/list', cursor ? { cursor } : {}), 'The app sent something strange.')
    return nextCursor && page < MOST_PAGES ? [...some, ...await tools(nextCursor, page + 1)] : some
  }

  /** Only what the app named itself: a page may not look around in the app with our key. */
  const picture = async (address: unknown) => {
    if (typeof address !== 'string' || !named.has(address)) throw new Error('No answer of this app named this picture.')
    const answer = await ask(door, new URL(address, door.url), { headers: { accept: PICTURES.join(', ') }, signal })
    if (answer.ok && PICTURES.includes(typeOf(answer))) return pictureText(typeOf(answer), await bytesOf(answer))
    await answer.body?.cancel()
    throw new Error('This is not a picture that a page can show.')
  }

  return {
    name: async () => (await (talking ?? start())).name,
    actions: async () => {
      const own = (await tools()).map(({ name, title, description, inputSchema, outputSchema, annotations }): KnownAction => {
        const readOnlyHint = annotations?.readOnlyHint
        return {
          name, what: description ?? title ?? '', input: inputSchema, changes: readOnlyHint !== true, ...(outputSchema ? { output: outputSchema } : {}),
          effect: () => (readOnlyHint === true ? 'looks' : readOnlyHint === false ? 'changes' : 'unknown'),
        }
      })
      hasOwnPictures = own.some(({ name }) => name === GET_PICTURE.name)
      return hasOwnPictures ? own : [...own, GET_PICTURE]
    },
    call: async (action, input) => {
      if (action === GET_PICTURE.name && !hasOwnPictures) return picture(Object(input).address)
      const { content, structuredContent, isError, resultType } = read(CALLED, await request('tools/call', { name: action, arguments: Object(input) }), 'The app sent something strange.')
      if (resultType === 'input_required') throw new Error('The app asks something back, and a page cannot answer that.')
      const parts = (content ?? []).map((one) => partOf(door, one))
      if (isError) throw new Error(withoutKey(door, parts.map((one) => (typeof one === 'string' ? one : JSON.stringify(one))).join(' ')).slice(0, 300) || 'The app could not do this.')
      const answer = structuredContent ?? (parts.length > 1 ? parts : parts[0] ?? null)
      named = new Set([...named, ...addressesIn(answer, new URL(door.url).origin)].slice(-MOST_NAMED))
      return answer
    },
  }
}
