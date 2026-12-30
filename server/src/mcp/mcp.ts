import type { IncomingHttpHeaders } from 'node:http'
import * as v from 'valibot'
import { TOOLS } from '@elsmr/aplat-api'
import type { CONTENT, ToolInput, ToolName, ToolOutput } from '@elsmr/aplat-api'
import { LOOSELY, jsonSchemaOf, read, readOr } from '@elsmr/aplat-core'
import { isNameOfAplat } from '../names.ts'

export type Content = v.InferOutput<typeof CONTENT>
/** What does the work of each tool in `commands.ts`. `run` fails with a sentence that says what to do, `client` is the name that the agent gives itself, and `tell` says it to an agent. */
export type Doers = { [Name in ToolName]: { run: (input: ToolInput<Name>, client: string | null) => Promise<ToolOutput<Name>>, tell: (output: ToolOutput<Name>) => readonly Content[] } }
/** One of them, whichever it is. */
export type Tool = { name: ToolName, run: (input: Readonly<Record<string, any>>, client: string | null) => Promise<{ output: unknown, content: readonly Content[] }> }
/** All of them, each with its input checked. */
export const toolsFrom = (doers: Partial<Doers>): readonly Tool[] => (Object.keys(TOOLS) as ToolName[]).filter((name) => doers[name]).map((name) => {
  const { run, tell } = doers[name] as unknown as { run: (input: unknown, client: string | null) => Promise<unknown>, tell: (output: unknown) => readonly Content[] }
  return { name, run: async (input, client) => {
    const output = await run(read(TOOLS[name].input, input), client)
    return { output, content: tell(output) }
  } }
})
export const say = (...lines: readonly string[]): Content[] => [{ type: 'text', text: lines.join('\n') }]
type Answer = { code: number, body: object | null, more?: Record<string, string> }

/** Since this version a request says all about itself. The ones before start with `initialize` and then have a session. */
const NEWEST = '2026-07-28'
const OLDER = ['2025-11-25', '2025-06-18', '2025-03-26']
const META = 'io.modelcontextprotocol/'
const SERVER = { name: 'aplat', title: 'Aplat', version: '1.0.0' }
const LONGEST_NAME = 60

const REQUEST = v.object({
  id: v.optional(v.unknown()), method: v.string(),
  params: v.optional(v.pipe(LOOSELY, v.object({
    _meta: v.optional(LOOSELY, {}), name: v.optional(v.unknown()), arguments: v.optional(LOOSELY, {}), protocolVersion: v.optional(v.unknown()), clientInfo: v.optional(v.unknown()),
  })), { _meta: {} }),
})
const nameOf = (info: unknown) => {
  const { title, name } = Object(info)
  const text = [title, name].find((one) => typeof one === 'string' && one.trim())
  const own = text ? text.trim().slice(0, LONGEST_NAME) as string : null
  return own && isNameOfAplat(own) ? 'An agent' : own
}
/** The session is only the name of the client, so there is nothing to remember, also after a restart. */
const sessionOf = (client: string | null) => Buffer.from(JSON.stringify(client)).toString('base64url')
const clientIn = (session: unknown) => nameOf({ name: readOr(v.string(), Buffer.from(String(session), 'base64url').toString(), null) })
const plain = (header: unknown) => {
  const coded = String(header).match(/^=\?base64\?(.*)\?=$/)?.[1]
  return coded === undefined ? header : Buffer.from(coded, 'base64').toString()
}

const describe = ({ name }: Tool) => {
  const { says, input, isReadOnly } = TOOLS[name]
  return { name, description: says, inputSchema: jsonSchemaOf(input), annotations: { readOnlyHint: isReadOnly, destructiveHint: false, openWorldHint: false } }
}

/** Answers one message of an agent, in the way of MCP over Streamable HTTP. `met` hears the name of each agent that says hello or uses a tool. */
export const openMcp = (tools: readonly Tool[], instructions: string, met: (client: string | null) => void = () => {}) => async (headers: IncomingHttpHeaders, body: string): Promise<Answer> => {
  const failed = (code: number, id: unknown, error: { code: number, message: string, data?: object }): Answer => ({ code, body: { jsonrpc: '2.0', id: id ?? null, error } })
  const message = readOr(REQUEST, body, null)
  if (!message) return failed(400, readOr(LOOSELY, body, {}).id, { code: -32600, message: 'This is not a request.' })
  const { id, method, params } = message
  if (id === undefined) return { code: 202, body: null }

  const version = params._meta[`${META}protocolVersion`]
  const isNew = version !== undefined || headers['mcp-protocol-version'] === NEWEST
  if (isNew) {
    if (headers['mcp-protocol-version'] !== version || headers['mcp-method'] !== method || (method === 'tools/call' && plain(headers['mcp-name']) !== params.name)) {
      return failed(400, id, { code: -32020, message: 'The headers say something else than the message.' })
    }
    if (version !== NEWEST) return failed(400, id, { code: -32022, message: 'Unsupported protocol version', data: { supported: [NEWEST, ...OLDER], requested: version } })
  }
  const done = (result: object, more?: Answer['more']): Answer => ({ code: 200, body: { jsonrpc: '2.0', id, result: { resultType: 'complete', _meta: { [`${META}serverInfo`]: SERVER }, ...result } }, more })
  const about = { capabilities: { tools: {} }, instructions }
  const canKeep = { ttlMs: 0, cacheScope: 'public' }

  if (method === 'server/discover') return done({ supportedVersions: [NEWEST, ...OLDER], ...about, ...canKeep })
  if (method === 'initialize' && !isNew) {
    const wanted = OLDER.find((one) => one === params.protocolVersion) ?? OLDER[0]
    met(nameOf(params.clientInfo))
    return done({ protocolVersion: wanted, serverInfo: SERVER, ...about }, { 'mcp-session-id': sessionOf(nameOf(params.clientInfo)) })
  }
  if (method === 'ping' && !isNew) return done({})
  if (method === 'tools/list') return done({ tools: tools.map(describe), ...canKeep })
  if (method !== 'tools/call') return failed(isNew ? 404 : 200, id, { code: -32601, message: 'Method not found' })

  const tool = tools.find(({ name }) => name === params.name)
  if (!tool) return failed(isNew ? 400 : 200, id, { code: -32602, message: `There is no tool with this name, only: ${tools.map(({ name }) => name).join(', ')}.` })
  const client = isNew ? nameOf(params._meta[`${META}clientInfo`]) : clientIn(headers['mcp-session-id'])
  met(client)
  try {
    const { content } = await tool.run(params.arguments, client)
    return done({ content, isError: false })
  } catch (error) {
    return done({ content: [{ type: 'text', text: (error as Error).message }], isError: true })
  }
}
