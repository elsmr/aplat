import { setTimeout as wait } from 'node:timers/promises'
import * as v from 'valibot'
import { Connection, ERR_INVALID_AUTH, createLongLivedTokenAuth } from 'home-assistant-js-websocket'
import type { ConnectionOptions } from 'home-assistant-js-websocket'
import { LOOSELY, maybe, read, readJson } from '../../contract.ts'
import { makeOld, nothingKnown, readEntities, readEvent, readPart } from './data.ts'
import type { HomeData } from './data.ts'
import { placesIn } from './list.ts'

/** Null when Home Assistant could not get them. */
const FORECASTS = v.pipe(LOOSELY, v.object({ forecast: maybe(v.array(v.unknown())) }))
const EVENTS = v.pipe(LOOSELY, v.object({ events: maybe(v.array(v.unknown())) }))

type Stop = () => Promise<void>
/** Asks until it works, for as long as a connection lives. */
export type KeepAsking = (what: string, ask: () => Promise<Stop>) => void
const ACCESS = v.object({ url: v.pipe(v.string(), v.url()), token: v.pipe(v.string(), v.minLength(1)) })
export type Access = v.InferOutput<typeof ACCESS>

/** A problem with it never shows what is in it. */
export const accessOf = (secret: unknown): Access => read(ACCESS, secret, 'The address and token must be in a file like { "url": "http://homeassistant.local:8123", "token": "..." }')

const SECOND = 1000
const MOST_FOR_ANSWER = 10 * SECOND
const BETWEEN_PINGS = 30 * SECOND
/** The days of a calendar are fixed when we ask, and nothing tells when a lamp gets another area, so we ask both again every hour. */
const HOUR = 3600 * SECOND
const DAYS = 8
const DAY = 24 * HOUR

/** 1, 2, 4 and so on, at most `most` seconds. */
const pauseAfter = (failures: number, most: number) => Math.min(2 ** failures, most) * SECOND

export const inTime = async <T>(work: Promise<T>): Promise<T> => {
  const stop = new AbortController()
  const tooLate = wait(MOST_FOR_ANSWER, null, { signal: stop.signal }).then(() => { throw new Error('no answer') })
  try {
    return await Promise.race([work, tooLate])
  } finally {
    tooLate.catch(() => {})
    stop.abort()
  }
}

export const reasonOf = (error: unknown) => {
  const { code, message } = Object(error)
  return String(message ?? code ?? error)
}

/** For someone who just filled in the address and token. */
export const explain = (error: unknown) => {
  if (error === ERR_INVALID_AUTH) return 'Home Assistant refuses the token.'
  const reason = reasonOf(error)
  return ['no answer', 'no connection'].includes(reason) ? 'Home Assistant does not answer at this address.' : reason
}

type Socket = Awaited<ReturnType<ConnectionOptions['createSocket']>>

/** The first messages of a connection. */
const HELLO = v.pipe(LOOSELY, v.object({ type: maybe(v.string()), ha_version: maybe(v.string()) }))
const helloIn = (text: unknown) => {
  try {
    return readJson(HELLO, String(text))
  } catch {
    return null
  }
}

/** Signs in. The same thing in the library waits for ever when Home Assistant takes the connection and then says nothing. */
const createSocket = ({ auth }: ConnectionOptions) => new Promise<Socket>((resolve, reject) => {
  if (!auth) return reject(new Error('no token'))
  const socket = new WebSocket(auth.wsUrl)
  const stop = (reason: unknown) => {
    clearTimeout(tooLate)
    socket.close()
    reject(reason)
  }
  const tooLate = setTimeout(stop, MOST_FOR_ANSWER, new Error('no answer'))
  const hear = ({ data }: MessageEvent) => {
    const { type = null, ha_version: haVersion = null } = helloIn(data) ?? {}
    if (type === 'auth_required') socket.send(JSON.stringify({ type: 'auth', access_token: auth.accessToken }))
    if (type === 'auth_invalid') stop(ERR_INVALID_AUTH)
    if (type !== 'auth_ok') return
    clearTimeout(tooLate)
    socket.removeEventListener('message', hear)
    resolve(Object.assign(socket, { haVersion: haVersion ?? '' }))
  }
  socket.addEventListener('message', hear)
  socket.addEventListener('close', () => stop(new Error('no connection')))
  socket.addEventListener('error', () => stop(new Error('no connection')))
})

