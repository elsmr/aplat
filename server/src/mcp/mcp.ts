import type { IncomingHttpHeaders } from 'node:http'

export type Content = { type: 'text', text: string } | { type: 'image', data: string, mimeType: string }
type Field = { type: 'string' | 'number' | 'boolean' | 'object', description: string }
/** `any`, because `check` has looked whether each has the type of its field. */
export type Input = Readonly<Record<string, any>>
/** `client` is the name that the agent gives itself. Fails with a sentence that says what to do. */
export type Tool = {
  name: string
  description: string
  fields: Readonly<Record<string, Field>>
  required?: readonly string[]
  isReadOnly: boolean
  run: (input: Input, client: string | null) => Promise<readonly Content[]>
}
type Answer = { code: number, body: object | null, more?: Record<string, string> }

/** Since this version a request says all about itself. The ones before start with `initialize` and then have a session. */
const NEWEST = '2026-07-28'
const OLDER = ['2025-11-25', '2025-06-18', '2025-03-26']
const META = 'io.modelcontextprotocol/'
const SERVER = { name: 'aplat', title: 'Aplat', version: '1.0.0' }
const LONGEST_NAME = 60

const nameOf = (info: unknown) => {
  const { title, name } = Object(info)
  const text = [title, name].find((one) => typeof one === 'string' && one.trim())
  return text ? text.trim().slice(0, LONGEST_NAME) as string : null
}
/** The session is only the name of the client, so there is nothing to remember, also after a restart. */
const sessionOf = (client: string | null) => Buffer.from(JSON.stringify(client)).toString('base64url')
const clientIn = (session: unknown) => {
  try {
    return nameOf({ name: JSON.parse(Buffer.from(String(session), 'base64url').toString()) })
  } catch {
    return null
  }
}
const plain = (header: unknown) => {
  const coded = String(header).match(/^=\?base64\?(.*)\?=$/)?.[1]
  return coded === undefined ? header : Buffer.from(coded, 'base64').toString()
}

const check = ({ fields, required = [] }: Tool, input: Record<string, unknown>) => {
  const known = Object.keys(fields).join(', ') || 'nothing'
  for (const [name, value] of Object.entries(input)) {
    if (!Object.hasOwn(fields, name)) throw new Error(`There is no "${name}" here, only: ${known}.`)
    const is = Array.isArray(value) || value === null ? 'something else' : typeof value
    if (is !== fields[name].type) throw new Error(`"${name}" must be of the type ${fields[name].type}.`)
  }
  for (const name of required) if (input[name] === undefined) throw new Error(`Give "${name}": ${fields[name].description}`)
}

const describe = ({ name, description, fields, required = [], isReadOnly }: Tool) => ({
  name, description,
  inputSchema: { type: 'object', properties: fields, required, additionalProperties: false },
  annotations: { readOnlyHint: isReadOnly, destructiveHint: false, openWorldHint: false },
})

/** Answers one message of an agent, in the way of MCP over Streamable HTTP. `met` hears the name of each agent that says hello or uses a tool. */
export const openMcp = (tools: readonly Tool[], instructions: string, met: (client: string | null) => void = () => {}) => async (headers: IncomingHttpHeaders, body: string): Promise<Answer> => {
  const failed = (code: number, id: unknown, error: { code: number, message: string, data?: object }): Answer => ({ code, body: { jsonrpc: '2.0', id: id ?? null, error } })
  const message = (() => {
    try {
      return JSON.parse(body)
    } catch {
      return null
    }
  })()
  const { id, method, params } = Object(message)
  if (Array.isArray(message) || typeof method !== 'string') return failed(400, id, { code: -32600, message: 'This is not a request.' })
  if (id === undefined) return { code: 202, body: null }

  const version = Object(params?._meta)[`${META}protocolVersion`]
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
    const wanted = Object(params).protocolVersion
    met(nameOf(Object(params).clientInfo))
    return done({ protocolVersion: OLDER.includes(wanted) ? wanted : OLDER[0], serverInfo: SERVER, ...about }, { 'mcp-session-id': sessionOf(nameOf(Object(params).clientInfo)) })
  }
  if (method === 'ping' && !isNew) return done({})
  if (method === 'tools/list') return done({ tools: tools.map(describe), ...canKeep })
  if (method !== 'tools/call') return failed(isNew ? 404 : 200, id, { code: -32601, message: 'Method not found' })

  const tool = tools.find(({ name }) => name === Object(params).name)
  if (!tool) return failed(isNew ? 400 : 200, id, { code: -32602, message: `There is no tool with this name, only: ${tools.map(({ name }) => name).join(', ')}.` })
  const client = isNew ? nameOf(params._meta[`${META}clientInfo`]) : clientIn(headers['mcp-session-id'])
  met(client)
  try {
    const input = Object(params.arguments)
    check(tool, input)
    return done({ content: await tool.run(input, client), isError: false })
  } catch (error) {
    return done({ content: [{ type: 'text', text: (error as Error).message }], isError: true })
  }
}
