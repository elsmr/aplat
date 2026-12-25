import type { AddressInfo } from 'node:net'
import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'

export const TOKEN = 'made-up-token'
type Message = { id: number, type: string, entity_ids?: string[], entity_id?: string, forecast_type?: string, access_token?: string } & Record<string, unknown>
type State = { s: string, a: Record<string, unknown> }

/** The part of Home Assistant that we use, with a home that does not exist. */
export const pretendHome = async (port = 0, options: { isMute?: boolean, broken?: string[] } = {}) => {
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
  const server = new WebSocketServer({ port })
  await new Promise((resolve) => { server.once('listening', resolve) })
  const send = (socket: WebSocket, message: object) => socket.send(JSON.stringify(message))
  const event = (socket: WebSocket, id: number, content: unknown) => send(socket, { id, type: 'event', event: content })

  const results: Record<string, () => unknown> = {
    get_states: () => Object.entries(states).map(([entity_id, { s, a }]) => ({ entity_id, state: s, attributes: a })),
    'config/area_registry/list': () => [{ area_id: 'kitchen', name: 'Kitchen' }],
    'config/device_registry/list': () => [{ id: 'd1', area_id: 'kitchen' }],
    'config/entity_registry/list': () => [
      { entity_id: 'light.lamp', area_id: null, device_id: 'd1', hidden_by: null },
      { entity_id: 'light.other', area_id: null, device_id: null, hidden_by: 'user' },
      { entity_id: 'lock.front', area_id: 'kitchen', device_id: null, hidden_by: null },
    ],
  }
  const first: Record<string, (message: Message) => object> = {
    subscribe_entities: ({ entity_ids }) => ({ a: Object.fromEntries(Object.entries(states).filter(([id]) => entity_ids!.includes(id))) }),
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
      if (broken.has(message.type) || !isKnown) return send(socket, { id: message.id, type: 'result', success: false, error: { code: 'not_found', message: 'not ready' } })
      send(socket, { id: message.id, type: 'result', success: true, result: results[message.type]?.() ?? null })
      if (!(message.type in first)) return
      follows.get(socket)!.push(message)
      event(socket, message.id, strange.has(message.type) ? strange.get(message.type) : first[message.type](message))
    })
    if (!mood.isMute) send(socket, { type: 'auth_required', ha_version: '2026.12.3' })
  })

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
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
        if (type === 'subscribe_entities' && entity_ids!.includes(id)) event(socket, number, { c: { [id]: { '+': { s: state, a: attributes } } } })
      }
    },
    stop: () => new Promise<void>((resolve) => {
      for (const socket of server.clients) socket.terminate()
      server.close(() => resolve())
    }),
  }
}