export const connectTo = async ({ url, token }: Access) => {
  const options = { auth: createLongLivedTokenAuth(url.replace(/\/$/, ''), token), setupRetry: 0, createSocket }
  return new Connection(await createSocket(options), options)
}

/**
 * Follows the entities in `wanted`, and only those: nothing else ever leaves Home Assistant.
 * The library can connect again by itself, but then some subscriptions stay away without a word. So every
 * connection here is a new one that asks for everything again. `greet` gets every one of them, also when nothing is wanted.
 */
export const followHome = (access: Access, first: readonly string[], show: (data: HomeData) => void, say: (text: string) => void, greet?: (connection: Connection, keepAsking: KeepAsking) => void) => {
  let wanted = first
  let data = nothingKnown
  /** Follows what is wanted now in the connection that is open. A new connection does that by itself. */
  let followAgain = () => {}
  let current: Connection | null = null
  let isRunning = false
  /** For who waits until there is a connection. */
  let arriving = Promise.withResolvers<Connection>()
  const closing = new AbortController()
  const learn = (news: Partial<HomeData>) => {
    data = { ...data, ...news }
    show(data)
  }

  /** Asks until it works, for as long as this connection lives. Something may still be starting in Home Assistant. */
  const keepAsking = async (what: string, signal: AbortSignal, ask: () => Promise<Stop>): Promise<Stop> => {
    for (let failures = 0; !signal.aborted; failures++) {
      const asked = ask()
      try {
        return await inTime(asked)
      } catch (error) {
        asked.then((stop) => stop(), () => {}).catch(() => {})
        if (failures === 0 && !signal.aborted) say(`No ${what} yet: ${reasonOf(error)}`)
      }
      await wait(pauseAfter(failures + 2, 600), null, { signal }).catch(() => {})
    }
    return async () => {}
  }

  const followForecasts = (connection: Connection, signal: AbortSignal, id: string) => {
    for (const type of ['daily', 'hourly'] as const) {
      void keepAsking(`${type} forecast of ${id}`, signal, () => connection.subscribeMessage<unknown>(
        (message) => learn({ [type]: readPart(data[type], id, read(FORECASTS, message).forecast, (one) => one) }),
        { type: 'weather/subscribe_forecast', entity_id: id, forecast_type: type },
      ))
    }
  }

  /** Without them a home is whole too, so nothing waits for them. */
  const askPlaces = async (connection: Connection, signal: AbortSignal) => {
    while (!signal.aborted) {
      await inTime(placesIn(connection)).then((places) => { if (!signal.aborted) learn({ places }) }, (error) => { if (!signal.aborted) say(`No areas: ${reasonOf(error)}`) })
      await wait(HOUR, null, { signal }).catch(() => {})
    }
  }

  /** The old answer is followed until there is a new one, so that a home that refuses never leaves a page without news. */
  const followCalendar = async (connection: Connection, signal: AbortSignal, id: string) => {
    let stopBefore: Stop = async () => {}
    while (!signal.aborted) {
      const start = new Date(new Date().setHours(0, 0, 0, 0))
      const stop = await keepAsking(`events of ${id}`, signal, () => connection.subscribeMessage<unknown>(
        (message) => learn({ events: readPart(data.events, id, read(EVENTS, message).events, readEvent) }),
        { type: 'calendar/event/subscribe', entity_id: id, start: start.toISOString(), end: new Date(+start + DAYS * DAY).toISOString() },
      ))
      if (!signal.aborted) await stopBefore().catch(() => {})
      stopBefore = stop
      await wait(HOUR, null, { signal }).catch(() => {})
    }
  }

  /** Resolves when the first states are there, with what ends it. Calls `fail` when they stop making sense. */
  const followEntities = (connection: Connection, ids: readonly string[], fail: (error: unknown) => void) => new Promise<Stop>((resolve, reject) => {
    let entities: HomeData['entities'] = {}
    const asked = connection.subscribeMessage<unknown>((message) => {
      try {
        entities = readEntities(entities, message)
        resolve(asked)
        if (ids !== wanted) return
        learn({ ...(data.isAway ? makeOld(data) : {}), entities, isAway: false, at: new Date() })
      } catch (error) {
        fail(error)
      }
    }, { type: 'subscribe_entities', entity_ids: ids })
    asked.catch(reject)
  })

  /** Fails with the reason when the connection is gone. */
  const live = async (connection: Connection, signal: AbortSignal) => {
    signal.throwIfAborted()
    const { promise: gone, reject: fail } = Promise.withResolvers<never>()
    gone.catch(() => {})
    connection.addEventListener('disconnected', () => fail(new Error('connection lost')))
    /** The lists of a thing that is not wanted any more still arrive until the connection ends. No page sees them. */
    const withLists = new Set<string>()
    let isPlaced = false
    const follow = async (before: Promise<Stop>) => {
      const stopBefore = await before
      const ids = wanted
      // Home Assistant would send everything for an empty list.
      if (!ids.length) {
        learn({ isAway: false, at: new Date() })
        return async () => {}
      }
      const stop = await inTime(followEntities(connection, ids, fail))
      stopBefore().catch(() => {})
      if (!isPlaced) {
        isPlaced = true
        void askPlaces(connection, signal)
      }
      for (const id of ids.filter((one) => !withLists.has(one))) {
        withLists.add(id)
        if (id.startsWith('weather.')) followForecasts(connection, signal, id)
        if (id.startsWith('calendar.')) void followCalendar(connection, signal, id)
      }
      return stop
    }
    greet?.(connection, (what, ask) => { void keepAsking(what, signal, ask) })
    let following = follow(Promise.resolve(async () => {}))
    followAgain = () => {
      following = follow(following)
      following.catch(fail)
    }
    await Promise.race([gone, following])
    say('Home Assistant is there')
    while (true) {
      await Promise.race([gone, wait(BETWEEN_PINGS, null, { signal })])
      await Promise.race([gone, inTime(connection.ping())])
      data = { ...data, at: new Date() }
    }
  }

  const run = async () => {
    for (let failures = 0; !closing.signal.aborted; failures++) {
      const stop = new AbortController()
      const start = performance.now()
      try {
        current = await connectTo(access)
        arriving.resolve(current)
        await live(current, AbortSignal.any([stop.signal, closing.signal]))
      } catch (error) {
        stop.abort()
        current?.close()
        if (current) arriving = Promise.withResolvers<Connection>()
        current = null
        if (closing.signal.aborted) return
        if (error === ERR_INVALID_AUTH) {
          say('Home Assistant refuses the token')
          arriving.promise.catch(() => {})
          arriving.reject(new Error('Home Assistant refuses the token.'))
          return show({ ...data, isAway: true })
        }
        if (performance.now() - start > 60 * SECOND) failures = 0
        if (!data.isAway || failures === 0) say(`Home Assistant is offline: ${reasonOf(error)}`)
        data = { ...data, isAway: true }
        show(data)
      }
      await wait(pauseAfter(failures, 60), null, { signal: closing.signal }).catch(() => {})
    }
  }
  const start = () => {
    if (isRunning) return
    isRunning = true
    void run()
  }
  if (wanted.length || greet) start()

  return {
    connection: () => current,
    /** The connection, also when nothing was followed until now. Fails when it does not come. */
    reach: () => {
      start()
      return inTime(arriving.promise).catch((error) => { throw new Error(reasonOf(error) === 'no answer' ? 'Home Assistant is offline.' : reasonOf(error)) })
    },
    want: (next: readonly string[]) => {
      wanted = next
      followAgain()
    },
    close: () => {
      closing.abort()
      current?.close()
    },
  }
}
