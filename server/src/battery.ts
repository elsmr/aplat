/** What a screen runs on. `none` is USB without a battery, `usb` is USB with a battery that does not charge. */
export const POWERS = ['none', 'battery', 'usb', 'charging', 'full'] as const
export type Power = typeof POWERS[number]
export type Reading = { power: Power, volts: number | null }
/** What a page gets. `percent` goes in steps of 5, and is null without a battery. */
export type Battery = { power: Power, percent: number | null }
/** `shown` stays until `exact` is clearly nearer to another step. */
export type Level = { at: number, exact: number, shown: number }

/**
 * Percent and volts of the battery in the reTerminal E1003, from the 101 points that Seeed measured:
 * https://github.com/Seeed-Projects/OSHW-reTerminal-Series-E-D/blob/8c8cd7ed3df6bc451c52f62aae5ced0b46cdf4a8/examples/official/SenseCraft_HMI/src/boards/reterminal_e1003/config.h
 */
const CURVE = [[0, 3.204], [5, 3.4016], [10, 3.4916], [20, 3.5969], [30, 3.6821], [40, 3.7724], [50, 3.8493], [60, 3.905], [70, 3.9493], [80, 3.9939], [90, 4.0509], [100, 4.11]]
const STEP = 5
/** More than half a step, so that a level between two steps does not go back and forth. */
const SURE = 4
/** In percent per minute, about as fast as it charges. The voltage jumps when charging starts or stops, the battery does not. */
const FASTEST = 0.5
/** Near the end the voltage is that of a full battery long before it is one. */
const MOST_WHILE_CHARGING = 95

export const percentOf = (volts: number) => {
  const next = CURVE.findIndex(([, most]) => volts < most)
  if (next < 1) return next ? 100 : 0
  const [[low, from], [high, to]] = [CURVE[next - 1], CURVE[next]]
  return low + (volts - from) / (to - from) * (high - low)
}

/** The limit of the charger in volts, when nobody said something else. Below that, a battery that is done charging is not full. */
const USUAL_LIMIT = 4.208

/** Null without a battery. */
export const follow = (before: Level | null, { power: told, volts }: Reading, at: number, limit = USUAL_LIMIT): Level | null => {
  const power = told === 'full' && limit < USUAL_LIMIT ? 'usb' : told
  if (power === 'none' || volts === null) return null
  const measured = power === 'full' ? 100 : Math.min(percentOf(volts), power === 'charging' ? MOST_WHILE_CHARGING : 100)
  if (!before || power === 'full') return { at, exact: measured, shown: Math.round(measured / STEP) * STEP }
  const most = Math.max(0, at - before.at) / 60_000 * FASTEST
  const exact = before.exact + Math.max(-most, Math.min(most, measured - before.exact))
  return { at, exact, shown: Math.abs(exact - before.shown) < SURE ? before.shown : Math.round(exact / STEP) * STEP }
}

export type Meter = ReturnType<typeof openMeter>
/** The battery of one screen, in memory. `first` is the level from before a restart: without it, one that charges would seem much fuller. */
export const openMeter = (first: Level | null = null) => {
  const listeners = new Set<(battery: Battery) => void>()
  let level = first
  let volts: number | null = null
  let limit = USUAL_LIMIT
  /** Null while nothing is known. */
  let battery: Battery | null = null
  return {
    state: () => ({ volts, battery }),
    hear: (reading: Reading, now = Date.now()) => {
      level = follow(level, reading, now, limit)
      volts = reading.volts
      const next = { power: reading.power, percent: level?.shown ?? null }
      if (battery?.power === next.power && battery.percent === next.percent) return
      battery = next
      for (const listener of listeners) listener(next)
    },
    /** From now on the charger stops at so many volts. */
    limitTo: (next: number) => { limit = next },
    /** Calls the listener now, once something is known, and at every change. Returns a function that ends it. */
    listen: (listener: (battery: Battery) => void) => {
      listeners.add(listener)
      if (battery) listener(battery)
      return () => { listeners.delete(listener) }
    },
  }
}
