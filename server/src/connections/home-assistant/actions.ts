import type { Connection } from 'home-assistant-js-websocket'
import * as v from 'valibot'
import { LOOSELY, NAMED, maybe, read, whatFits } from '@elsmr/aplat-core'
import { LIST_EVENTS, answerOf, momentIn, spanOf, today } from '../../things/appointments.ts'
import type { KnownAction, Offer } from '../../things/connection.ts'
import { afterService } from './after.ts'
import { metersIn, readStatistics, rowsOf, spanOf as rowsAsked } from './energy.ts'
import { readEntities } from './data.ts'
import type { HomeData } from './data.ts'
import { reasonOf } from './follow.ts'
import { placesIn } from './list.ts'

type Entities = HomeData['entities']
/** `response` is there when it answers. It is not `optional` for a service that only answers and changes nothing. */
/** By domain, and then by name. `response` is there when it can answer. */
const SERVICES = v.record(v.string(), v.record(v.string(), v.pipe(LOOSELY, v.object({ response: maybe(v.object({ optional: maybe(v.boolean()) })) }))))
type Services = v.InferOutput<typeof SERVICES>
const SERVED = v.pipe(LOOSELY, v.object({ response: v.optional(v.unknown(), null) }))
const EVENTS = v.pipe(LOOSELY, v.record(v.string(), v.pipe(LOOSELY, v.object({ events: v.optional(v.fallback(whatFits(NAMED), []), []) }))))
const HISTORY = v.record(v.string(), whatFits(v.object({ s: v.optional(v.unknown()), lc: maybe(v.number()), lu: maybe(v.number()) })))
const STRANGE = 'Home Assistant sent something strange.'
type Json = Readonly<Record<string, unknown>>

const HOUR = 3_600_000
/** Whoever has one of these can look at the camera or picture without the token. */
const SECRET = ['access_token', 'entity_picture', 'entity_picture_local']

const IDS = { type: 'array', items: { type: 'string' }, description: 'Ids of entities, like ["light.counter"].' }
const MOMENT = { type: 'string', description: 'A day or moment, like 2026-12-26 or 2026-12-26T18:00:00Z.' }
const SERVICE = {
  type: 'object',
  properties: {
    domain: { type: 'string', description: 'Like "light".' },
    service: { type: 'string', description: 'Like "turn_on".' },
    target: { type: 'object', description: 'What it is for, like { "entity_id": "light.counter" } or { "area_id": "kitchen" }.' },
    data: { type: 'object', description: 'More for the service, like { "brightness_pct": 40 }.' },
  },
  required: ['domain', 'service'],
}
/** As `SERVICE` asks for it. What is wrong with it Home Assistant says. */
type Call = { domain: string, service: string, target?: object, data?: object }
const CALL = 'Lets Home Assistant do something, like switch a light.'
const ASK = 'Asks a service that only answers and changes nothing. weather.get_forecasts gives forecasts, todo.get_items what is on a list.'

export const OFFERS: readonly KnownAction[] = [
  {
    name: 'states', changes: false, input: { type: 'object', properties: { ids: IDS, area: { type: 'string', description: 'The name of an area.' }, kind: { type: 'string', description: 'The start of the ids, like "light" or "sensor".' } } },
    what: 'What everything in the home is now: [{ entity_id, state, attributes, last_changed, area }]. Choose by ids, area or kind. Who follows it hears a change at once.',
  },
  { name: 'call_service', changes: true, input: SERVICE, what: CALL, shows: afterService },
  { name: 'ask_service', changes: false, input: SERVICE, what: ASK, sort: (input) => `${Object(input).domain}.${Object(input).service}` },
  {
    name: 'calendar', changes: false, input: { type: 'object', properties: { ids: IDS, start: MOMENT, end: MOMENT } },
    what: 'What is in calendars: { "<entity_id>": [{ summary, start, end, description, location }] }. Without ids all calendars, without start and end today and the 6 days after it. A whole day has dates without a time.',
  },
  LIST_EVENTS,
  {
    name: 'history', changes: false, input: { type: 'object', properties: { ids: IDS, start: MOMENT, end: MOMENT }, required: ['ids'] },
    what: 'What something was before: { "<entity_id>": [{ state, last_changed }] }. Without start the last 24 hours.',
  },
  {
    name: 'energy_history', changes: false,
    input: { type: 'object', properties: {
      period: { type: 'string', enum: ['hour', 'day', 'month'] }, start: MOMENT, end: MOMENT,
      meters: { type: 'object', properties: { from: IDS, sun: IDS, to: IDS }, description: 'Only for a home without an energy dashboard: the ids of the statistics that count kWh.' },
    } },
    what: 'How much electricity the home used, per hour, day or month: { unit: "kWh", rows: [{ start, from, sun, to, used }] }. `from` came from the grid, `sun` was made by the sun, `to` went to the grid, and `used` = from + sun - to. Null is not known, like when a meter jumped: never show it as 0. Without start and end the hours of today, the last 30 days or the last 12 months. The last day and month are not over yet, an hour comes when it is over. `every` 600 is enough.',
  },
]

