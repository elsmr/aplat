/** What a page can say about its screen and the apps behind it, as on a phone. */
import type { Things } from './things/things.ts'

export type App = { name: string, isAway: boolean, awaySince: string | null, things: readonly string[] }
/** `wifi.bars` go from 1 to 4. `wifi.name` is null while the screen does not tell it. `things` are the names on the page of what comes from an app. */
export type State = { since: string | null, wifi: { bars: number, name: string | null } | null, apps: readonly App[] }
export type Status = {
  /** Calls the listener now and at every change. Returns a function that ends it. */
  listen: (listener: (state: State) => void) => () => void
  /** Lets the whole screen flash, against traces. */
  clean: () => void
}
export const noStatus: Status = { listen: () => () => {}, clean: () => {} }

const LOOK_EVERY = 2000
/** In dBm: from here on one bar more. */
const BARS = [-80, -70, -60]
/** Between two steps the signal goes up and down all day, and each change is drawn. */
const SURE = 3
export const barsOf = (before: number | null, dbm: number) => {
  const bars = (by: number) => 1 + BARS.filter((least) => dbm + by >= least).length
  const [least, most] = [bars(-SURE), bars(SURE)]
  return before === null ? bars(0) : Math.min(most, Math.max(least, before))
}

type Seen = { since: Date | null, wifi: number | null, network: string | null }
/** `seen` is what we know of the screen now, and `apps` those that the page uses, by their names in the settings. */
export const openStatus = (seen: () => Seen, apps: () => readonly { name: string, title: string, things: readonly string[] }[], stateOf: Things['stateOf'], clean: () => void): Status => {
  let bars: number | null = null
  const now = (): State => {
    const { since, wifi, network } = seen()
    bars = wifi === null ? null : barsOf(bars, wifi)
    return {
      since: since?.toISOString() ?? null, wifi: bars === null ? null : { bars, name: network },
      apps: apps().map(({ name, title, things }) => {
        const { state, awaySince } = stateOf(name)
        return { name: title, isAway: state === 'away', awaySince: awaySince?.toISOString() ?? null, things }
      }),
    }
  }
  return {
    listen: (listener) => {
      let last = ''
      const look = () => {
        const state = now()
        if (JSON.stringify(state) === last) return
        last = JSON.stringify(state)
        listener(state)
      }
      look()
      const timer = setInterval(look, LOOK_EVERY)
      return () => clearInterval(timer)
    },
    clean,
  }
}
