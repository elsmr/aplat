import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { ERR_INVALID_AUTH, createConnection, createLongLivedTokenAuth } from 'home-assistant-js-websocket'
import type { Connection } from 'home-assistant-js-websocket'
import { nothingKnown, readEntities, readEvents } from './home-data.ts'
import type { EntitiesMessage, Forecast, HomeData } from './home-data.ts'

export type Access = { url: string, token: string }

/** The file holds a secret, so problems with it never show what is in it. */
export const readAccess = (file: string): Access => {
  try {
    const { url, token } = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof url === 'string' && URL.canParse(url) && typeof token === 'string' && token) return { url, token }
  } catch {}
  throw new Error(`${file} must be a file like { "url": "http://homeassistant.local:8123", "token": "..." }`)
}

const SECOND = 1000
const MOST_FOR_ANSWER = 10 * SECOND
const BETWEEN_PINGS = 30 * SECOND
/** The days of a calendar are fixed when we ask, so we ask again every hour. */
const HOUR = 3600 * SECOND
const DAYS = 8
const DAY = 24 * HOUR

/** 1, 2, 4 and so on, at most `most` seconds. */
const pauseAfter = (failures: number, most: number) => Math.min(2 ** failures, most) * SECOND

const inTime = async <T>(work: Promise<T>): Promise<T> => {
  const stop = new AbortController()
  const tooLate = wait(MOST_FOR_ANSWER, null, { signal: stop.signal }).then(() => { throw new Error('no answer') })
  try {
    return await Promise.race([work, tooLate])
  } finally {
    tooLate.catch(() => {})
    stop.abort()
  }
}

const reasonOf = (error: unknown) => {
  const { code, message } = Object(error)
  return String(message ?? code ?? error)
}

export const connectTo = async ({ url, token }: Access) => {
  const connecting = createConnection({ auth: createLongLivedTokenAuth(url.replace(/\/$/, ''), token), setupRetry: 0 })
  try {
    return await inTime(connecting)
  } catch (error) {
    connecting.then((late) => late.close(), () => {})
    throw error
  }
}

/**
 * Follows the entities in `wanted`, and only those: nothing else ever leaves Home Assistant.
 * The library can connect again by itself, but then some subscriptions stay away without a word. So every
 * connection here is a new one that asks for everything again.
 */
export const followHome = (access: Access, wanted: readonly string[], show: (data: HomeData) => void, say: (text: string) => void) => {
  let data = nothingKnown
  let current: Connection | null = null
  const learn = (news: Partial<HomeData>) => {
    data = { ...data, ...news, isAway: false, at: new Date() }
    show(data)
  }

  /** Asks until it works, for as long as this connection lives. Something may still be starting in Home Assistant. */
  const keepAsking = async (what: string, signal: AbortSignal, ask: () => Promise<unknown>) => {
    for (let failures = 0; !signal.aborted; failures++) {
      const problem = await inTime(ask()).then(() => null, reasonOf)
      if (problem === null || signal.aborted) return
      if (failures === 0) say(`No ${what} yet: ${problem}`)
      await wait(pauseAfter(failures + 2, 600), null, { signal }).catch(() => {})
    }
  }

  const followForecasts = (connection: Connection, signal: AbortSignal, id: string) => {
    for (const type of ['daily', 'hourly'] as const) {
      keepAsking(`${type} forecast of ${id}`, signal, () => connection.subscribeMessage<{ forecast: Forecast[] | null }>(
        ({ forecast }) => { if (forecast) learn({ [type]: { ...data[type], [id]: forecast } }) },
        { type: 'weather/subscribe_forecast', entity_id: id, forecast_type: type },
      ))
    }
  }

  const followCalendar = async (connection: Connection, signal: AbortSignal, id: string) => {
    while (!signal.aborted) {
      const start = new Date(new Date().setHours(0, 0, 0, 0))
      let stop = () => Promise.resolve()
      await keepAsking(`events of ${id}`, signal, async () => {
        stop = await connection.subscribeMessage<{ events: Record<string, unknown>[] | null }>(
          ({ events }) => { if (events) learn({ events: { ...data.events, [id]: readEvents(events) } }) },
          { type: 'calendar/event/subscribe', entity_id: id, start: start.toISOString(), end: new Date(+start + DAYS * DAY).toISOString() },
        )
      })
      await wait(HOUR, null, { signal }).catch(() => {})
      if (!signal.aborted) await stop().catch(() => {})
    }
  }

  const followEntities = (connection: Connection) => new Promise<void>((resolve, reject) => {
    let entities: HomeData['entities'] = {}
    connection.subscribeMessage<EntitiesMessage>((message) => {
      entities = readEntities(entities, message)
      learn({ entities })
      resolve()
    }, { type: 'subscribe_entities', entity_ids: wanted }).catch(reject)
  })

  /** Resolves with the reason when the connection is gone. */
  const live = async (connection: Connection, signal: AbortSignal) => {
    const gone = new Promise<never>((_, reject) => connection.addEventListener('disconnected', () => reject(new Error('connection lost'))))
    gone.catch(() => {})
    await Promise.race([gone, inTime(followEntities(connection))])
    say('Home Assistant is there')
    for (const id of wanted.filter((one) => one.startsWith('weather.'))) followForecasts(connection, signal, id)
    for (const id of wanted.filter((one) => one.startsWith('calendar.'))) followCalendar(connection, signal, id)
    while (true) {
      await Promise.race([gone, wait(BETWEEN_PINGS, null, { signal })])
      await Promise.race([gone, inTime(connection.ping())])
      data = { ...data, at: new Date() }
    }
  }

  const run = async () => {
    for (let failures = 0; ; failures++) {
      const stop = new AbortController()
      const start = performance.now()
      try {
        current = await connectTo(access)
        await live(current, stop.signal)
      } catch (error) {
        stop.abort()
        current?.close()
        current = null
        if (error === ERR_INVALID_AUTH) return say('Home Assistant refuses the token. Correct it and start the server again')
        if (performance.now() - start > 60 * SECOND) failures = 0
        if (!data.isAway || failures === 0) say(`Home Assistant is away: ${reasonOf(error)}`)
        data = { ...data, isAway: true }
        show(data)
      }
      await wait(pauseAfter(failures, 60))
    }
  }
  if (wanted.length) run()

  return { connection: () => current }
}