const idsIn = (input: Json): string[] | null => {
  const ids = [input.ids ?? []].flat()
  if (!ids.every((id) => typeof id === 'string')) throw new Error('"ids" must be a list of ids, like ["light.counter"].')
  return ids.length ? ids : null
}
const momentOf = (value: unknown, usual: Date) => momentIn(value, usual).toISOString()
const dateOf = (seconds: unknown) => (typeof seconds === 'number' ? new Date(seconds * 1000).toISOString() : null)

const namesOf = (services: Services, isWanted: (one: Services[string][string]) => boolean) => Object.entries(services).flatMap(([domain, all]) => {
  const names = Object.entries(all).filter(([, one]) => isWanted(one)).map(([name]) => name)
  return names.length ? [`${domain} (${names.join(', ')})`] : []
}).join(', ')
const onlyAnswers = ({ response }: Services[string][string]) => response?.optional === false

/** What pages can ask and do in Home Assistant, over the connection that `reach` gives. */
export const openOffer = (reach: () => Promise<Connection>): Offer => {
  const listeners = new Set<() => void>()
  const tell = () => { for (const listener of listeners) listener() }
  /** Everything in the home, followed from the first time that someone wants it until this connection ends. */
  let home: { of: Connection, all: Promise<() => { entities: Entities, areas: Awaited<ReturnType<typeof placesIn>> }> } | null = null

  /** Not every user may see the areas, then nothing has one. */
  const followAll = async (connection: Connection) => {
    const areas = await placesIn(connection).catch(() => new Map() as Awaited<ReturnType<typeof placesIn>>)
    let entities: Entities = {}
    await new Promise<void>((resolve, reject) => {
      connection.subscribeMessage<unknown>((message) => {
        try {
          entities = readEntities(entities, message)
          resolve()
          tell()
        } catch (error) {
          reject(error)
          connection.close()
        }
      }, { type: 'subscribe_entities' }).catch(reject)
    })
    connection.addEventListener('disconnected', tell)
    return () => ({ entities, areas })
  }
  const homeNow = async () => {
    const connection = await reach()
    if (home?.of !== connection) home = { of: connection, all: followAll(connection) }
    const { all } = home
    try {
      return (await all)()
    } catch (error) {
      if (home?.all === all) home = null
      throw error
    }
  }

  const send = async (message: { type: string } & Json): Promise<unknown> => {
    const connection = await reach()
    return connection.sendMessagePromise<unknown>(message).catch((error) => { throw new Error(`Home Assistant did not do it: ${reasonOf(error)}`) })
  }
  const metersFor = async (given: unknown) => {
    if (given) return { from: idsIn({ ids: Object(given).from }) ?? [], sun: idsIn({ ids: Object(given).sun }) ?? [], to: idsIn({ ids: Object(given).to }) ?? [], hasBattery: false }
    return metersIn(await send({ type: 'energy/get_prefs' }).catch((error) => {
      if (/No prefs/.test(reasonOf(error))) return null
      throw error
    }))
  }
  /** The list is long, so what we know is good enough until something is not in it. */
  let services: Services = {}
  const readServices = async () => { services = read(SERVICES, await send({ type: 'get_services' }), STRANGE); return services }
  const serve = async ({ domain, service, target, data }: Call, mustOnlyAnswer: boolean) => {
    const known = services[domain]?.[service] ?? (await readServices())[domain]?.[service]
    if (!known) throw new Error(`Home Assistant has no service "${domain}.${service}".`)
    if (mustOnlyAnswer && !onlyAnswers(known)) throw new Error(`"${domain}.${service}" may change something. Use call_service.`)
    const { response } = read(SERVED, await send({
      type: 'call_service', domain, service, ...(target && { target }), ...(data && { service_data: data }), ...(known.response && { return_response: true }),
    }))
    return response
  }

  /** The appointments of each calendar. */
  const calendar = async (input: Json) => {
    const ids = idsIn(input) ?? Object.keys((await homeNow()).entities).filter((id) => id.startsWith('calendar.'))
    if (!ids.length) return {}
    const answer = await serve({
      domain: 'calendar', service: 'get_events', target: { entity_id: ids },
      data: { start_date_time: momentOf(input.start, today()), end_date_time: momentOf(input.end, today(7)) },
    }, true)
    return Object.fromEntries(Object.entries(read(EVENTS, answer, STRANGE)).map(([id, { events }]) => [id, events]))
  }

  const answers: Readonly<Record<string, (input: Json) => Promise<unknown>>> = {
    states: async (input) => {
      const ids = idsIn(input)
      const area = input.area === undefined ? null : String(input.area).toLowerCase()
      const { entities, areas } = await homeNow()
      return Object.entries(entities)
        .filter(([id]) => (!ids || ids.includes(id)) && (area === null || areas.get(id)?.area.toLowerCase() === area) && (input.kind === undefined || id.startsWith(`${input.kind}.`)))
        .map(([id, { state, attributes, changed }]) => ({
          entity_id: id, state, attributes: Object.fromEntries(Object.entries(attributes).filter(([name]) => !SECRET.includes(name))), last_changed: dateOf(changed), area: areas.get(id)?.area || null,
        }))
    },
    call_service: (input) => serve(input as Call, false),
    ask_service: (input) => serve(input as Call, true),
    calendar,
    list_events: async (input) => {
      const span = spanOf(input)
      const { entities } = await homeNow()
      const all = await calendar({ start: span.from.toISOString(), end: span.to.toISOString() })
      return answerOf(Object.entries(all).flatMap(([id, events]) => events.map(({ summary, location, start, end }) => ({
        who: String(entities[id]?.attributes.friendly_name ?? id), title: summary, place: location, isAllDay: String(start).length === 10, start: momentIn(start, span.from), end: momentIn(end, span.from),
      }))), span)
    },
    history: async (input) => {
      const ids = idsIn(input)
      if (!ids) throw new Error('Say in "ids" what the history is of.')
      const answer = read(HISTORY, await send({
        type: 'history/history_during_period', entity_ids: ids, minimal_response: true, no_attributes: true,
        start_time: momentOf(input.start, new Date(Date.now() - 24 * HOUR)), end_time: momentOf(input.end, new Date()),
      }), STRANGE)
      return Object.fromEntries(Object.entries(answer).map(([id, all]) => [id, all.map(({ s, lc, lu }) => ({ state: s, last_changed: dateOf(lc ?? lu) }))]))
    },
    energy_history: async (input) => {
      const asked = rowsAsked(input, new Date())
      const { hasBattery, ...meters } = await metersFor(input.meters)
      const ids = Object.values(meters).flat()
      if (!ids.length) throw new Error('Home Assistant has no energy dashboard yet. Fill it in there, or say in "meters" which statistics count.')
      const statistics = asked.starts.length ? readStatistics(await send({
        type: 'recorder/statistics_during_period', start_time: asked.from.toISOString(), end_time: asked.until.toISOString(),
        statistic_ids: ids, period: asked.part, units: { energy: 'kWh' }, types: ['change'],
      })) : {}
      return { unit: 'kWh', rows: rowsOf(statistics, meters, asked, hasBattery) }
    },
  }

  return {
    actions: async () => {
      const all = await readServices()
      const lists: Readonly<Record<string, string>> = { call_service: namesOf(all, (one) => !onlyAnswers(one)), ask_service: namesOf(all, onlyAnswers) }
      return OFFERS.map((one) => (lists[one.name] ? { ...one, what: `${one.what} This home has: ${lists[one.name]}.` } : one))
    },
    call: (action, input) => answers[action](Object(input)),
    watch: (action, changed) => {
      if (action !== 'states') return null
      listeners.add(changed)
      return () => { listeners.delete(changed) }
    },
  }
}
