import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { json } from 'node:stream/consumers'
import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'

export const TOKEN = 'made-up-token'
/** One black dot. */
export const PHOTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64')
const CHANNEL = 'mobile_app/push_notification_channel'
type Message = { id: number, type: string, entity_ids?: string[], entity_id?: string, forecast_type?: string, access_token?: string } & Record<string, unknown>
type State = { s: string, a: Record<string, unknown> }

/** The part of Home Assistant that we use, with a home that does not exist. */
export const pretendHome = async (port = 0, options: { isMute?: boolean, broken?: string[], areas?: { area_id: string, name: string, floor_id: string }[], places?: Record<string, string> } = {}) => {
  const states: Record<string, State> = {
    'light.lamp': { s: 'on', a: { friendly_name: 'Lamp', brightness: 128, supported_color_modes: ['brightness'] } },
    'light.other': { s: 'off', a: { friendly_name: 'Other lamp' } },
    'weather.town': { s: 'rainy', a: { temperature: 4, temperature_unit: '°C' } },
    'calendar.family': { s: 'off', a: { friendly_name: 'Family' } },
    'person.someone': { s: 'home', a: { friendly_name: 'Someone' } },
    'lock.front': { s: 'locked', a: { friendly_name: 'Front door' } },
  }
  /** Types that are answered with an error, as while Home Assistant starts. */
  const broken = new Set<string>(options.broken)
  /** Types that are answered with this instead of the usual data. */
  const strange = new Map<string, unknown>()
  /** Takes connections and then says nothing. */
  const mood = { isMute: options.isMute ?? false }
  const heard: Message[] = []
  const follows = new Map<WebSocket, Message[]>()
  /** The phones that signed in, by their secret id, and what they said. */
  const phones = new Map<string, Record<string, unknown>>()
  const events: unknown[] = []
  /** The sensors of each phone, by its name and their unique_id, with how often they changed. */
  const sensors = new Map<string, Record<string, any>>()
  const hearHook = (from: string, { type, data }: Record<string, any>) => {
    const known = sensors.get(from) ?? {}
    const learn = (one: Record<string, any>) => { sensors.set(from, { ...sensors.get(from), [one.unique_id]: { ...known[one.unique_id], ...one, count: (known[one.unique_id]?.count ?? 0) + 1 } }) }
    if (type === 'register_sensor') {
      learn(data)
      return { success: true }
    }
    if (type === 'update_sensor_states') return Object.fromEntries(data.map((one: Record<string, any>) => {
      if (!known[one.unique_id]) return [one.unique_id, { success: false, error: { code: 'not_registered' } }]
      learn(one)
      return [one.unique_id, { success: true }]
    }))
    events.push({ from, type, data })
    return {}
  }
  const web = createServer(async (request, response) => {
    const answer = (code: number, body: object | Buffer = {}) => response.writeHead(code, { 'content-type': Buffer.isBuffer(body) ? 'image/png' : 'application/json' }).end(Buffer.isBuffer(body) ? body : JSON.stringify(body))
    const said = request.method === 'POST' ? Object(await json(request)) : null
    const hook = request.url!.match(/^\/api\/webhook\/(.+)$/)?.[1]
    if (hook) {
      return answer(200, phones.has(hook) ? hearHook(String(phones.get(hook)!.device_id), said) : {})
    }
    if (request.headers.authorization !== `Bearer ${TOKEN}`) return answer(401)
    if (request.url === '/api/camera_proxy/camera.door') return answer(200, PHOTO)
    if (request.url !== '/api/mobile_app/registrations') return answer(404)
    const id = randomUUID()
    for (const [old, phone] of phones) if (phone.device_id === said.device_id) phones.delete(old)
    phones.set(id, said)
    answer(201, { webhook_id: id })
  })
  const server = new WebSocketServer({ server: web })
  await new Promise<void>((resolve) => { web.listen(port, resolve) })
  const send = (socket: WebSocket, message: object) => socket.send(JSON.stringify(message))
  const event = (socket: WebSocket, id: number, content: unknown) => send(socket, { id, type: 'event', event: content })

  const holidays = [{ start: '2026-12-26', end: '2026-12-27', summary: 'Holiday' }]
  const results: Record<string, (message: Message) => unknown> = {
    get_services: () => ({
      light: { turn_on: { name: 'Turn on' }, turn_off: {} },
      lock: { unlock: {} },
      scene: { turn_on: {} },
      calendar: { get_events: { response: { optional: false } } },
    }),
    'history/history_during_period': ({ entity_ids }) => Object.fromEntries(entity_ids!.map((id) => [id, [{ s: 'off', lu: 1782000000 }, { s: 'on', lc: 1782000060, lu: 1782000061 }]])),
    call_service: ({ service, target, return_response: wants }) => ({ context: {}, ...(wants && service === 'get_events' && { response: Object.fromEntries((target as { entity_id: string[] }).entity_id.map((id) => [id, { events: holidays }])) }) }),
    get_states: () => Object.entries(states).map(([entity_id, { s, a }]) => ({ entity_id, state: s, attributes: a })),
    'config/floor_registry/list': () => [{ floor_id: 'ground', name: 'Ground floor', level: 0 }, { floor_id: 'up', name: 'Upstairs', level: 1 }],
    'config/area_registry/list': () => [{ area_id: 'kitchen', name: 'Kitchen', floor_id: 'ground' }, ...options.areas ?? []],
    'config/device_registry/list': () => [{ id: 'd1', area_id: 'kitchen' }],
    'config/entity_registry/list': () => [
      { entity_id: 'light.lamp', area_id: null, device_id: 'd1', hidden_by: null },
      { entity_id: 'light.other', area_id: null, device_id: null, hidden_by: 'user' },
      { entity_id: 'lock.front', area_id: 'kitchen', device_id: null, hidden_by: null },
      ...Object.entries(options.places ?? {}).map(([entity_id, area_id]) => ({ entity_id, area_id, device_id: null, hidden_by: null })),
    ],
  }
  const first: Record<string, (message: Message) => object> = {
    subscribe_entities: ({ entity_ids }) => ({ a: Object.fromEntries(Object.entries(states).filter(([id]) => entity_ids?.includes(id) ?? true).map(([id, one]) => [id, { ...one, lc: 1782000000.5 }])) }),
    'weather/subscribe_forecast': ({ forecast_type }) => ({ type: forecast_type, forecast: [{ datetime: '2026-12-25T00:00:00+00:00', condition: 'snowy', temperature: forecast_type === 'daily' ? 1 : 2 }] }),
    'calendar/event/subscribe': () => ({ events: [{ summary: 'Dinner', start: '2026-12-25T18:00:00+01:00', end: '2026-12-25T20:00:00+01:00', location: 'Home', description: 'secret' }] }),
  }

  server.on('connection', (socket) => {
    follows.set(socket, [])
    socket.on('close', () => follows.delete(socket))
    socket.on('message', (text) => {
      const message: Message = JSON.parse(String(text))
      heard.push(message)
      if (mood.isMute) return
      if (message.type === 'auth') return send(socket, { type: message.access_token === TOKEN ? 'auth_ok' : 'auth_invalid', ha_version: '2026.12.3' })
      if (message.type === 'ping') return send(socket, { id: message.id, type: 'pong' })
      if (message.type === 'unsubscribe_events') follows.set(socket, follows.get(socket)!.filter(({ id }) => id !== message.subscription))
      const isKnown = message.type in results || message.type in first || ['unsubscribe_events', 'call_service'].includes(message.type)
      if (message.type === CHANNEL) {
        const isPhone = phones.has(String(message.webhook_id)) && !broken.has(CHANNEL)
        if (isPhone) follows.get(socket)!.push(message)
        return send(socket, { id: message.id, type: 'result', success: isPhone, ...(isPhone ? { result: null } : { error: { code: 'not_found', message: 'Webhook ID not found' } }) })
      }
      if (broken.has(message.type) || !isKnown) return send(socket, { id: message.id, type: 'result', success: false, error: { code: 'not_found', message: 'not ready' } })
      send(socket, { id: message.id, type: 'result', success: true, result: results[message.type]?.(message) ?? null })
      if (!(message.type in first)) return
      follows.get(socket)!.push(message)
      event(socket, message.id, strange.has(message.type) ? strange.get(message.type) : first[message.type](message))
    })
    if (!mood.isMute) send(socket, { type: 'auth_required', ha_version: '2026.12.3' })
  })

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    phones,
    sensors,
    events,
    /** Sends to a phone like an automation does. False when it does not listen. */
    notify: (device: string, content: object) => {
      const all = [...follows].flatMap(([socket, messages]) => messages.filter(({ type, webhook_id: hook }) => type === CHANNEL && phones.get(String(hook))?.device_id === device).map(({ id }) => ({ socket, id })))
      for (const { socket, id } of all) event(socket, id, content)
      return all.length > 0
    },
    port: (server.address() as AddressInfo).port,
    heard,
    strange,
    sockets: () => server.clients.size,
    /** Sends something to everyone who follows this type. */
    push: (type: string, content: unknown) => {
      for (const [socket, messages] of follows) for (const one of messages) if (one.type === type) event(socket, one.id, content)
    },
    broken,
    /** Changes a state and tells who follows it. */
    set: (id: string, state: string, attributes: Record<string, unknown> = {}) => {
      states[id] = { s: state, a: { ...states[id]?.a, ...attributes } }
      for (const [socket, messages] of follows) for (const { id: number, type, entity_ids } of messages) {
        if (type === 'subscribe_entities' && (entity_ids?.includes(id) ?? true)) event(socket, number, { c: { [id]: { '+': { s: state, a: attributes } } } })
      }
    },
    stop: () => new Promise<void>((resolve) => {
      for (const socket of server.clients) socket.terminate()
      server.close()
      web.close(() => resolve())
      web.closeAllConnections()
    }),
  }
}
