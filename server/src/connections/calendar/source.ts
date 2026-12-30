import { setTimeout as wait } from 'node:timers/promises'
import * as v from 'valibot'
import { LOOSELY } from '@elsmr/aplat-core'
import { LIST_EVENTS, answerOf, spanOf, today } from '../../things/appointments.ts'
import { bytesOf } from '../../things/connection.ts'
import type { Source } from '../../things/connection.ts'
import type { Thing } from '@elsmr/aplat-kit'
import { readCalendar } from './read.ts'
import type { Calendar } from './read.ts'

const SECOND = 1000
const MOST_FOR_ANSWER = 12 * SECOND
const BETWEEN = 600 * SECOND
/** As many as Home Assistant is asked for. */
const DAYS = 8
const AFTER_PROBLEM = 60 * SECOND
const MOST_BYTES = 20_000_000
const MOST_CALENDARS = 20
const MOST_REDIRECTS = 5

type Known = { calendar: Calendar, etag: string | null, at: Date }

/** Errors never show an address: whoever has it can read the calendar. */
const addressesIn = (secret: unknown): [who: string, address: URL][] => {
  const all = Object.entries(v.parse(LOOSELY, v.parse(LOOSELY, secret).calendars))
  if (!all.length || all.length > MOST_CALENDARS) throw new Error(`Give 1 to ${MOST_CALENDARS} calendars, each with a name and its address.`)
  return all.map(([who, given]) => {
    const text = String(given).trim().replace(/^webcals?:/i, 'https:')
    const address = /^https?:/i.test(text) && URL.canParse(text) ? new URL(text) : null
    if (!who.trim() || who.length > 40) throw new Error('The name of a calendar has 1 to 40 letters.')
    if (!address || address.username || address.password) throw new Error(`"${who}" needs an address that starts with https:// or webcal://, without a password.`)
    return [who, address]
  })
}

const REASONS: ReadonlyMap<number, string> = new Map([
  [401, 'The calendar does not let us in. Is this its secret or public address?'], [403, 'The calendar does not let us in. Is this its secret or public address?'],
  [404, 'There is no calendar at this address. Copy the address again.'], [410, 'There is no calendar at this address any more. Copy the address again.'], [429, 'The calendar wants fewer requests.'],
])

/** Follows a redirect only to https or to the same place, so that nobody between us and the calendar gets the address. */
const follow = async (address: URL, headers: Record<string, string>, signal: AbortSignal, most = MOST_REDIRECTS): Promise<Response> => {
  const answer = await fetch(address, { redirect: 'manual', headers, signal })
  const next = answer.headers.get('location')
  if (![301, 302, 303, 307, 308].includes(answer.status) || !next) return answer
  await answer.body?.cancel()
  const to = URL.canParse(next, address) ? new URL(next, address) : null
  if (!most || !to || (to.protocol !== 'https:' && to.origin !== address.origin)) throw new Error('The calendar sends us to an address that we do not follow.')
  return follow(to, headers, signal, most - 1)
}

/** The text of a calendar, or null when it is still the one with this `etag`. */
const load = async (address: URL, etag: string | null, closing?: AbortSignal) => {
  const tooLate = AbortSignal.timeout(MOST_FOR_ANSWER)
  try {
    const answer = await follow(address, { accept: 'text/calendar, */*;q=0.5', ...(etag && { 'if-none-match': etag }) }, closing ? AbortSignal.any([closing, tooLate]) : tooLate)
    if (answer.ok) return { text: (await bytesOf(answer, MOST_BYTES)).toString().replace(/^\uFEFF/, ''), etag: answer.headers.get('etag') }
    await answer.body?.cancel()
    if (answer.status === 304 && etag) return null
    throw new Error(REASONS.get(answer.status) ?? `The calendar answered ${answer.status}.`)
  } catch (error) {
    if (tooLate.aborted) throw new Error('The calendar does not answer.')
    throw error instanceof TypeError ? new Error('There is no connection to the calendar.') : error
  }
}

