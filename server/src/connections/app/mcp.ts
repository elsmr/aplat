import { MOST_FOR_PICTURE, PICTURES, bytesOf, typeOf } from '../../things/kinds.ts'
import type { Action, KnownAction, Offer } from '../../things/kinds.ts'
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

const answerIn = async (door: Door, response: Response, id: number): Promise<Json | null> => {
  const isOurs = (message: unknown): message is Json => Object(message).jsonrpc === '2.0' && (Object(message).id === id || (Object(message).error !== undefined && Object(message).id == null))
  if (typeOf(response) === 'text/event-stream' && response.body) {
    for await (const message of messagesIn(door, response.body)) if (isOurs(message)) return message
    return null
  }
  const message = readText(door, (await bytesOf(response)).toString())
  return isOurs(message) ? message : null
}

/** Every address in an answer that can be one of the app itself. */
const addressesIn = (value: unknown, origin: string): string[] => (typeof value === 'string' ? (/^\/(?!\/)/.test(value) || value.startsWith(`${origin}/`) ? [value] : [])
  : typeof value === 'object' && value !== null ? Object.values(value).flatMap((one) => addressesIn(one, origin)) : [])

/** One of the parts that a tool answers with. */
const partOf = (door: Door, { type, text, data, mimeType, resource, uri, name }: Json) => {
  if (type === 'text') return readText(door, String(text))
  if (type === 'image' && PICTURES.includes(mimeType as string)) return `data:${mimeType};base64,${data}`
  if (type === 'resource') return readText(door, String(Object(resource).text ?? ''))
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
    if (answer.error) throw new Error(String(Object(answer.error).message ?? 'The app says that something is wrong.').slice(0, 300))
    return { response, result: Object(answer.result) as Json }
  }

  const nameOf = (info: unknown) => String(Object(info).title ?? Object(info).name ?? '').trim().slice(0, MOST_FOR_NAME)
  const greet = async (): Promise<Talk> => {
    const { response, result } = await send(null, 'initialize', { protocolVersion: GREETS, capabilities: {}, clientInfo: CLIENT })
    if (typeof result.protocolVersion !== 'string') throw new NotMcp('This is not an MCP server.')
    const talk = { version: result.protocolVersion, session: response.headers.get('mcp-session-id'), isAlone: false, name: nameOf(result.serverInfo) }
    await send(talk, 'notifications/initialized', {}, true)
    return talk
  }
  const discover = async (): Promise<Talk> => {
    const talk = { version: EACH_ALONE, session: null, isAlone: true, name: '' }
    const { result } = await send(talk, 'server/discover')
    if (!Array.isArray(result.supportedVersions)) throw new NotMcp('This is not an MCP server.')
    return { ...talk, name: nameOf(Object(result._meta)['io.modelcontextprotocol/serverInfo']) }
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

  const tools = async (cursor?: string, page = 1): Promise<Json[]> => {
    const { tools: some, nextCursor } = await request('tools/list', cursor ? { cursor } : {})
    if (!Array.isArray(some)) throw new Error('The app sent something strange.')
    return nextCursor && page < MOST_PAGES ? [...some, ...await tools(nextCursor as string, page + 1)] : some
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
        const { readOnlyHint } = Object(annotations)
        return {
          name: String(name), what: String(description ?? title ?? ''), input: Object(inputSchema), changes: readOnlyHint !== true, ...(outputSchema ? { output: outputSchema } : {}),
          effect: () => (readOnlyHint === true ? 'looks' : readOnlyHint === false ? 'changes' : 'unknown'),
        }
      })
      hasOwnPictures = own.some(({ name }) => name === GET_PICTURE.name)
      return hasOwnPictures ? own : [...own, GET_PICTURE]
    },
    call: async (action, input) => {
      if (action === GET_PICTURE.name && !hasOwnPictures) return picture(Object(input).address)
      const { content, structuredContent, isError, resultType } = await request('tools/call', { name: action, arguments: Object(input) })
      if (resultType === 'input_required') throw new Error('The app asks something back, and a page cannot answer that.')
      const parts = (Array.isArray(content) ? content : []).map((one) => partOf(door, Object(one)))
      if (isError) throw new Error(withoutKey(door, parts.map((one) => (typeof one === 'string' ? one : JSON.stringify(one))).join(' ')).slice(0, 300) || 'The app could not do this.')
      const answer = structuredContent ?? (parts.length > 1 ? parts : parts[0] ?? null)
      named = new Set([...named, ...addressesIn(answer, new URL(door.url).origin)].slice(-MOST_NAMED))
      return answer
    },
  }
}
