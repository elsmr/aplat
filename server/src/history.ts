/** What a person may want to look back at of a screen, on the disk: its battery, and when it was away from the server. */
import * as v from 'valibot'
import { POWERS } from './battery.ts'
import type { Battery, Level } from './battery.ts'
import { eachOf } from '@elsmr/aplat-core'
import { barsOf } from './status.ts'

/** What a page gets, the oldest first, with moments as ISO text. `since` is from when on anything is known, null when nothing is. */
export type History = {
  since: string | null
  /** Each holds until the next. The first can be from before `since`. */
  battery: readonly (Battery & { at: string })[]
  /** `to` is null while it lasts. `isServer` when the server was off or asleep, so that it was no fault of the screen. */
  away: readonly { from: string, to: string | null, isServer: boolean }[]
  /** From 1 to 4 bars, about once an hour. */
  wifi: readonly { at: string, bars: number }[]
}
export const noHistory = (): History => ({ since: null, battery: [], away: [], wifi: [] })

const AWAY = v.object({ from: v.number(), to: v.nullable(v.number()), isServer: v.boolean() })
type Away = v.InferOutput<typeof AWAY>
const all = <const S extends v.GenericSchema>(schema: S) => v.pipe(v.array(schema), v.readonly())
/** `seen` is when the server last ran, null while the screen never connected: one that only fetches pictures is never away. */
const KEPT = v.object({
  since: v.nullable(v.number()), seen: v.nullable(v.number()),
  battery: all(v.object({ power: v.picklist(POWERS), percent: v.nullable(v.number()), at: v.number() })),
  away: all(AWAY), wifi: all(v.object({ at: v.number(), bars: v.number() })),
})
type Kept = v.InferOutput<typeof KEPT>
type All = Readonly<Record<string, Kept>>
const NOTHING: Kept = { since: null, seen: null, battery: [], away: [], wifi: [] }

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const LONGEST = 30 * 24 * HOUR
/** Of each kind, for a screen that never comes to rest. */
const MOST = 3000
/** A screen that is back sooner was not away. */
const SHORTEST = MINUTE
/** The computer slept when nothing happened for so long, because `beat` comes every minute. */
const ASLEEP = 3 * MINUTE
/** A screen can be gone some time before the server stops, and back some time after it started. That is still the server. */
const AROUND = 2 * MINUTE
/** Between two writes when only `seen` is new. */
const WRITE_EVERY = 5 * MINUTE

const isLong = ({ from, to }: Away) => to === null || to - from >= SHORTEST

/** The server was off from `seen` until now. The screen is offline from now on, until it connects. */
const wasOff = (one: Kept, now: number): Kept => {
  if (one.seen === null) return one
  const last = one.away.at(-1)
  const open = last?.to === null ? last : null
  if (open && one.seen - open.from > AROUND) return { ...one, seen: now }
  const before = open ? one.away.slice(0, -1) : one.away
  const server = before.at(-1)
  const isSame = open && server?.isServer && server.to === open.from
  const from = isSame ? server.from : open?.from ?? one.seen
  return { ...one, seen: now, away: [...isSame ? before.slice(0, -1) : before, { from, to: now, isServer: true }, { from: now, to: null, isServer: false }] }
}
const goOn = (one: Kept, now: number): Kept => (one.seen === null ? one : now - one.seen > ASLEEP ? wasOff(one, now) : { ...one, seen: now })

const isBack = (one: Kept, now: number): Kept => {
  const last = one.away.at(-1)
  if (last?.to !== null) return { ...one, since: one.since ?? now, seen: now }
  const before = one.away.slice(0, -1)
  const server = before.at(-1)
  const isStillServer = server?.isServer && server.to === last.from && now - last.from < AROUND
  const away = isStillServer ? [...before.slice(0, -1), { ...server, to: now }] : [...before, { ...last, to: now }]
  return { ...one, away: away.filter(isLong) }
}
const isGone = (one: Kept, now: number): Kept => (one.seen === null || one.away.at(-1)?.to === null ? one : { ...one, away: [...one.away, { from: now, to: null, isServer: false }] })

