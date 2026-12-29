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

/** What a zone, a fan and a speaker look like. They are not in the home until a test puts them there with `set`. */
export const ZONE = {
  friendly_name: 'Living', hvac_modes: ['auto', 'off', 'heat', 'heat_cool'], preset_modes: ['Building protection', 'Eco temperature', 'Comfort temperature'],
  preset_mode: 'Eco temperature', temperature: 18, current_temperature: 19.5,
}
export const VENTILATION = { friendly_name: 'Ventilation', preset_modes: ['Low', 'Medium', 'High', 'Auto', 'Away'], preset_mode: 'Auto', percentage: 30 }
export const SPEAKER = { friendly_name: 'Speaker', media_title: 'Song', volume_level: 0.3 }
/** What they become after a service, as a state and attributes. */
const AFTER: Record<string, (data: any) => [string | null, object]> = {
  'climate.set_temperature': (data) => [null, data],
  'climate.set_hvac_mode': ({ hvac_mode }) => [hvac_mode, {}],
  'climate.set_preset_mode': (data) => ['heat_cool', data],
  'fan.set_preset_mode': (data) => [null, data],
  'fan.set_percentage': (data) => [Number(data.percentage) > 0 ? 'on' : 'off', data],
  'media_player.media_play': () => ['playing', {}],
  'media_player.media_pause': () => ['paused', {}],
  'media_player.media_next_track': () => [null, { media_title: 'Next song' }],
  'media_player.volume_set': (data) => [null, data],
}

const HOUR = 3_600_000
const midnight = (at: number, days = 0) => { const day = new Date(at); return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days).getTime() }