const refreshed = async (address: URL, known: Known | null, closing?: AbortSignal): Promise<Known> => {
  const newest = await load(address, known?.etag ?? null, closing)
  if (!newest && known) return { ...known, at: new Date() }
  if (!newest) throw new Error('The calendar sent nothing.')
  return { calendar: await readCalendar(newest.text), etag: newest.etag, at: new Date() }
}

/** One calendar that is fetched only when someone asks, and then not again for a while. Everybody who asks meanwhile shares that. */
const openCalendar = ([who, address]: [string, URL], closing: AbortSignal, say: (text: string) => void) => {
  let known: Known | null = null
  let problem: string | null = null
  let until = 0
  let fetching: Promise<void> | null = null

  const refresh = async () => {
    const before = problem
    try {
      known = await refreshed(address, known, closing)
      problem = null
    } catch (error) {
      problem = (error as Error).message
    }
    until = Date.now() + (problem ? AFTER_PROBLEM : BETWEEN)
    if (problem !== before && !closing.aborted) say(problem ? `The calendar "${who}" is offline: ${problem}` : `The calendar "${who}" is there again`)
  }
  return async () => {
    if (Date.now() >= until) await (fetching ??= refresh().finally(() => { fetching = null }))
    return { who, known, problem }
  }
}

/** Calendars by their secret addresses, as Google, Apple, Outlook, Nextcloud and others give them. It only reads. */
export const calendar: Source<null> = {
  kind: 'calendar',
  label: 'Calendar',
  fields: [{ name: 'calendars', label: 'Calendars', help: 'The secret address of each calendar, with the name of who it is for.', type: 'addresses', isSecret: true }],
  offers: [LIST_EVENTS],
  read: ({ access }) => {
    if (typeof access !== 'string' || !access) throw new Error('it needs "access": the file with the addresses of the calendars.')
    return null
  },
  /** The name of a calendar is its id. */
  kinds: ['calendar'],
  kindOf: (id) => (id.trim() && id.length <= 40 ? 'calendar' : null),
  /** Sees whether every calendar is there. */
  list: async (_, secret) => {
    const all = addressesIn(secret)
    await Promise.all(all.map(([who, address]) => refreshed(address, null).catch((error) => { throw new Error(`"${who}": ${error.message}`) })))
    return all.map(([who]) => ({ id: who, kind: 'calendar', label: who }))
  },
  open: (_, secret, wanted, news, say) => {
    const closing = new AbortController()
    const calendars = addressesIn(secret).map((one) => openCalendar(one, closing.signal, say))
    const follow = async () => {
      while (!closing.signal.aborted) {
        const span = { from: today(), to: today(DAYS) }
        const all = (await Promise.all(calendars.map((ask) => ask()))).filter(({ who, known }) => known && wanted.includes(who))
        const things = all.map(({ who, known, problem }): [string, Thing] => [who, {
          kind: 'calendar', label: who, isThere: true, oldSince: problem ? known!.at.toISOString() : null,
          events: answerOf(known!.calendar(span).map((one) => ({ ...one, who })), span).events.map(({ title, start, end, place }) => ({ title, start, end, place })),
        }])
        if (!closing.signal.aborted) news({ isAway: !all.length, at: all.length ? new Date() : null, things: Object.fromEntries(things) })
        await wait(all.some(({ problem }) => problem) || !all.length ? AFTER_PROBLEM : BETWEEN, null, { signal: closing.signal }).catch(() => {})
      }
    }
    if (wanted.length) void follow()
    return {
      offer: {
        actions: async () => [LIST_EVENTS],
        call: async (_action, input) => {
          const span = spanOf(input)
          const all = await Promise.all(calendars.map((ask) => ask()))
          if (all.every(({ known }) => !known)) throw new Error(all.map(({ who, problem }) => `"${who}": ${problem}`).join(' '))
          return answerOf(
            all.flatMap(({ who, known }) => (known?.calendar(span) ?? []).map((one) => ({ ...one, who }))), span,
            all.flatMap(({ who, known, problem }) => (problem ? [{ who, problem, since: known?.at.toISOString() ?? null }] : [])),
          )
        },
      },
      act: async () => { throw new Error('A calendar cannot be changed here.') },
      close: () => closing.abort(),
    }
  },
}