const withBattery = (one: Kept, { power, percent }: Battery, now: number): Kept => {
  const last = one.battery.at(-1)
  return last?.power === power && last.percent === percent ? one : { ...one, since: one.since ?? now, battery: [...one.battery, { at: now, percent, power }] }
}
/** 0 is what a screen says while it does not know. */
const withWifi = (one: Kept, dbm: number, now: number): Kept => {
  const last = one.wifi.at(-1)
  return dbm === 0 || (last && now - last.at < HOUR) ? one : { ...one, wifi: [...one.wifi, { at: now, bars: barsOf(last?.bars ?? null, dbm) }] }
}

const withoutOld = (one: Kept, now: number): Kept => {
  const first = now - LONGEST
  return {
    ...one,
    battery: one.battery.filter((_, i, all) => i === all.length - 1 || all[i + 1].at > first).slice(-MOST),
    away: one.away.filter(({ to }) => to === null || to > first).slice(-MOST),
    wifi: one.wifi.filter(({ at }) => at > first).slice(-MOST),
  }
}

const textOf = (at: number) => new Date(at).toISOString()
const told = ({ since, battery, away, wifi }: Kept, now: number): History => ({
  since: since === null ? null : textOf(Math.max(since, now - LONGEST)),
  battery: battery.map((one) => ({ ...one, at: textOf(one.at) })),
  away: away.map(({ from, to, isServer }) => ({ from: textOf(from), to: to === null ? null : textOf(to), isServer })),
  wifi: wifi.map((one) => ({ ...one, at: textOf(one.at) })),
})

const levelOf = ({ seen, battery }: Kept): Level | null => {
  const last = battery.at(-1)
  return last && last.percent !== null ? { at: seen ?? last.at, exact: last.percent, shown: last.percent } : null
}

/** What one screen tells. */
export type Diary = ReturnType<ReturnType<typeof openHistories>['of']>

/** `start` is what was on the disk when the server started, at `now`. */
export const openHistories = (start: unknown, write: (all: All) => Promise<void>, now = Date.now()) => {
  let first: All = eachOf(KEPT, start)
  let all = new Map(Object.entries(first).map(([id, one]) => [id, wasOff(one, now)]))
  let written = ''
  let writtenAt = -Infinity
  const kept = (id: string) => all.get(id) ?? NOTHING
  const change = (id: string, to: (one: Kept) => Kept, now: number) => { all = new Map(all).set(id, to(goOn(kept(id), now))) }
  const save = async (now: number) => {
    const text = JSON.stringify([...all].map(([id, one]) => [id, { ...one, seen: null }]))
    if (text === written && now - writtenAt < WRITE_EVERY) return
    await write(Object.fromEntries(all))
    written = text
    writtenAt = now
  }
  return {
    of: (id: string) => ({
      /** Where the meter was when the server stopped. */
      level: () => (Object.hasOwn(first, id) ? levelOf(first[id]) : null),
      battery: (battery: Battery, now = Date.now()) => change(id, (one) => withBattery(one, battery, now), now),
      wifi: (dbm: number, now = Date.now()) => change(id, (one) => withWifi(one, dbm, now), now),
      /** It connected, or said something. */
      here: (now = Date.now()) => change(id, (one) => isBack(one, now), now),
      gone: (now = Date.now()) => change(id, (one) => isGone(one, now), now),
      read: (now = Date.now()) => told(withoutOld(kept(id), now), now),
    }),
    /** Has to come every minute. Writes what is new, and now and then that the server still runs. */
    beat: (now = Date.now()) => {
      all = new Map([...all].map(([id, one]) => [id, withoutOld(goOn(one, now), now)]))
      return save(now)
    },
    /** Another screen can get its id. */
    forget: (id: string, now = Date.now()) => {
      const { [id]: _, ...others } = first
      first = others
      all = new Map([...all].filter(([one]) => one !== id))
      return save(now)
    },
  }
}
