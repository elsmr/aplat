import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { json, text as textIn } from 'node:stream/consumers'

export const MCP_KEY = 'made-up-mcp-key'
type Style = 'greets' | 'alone'
type Json = Record<string, any>

/** A place to sign in, in front of a pretend app. `says` changes what it tells about itself. Each refresh token is good once. */
export const pretendSignIn = (says: { resource?: Json, server?: Json } = {}) => {
  const known = new Map<string, Json>()
  const codes = new Map<string, URLSearchParams>()
  const good = { access: '', refresh: '' }
  const heard = { paths: [] as string[], tokens: [] as URLSearchParams[], all: [] as string[], isAway: false }
  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const origin = `http://${request.headers.host}`
    const { pathname } = new URL(request.url!, origin)
    const send = (code: number, body: object, headers = {}) => {
      response.writeHead(code, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body))
      return true
    }
    heard.paths.push(pathname)
    if (pathname === '/.well-known/oauth-protected-resource/mcp') return send(200, { resource: `${origin}/mcp`, authorization_servers: [origin], ...says.resource })
    if (pathname === '/.well-known/oauth-authorization-server') {
      return send(200, { issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, registration_endpoint: `${origin}/register`, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], authorization_response_iss_parameter_supported: true, ...says.server })
    }
    if (pathname === '/register') {
      const id = randomUUID()
      known.set(id, await json(request) as Json)
      return send(201, { client_id: id, ...known.get(id) })
    }
    if (pathname === '/token') {
      const form = new URLSearchParams(await textIn(request))
      heard.tokens.push(form)
      if (heard.isAway) return send(503, {})
      const asked = codes.get(form.get('code') ?? '')
      codes.delete(form.get('code') ?? '')
      const isGood = form.get('grant_type') === 'refresh_token' ? good.refresh !== '' && form.get('refresh_token') === good.refresh
        : asked?.get('client_id') === form.get('client_id') && asked?.get('redirect_uri') === form.get('redirect_uri') && asked?.get('code_challenge') === createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')
      if (!isGood || !form.get('resource')) return send(400, { error: 'invalid_grant' })
      Object.assign(good, { access: `access-${randomUUID()}`, refresh: `refresh-${randomUUID()}` })
      heard.all.push(good.access, good.refresh)
      return send(200, { access_token: good.access, refresh_token: good.refresh, token_type: 'Bearer', expires_in: 3600 })
    }
    if (!/^\/(mcp|images)\b/.test(pathname) || (good.access && request.headers.authorization === `Bearer ${good.access}`)) return false
    return send(401, {}, { 'www-authenticate': `Bearer error="invalid_token", resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="wash look"` })
  }
  return {
    answer, good, heard,
    /** What the person does in the browser. Gives what comes back to us. */
    allow: (address: string) => {
      const asked = new URL(address)
      const { redirect_uris } = known.get(asked.searchParams.get('client_id')!)!
      if (!redirect_uris.includes(asked.searchParams.get('redirect_uri'))) throw new Error('Another address to come back to')
      const code = `code-${randomUUID()}`
      codes.set(code, asked.searchParams)
      return new URLSearchParams({ code, state: asked.searchParams.get('state')!, iss: asked.origin })
    },
  }
}

/** An MCP server with a washing machine that does not exist. It greets with a session, as until 2025, or every request stands alone, as since 2026. */
export const pretendMcp = async (style: Style = 'greets', { needsKey = true, asStream = true, signIn = null as ReturnType<typeof pretendSignIn> | null } = {}) => {
  const machine = { left: 40, starts: 0, note: null as string | null }
  const heard: { method: string, name?: string }[] = []
  const sessions = new Set<string>()
  const tools = [
    { name: 'get_washing', description: 'How long the washing still takes', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
    { name: 'start_washing', description: 'Starts the machine', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
    { name: 'get_note', description: 'Does not say whether it only looks', inputSchema: { type: 'object' } },
    { name: 'leak', description: 'Says the key', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
    { name: 'get_photo', description: 'A picture', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
    { name: 'list_photos', description: 'Names pictures', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
    { name: 'fail', description: 'Never works', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
  ]
  const text = (value: unknown) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] })
  const run: Record<string, (input: Json) => object> = {
    get_washing: () => text({ left: machine.left }),
    start_washing: ({ left = 90 }) => { machine.left = left; machine.starts++; return { ...text('started'), structuredContent: { left } } },
    get_note: () => { machine.note = 'read'; return text('a note') },
    leak: () => text(`the key is ${MCP_KEY}`),
    get_photo: () => ({ content: [{ type: 'image', mimeType: 'image/png', data: 'AAEC' }] }),
    list_photos: () => ({ ...text(''), structuredContent: { rows: [{ photo: '/images/1' }, { photo: '/images/words' }, { photo: '//127.0.0.1:1/x' }] } }),
    fail: () => ({ ...text('No water.'), isError: true }),
  }

  const server = createServer(async (request, response) => {
    const answer = (code: number, body?: object, headers = {}) => response.writeHead(code, { 'content-type': 'application/json', ...headers }).end(body && JSON.stringify(body))
    if (await signIn?.answer(request, response)) return
    if (request.url === '/images/1') return response.writeHead(200, { 'content-type': 'image/png' }).end('png')
    if (request.url === '/images/words') return answer(200, { secret: 'words' })
    if (request.url !== '/mcp') return answer(404, { message: 'Nothing here' })
    if (!signIn && needsKey && request.headers.authorization !== `Bearer ${MCP_KEY}`) return answer(401, {}, { 'www-authenticate': 'Bearer resource_metadata="http://127.0.0.1/x"' })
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
