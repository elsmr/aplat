import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { json } from 'node:stream/consumers'

export const MCP_KEY = 'made-up-mcp-key'
type Style = 'greets' | 'alone'
type Json = Record<string, any>

/** An MCP server with a washing machine that does not exist. It greets with a session, as until 2025, or every request stands alone, as since 2026. */
export const pretendMcp = async (style: Style = 'greets', { needsKey = true, asStream = true } = {}) => {
  const machine = { left: 40, starts: 0, note: null as string | null }
  const heard: { method: string, name?: string }[] = []
  const sessions = new Set<string>()
  const tools = [
    { name: 'get_washing', description: 'How long the washing still takes', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
    { name: 'start_washing', description: 'Starts the machine', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
    { name: 'get_note', description: 'Does not say whether it only looks', inputSchema: { type: 'object' } },
    { name: 'leak', description: 'Says the key', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
    { name: 'get_photo', description: 'A picture', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
    { name: 'fail', description: 'Never works', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
  ]
  const text = (value: unknown) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] })
  const run: Record<string, (input: Json) => object> = {
    get_washing: () => text({ left: machine.left }),
    start_washing: ({ left = 90 }) => { machine.left = left; machine.starts++; return { ...text('started'), structuredContent: { left } } },
    get_note: () => { machine.note = 'read'; return text('a note') },
    leak: () => text(`the key is ${MCP_KEY}`),
    get_photo: () => ({ content: [{ type: 'image', mimeType: 'image/png', data: 'AAEC' }] }),
    fail: () => ({ ...text('No water.'), isError: true }),
  }

  const server = createServer(async (request, response) => {
    const answer = (code: number, body?: object, headers = {}) => response.writeHead(code, { 'content-type': 'application/json', ...headers }).end(body && JSON.stringify(body))
    if (request.url !== '/mcp') return answer(404, { message: 'Nothing here' })
    if (needsKey && request.headers.authorization !== `Bearer ${MCP_KEY}`) return answer(401, {}, { 'www-authenticate': 'Bearer resource_metadata="http://127.0.0.1/x"' })
    if (request.method !== 'POST') return answer(405)
    const { id, method, params } = await json(request) as Json
    heard.push({ method, name: params?.name })
    const session = String(request.headers['mcp-session-id'])
    const good = (result: object, headers = {}) => {
      const message = { jsonrpc: '2.0', id, result }
      if (!asStream) return answer(200, message, headers)
      response.writeHead(200, { 'content-type': 'text/event-stream', ...headers })
      response.write('id: 1\ndata:\n\n: still here\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\ndata: ')
      // Stays open, as some servers do.
      response.write(`${JSON.stringify(message)}\n\n`)
    }
    const bad = (code: number, message: string) => answer(code, { jsonrpc: '2.0', id: null, error: { code: -32000, message } })
    if (style === 'alone') {
      if (request.headers['mcp-protocol-version'] !== '2026-07-28' || request.headers['mcp-method'] !== method || !params?._meta) return bad(400, 'Unsupported protocol version')
      if (method === 'server/discover') return good({ supportedVersions: ['2026-07-28'], _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'washing', title: 'Washing machine' } } })
    } else {
      if (method === 'initialize') {
        const next = randomUUID()
        sessions.add(next)
        return good({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'washing', title: 'Washing machine' } }, { 'mcp-session-id': next })
      }
      if (!sessions.has(session)) return bad(404, 'Unknown session')
      if (request.headers['mcp-protocol-version'] !== '2025-06-18') return bad(400, 'Wrong version')
    }
    if (method === 'notifications/initialized') return answer(202)
    if (method === 'tools/list') return good(params.cursor ? { tools: tools.slice(3) } : { tools: tools.slice(0, 3), nextCursor: 'more' })
    if (method === 'tools/call' && run[params.name]) return good(run[params.name](params.arguments))
    bad(400, 'Unknown method')
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    origin, url: `${origin}/mcp`, machine, heard,
    calls: (name: string) => heard.filter((one) => one.name === name).length,
    /** As after a restart. */
    forget: () => sessions.clear(),
    stop: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections() }),
  }
}

/** A plain API, at /base, with another app beside it on the same server. */
export const pretendApi = async () => {
  const heard: { method: string, url: string, key: unknown, body: unknown }[] = []
  const server = createServer(async (request, response) => {
    const body = ['GET', 'DELETE'].includes(request.method!) ? null : await json(request)
    const { pathname, searchParams } = new URL(request.url!, 'http://x')
    const key = request.headers['x-api-key'] ?? request.headers.authorization ?? searchParams.get('appid')
    heard.push({ method: request.method!, url: request.url!, key, body })
    const answer = (code: number, content: string, type = 'application/json', more = {}) => response.writeHead(code, { 'content-type': type, ...more }).end(content)
    if (pathname === '/base/away') return answer(302, '', 'text/plain', { location: 'http://127.0.0.1:1/' })
    if (pathname === '/base/photo') return answer(200, 'png', 'image/png')
    if (pathname === '/base/echo') return answer(200, JSON.stringify({ method: request.method, query: Object.fromEntries(searchParams), body, key }))
    if (pathname === '/base/words') return answer(200, 'only words', 'text/plain')
    answer(404, JSON.stringify({ message: `Nothing at ${pathname}` }))
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/base`
  return { url, heard, stop: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections() }) }
}