/** The part of Home Assistant that we use, with a home that does not exist. */
export const pretendHome = async (port = 0, options: { isMute?: boolean, broken?: string[], areas?: { area_id: string, name: string, floor_id: string }[], places?: Record<string, string>, floors?: { floor_id: string, name: string, level: number | null }[], minor?: string[], isBare?: boolean } = {}) => {
  const states: Record<string, State> = options.isBare ? {} : {
    'light.lamp': { s: 'on', a: { friendly_name: 'Lamp', brightness: 128, supported_color_modes: ['brightness'] } },
    'light.other': { s: 'off', a: { friendly_name: 'Other lamp' } },
    'weather.town': { s: 'rainy', a: { temperature: 4, temperature_unit: '°C', precipitation_unit: 'mm', wind_speed_unit: 'km/h' } },
    'calendar.family': { s: 'off', a: { friendly_name: 'Family' } },
    'person.someone': { s: 'home', a: { friendly_name: 'Someone' } },
    'lock.front': { s: 'locked', a: { friendly_name: 'Front door' } },
  }
  /** The kWh that each meter counts in the hour that starts then, null when nobody knows. */
  const meters: Record<string, (hour: Date) => number | null> = {
    'sensor.grid_in': () => 0.4,
    'sensor.grid_out': (hour) => (hour.getHours() === 12 ? 0.2 : 0),
    'sensor.sun': (hour) => (hour.getHours() >= 10 && hour.getHours() < 15 ? 0.5 : 0),
  }
  const statisticsOf = ({ start_time, end_time, period, statistic_ids }: Record<string, any>) => Object.fromEntries((statistic_ids as string[]).filter((id) => meters[id]).map((id) => {
    const hours: { start: number, end: number, change: number }[] = []
    for (let at = Date.parse(start_time); at < Math.min(Date.parse(end_time), Date.now() - HOUR); at += HOUR) {
      const change = meters[id](new Date(at))
      if (change !== null) hours.push({ start: at, end: at + HOUR, change })
    }
    const days = [...Map.groupBy(hours, ({ start }) => midnight(start))].map(([start, some]) => ({ start, end: midnight(start, 1), change: some.reduce((sum, one) => sum + one.change, 0) }))
    return [id, period === 'day' ? days : hours]
  }))
  /** Types that are answered with an error, as while Home Assistant starts. */
  const broken = new Set<string>(options.broken)
  /** Things that do nothing, while the answer is yes. */
  const deaf = new Set<string>()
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

  /** What is on `todo.shopping`. */
  let todo = [{ uid: 'milk', summary: 'Milk', status: 'needs_action' }, { uid: 'bread', summary: 'Bread', status: 'completed' }]
  const holidays = [{ start: '2026-12-26', end: '2026-12-27', summary: 'Holiday' }]
  const results: Record<string, (message: Message) => unknown> = {
    get_services: () => ({
      light: { turn_on: { name: 'Turn on' }, turn_off: {} },
      lock: { unlock: {} },
      scene: { turn_on: {} },
      calendar: { get_events: { response: { optional: false } } },
      todo: { get_items: { response: { optional: false } }, update_item: {} },
    }),
    'history/history_during_period': ({ entity_ids }) => Object.fromEntries(entity_ids!.map((id) => [id, [{ s: 'off', lu: 1782000000 }, { s: 'on', lc: 1782000060, lu: 1782000061 }]])),
    'energy/get_prefs': () => ({ energy_sources: [{ type: 'grid', stat_energy_from: 'sensor.grid_in', stat_energy_to: 'sensor.grid_out' }, { type: 'solar', stat_energy_from: 'sensor.sun' }] }),
    'recorder/statistics_during_period': statisticsOf,
    call_service: ({ service, target, service_data: data, return_response: wants }) => {
      const { item, status } = Object(data)
      if (service === 'update_item') todo = todo.map((one) => ([one.uid, one.summary].includes(item) ? { ...one, status } : one))
      const answer = { get_events: { events: holidays }, get_items: { items: todo } }[String(service)]
      return { context: {}, ...(wants === true && answer && { response: Object.fromEntries([Object(target).entity_id].flat().map((id) => [id, answer])) }) }
    },
    get_states: () => Object.entries(states).map(([entity_id, { s, a }]) => ({ entity_id, state: s, attributes: a })),
    'config/floor_registry/list': () => (options.isBare ? options.floors ?? [] : [{ floor_id: 'ground', name: 'Ground floor', level: 0 }, { floor_id: 'up', name: 'Upstairs', level: 1 }, ...options.floors ?? []]),
    'config/area_registry/list': () => [...options.isBare ? [] : [{ area_id: 'kitchen', name: 'Kitchen', floor_id: 'ground' }], ...options.areas ?? []],
    'config/device_registry/list': () => [{ id: 'd1', area_id: 'kitchen' }],
    'config/entity_registry/list': () => [
      { entity_id: 'light.lamp', area_id: null, device_id: 'd1', hidden_by: null },
      { entity_id: 'light.other', area_id: null, device_id: null, hidden_by: 'user' },
      { entity_id: 'lock.front', area_id: 'kitchen', device_id: null, hidden_by: null },
      ...Object.entries(options.places ?? {}).map(([entity_id, area_id]) => ({ entity_id, area_id, device_id: null, hidden_by: null, entity_category: options.minor?.includes(entity_id) ? 'config' : null })),
    ],
  }
  const forecastOf = (type?: string) => Array.from({ length: type === 'daily' ? 6 : 48 }, (_, i) => ({
    datetime: new Date(Date.parse('2026-12-25T00:00:00Z') + i * (type === 'daily' ? 24 : 1) * HOUR).toISOString().replace('.000Z', '+00:00'),
    condition: 'snowy', temperature: type === 'daily' ? 1 : 2, ...(type === 'daily' && { templow: -3 }), precipitation: i % 4 / 2, wind_speed: 20,
  }))
  const first: Record<string, (message: Message) => object> = {
    subscribe_entities: ({ entity_ids }) => ({ a: Object.fromEntries(Object.entries(states).filter(([id]) => entity_ids?.includes(id) ?? true).map(([id, one]) => [id, { ...one, lc: 1782000000.5 }])) }),
    'weather/subscribe_forecast': ({ forecast_type }) => ({ type: forecast_type, forecast: forecastOf(forecast_type) }),
    'calendar/event/subscribe': () => ({ events: [{ summary: 'Dinner', start: '2026-12-25T18:00:00+01:00', end: '2026-12-25T20:00:00+01:00', location: 'Home', description: 'secret' }] }),
  }

  const set = (id: string, state: string, attributes: Record<string, unknown> = {}) => {
    states[id] = { s: state, a: { ...states[id]?.a, ...attributes } }
    for (const [socket, messages] of follows) for (const { id: number, type, entity_ids } of messages) {
      if (type === 'subscribe_entities' && (entity_ids?.includes(id) ?? true)) event(socket, number, { c: { [id]: { '+': { s: state, a: attributes } } } })
    }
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
      const after = message.type === 'call_service' ? AFTER[`${message.domain}.${message.service}`]?.(message.service_data) : undefined
      const id = Object(message.target).entity_id
      if (after && states[id] && !deaf.has(id)) set(id, after[0] ?? states[id].s, after[1] as Record<string, unknown>)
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
    broken, deaf,
    meters,
    /** Changes a state and tells who follows it. */
    set,
    stop: () => new Promise<void>((resolve) => {
      for (const socket of server.clients) socket.terminate()
      server.close()
      web.close(() => resolve())
      web.closeAllConnections()
    }),
  }
}
