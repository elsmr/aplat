/** The air in the room: °C with one digit, and relative humidity in whole percent. */
export type Air = { celsius: number, humidity: number }

const isSame = (a: Air | null, b: Air) => a?.celsius === b.celsius && a.humidity === b.humidity

/** How much water the air can hold, by the formula of Magnus: https://en.wikipedia.org/wiki/Clausius–Clapeyron_relation */
const mostWater = (celsius: number) => Math.exp(17.625 * celsius / (celsius + 243.04))

/** What a thermometer in the room says, when the one in the screen is so many degrees `tooWarm`. The same water is more percent in colder air. */
export const roomOf = ({ celsius, humidity }: Air, tooWarm: number): Air => {
  const room = celsius - tooWarm
  return { celsius: Math.round(room * 10) / 10, humidity: Math.min(100, Math.round(humidity * mostWater(celsius) / mostWater(room))) }
}

export type Sniffer = ReturnType<typeof openSniffer>
/** The air around one screen, in memory. */
export const openSniffer = (first = 0) => {
  const listeners = new Set<(air: Air) => void>()
  let tooWarm = first
  let measured: Air | null = null
  /** Null while nothing is known. */
  let air: Air | null = null
  const tell = () => {
    if (!measured) return
    const next = roomOf(measured, tooWarm)
    if (isSame(air, next)) return
    air = next
    for (const listener of listeners) listener(next)
  }
  return {
    state: () => air,
    hear: (next: Air) => { measured = next; tell() },
    correct: (next: number) => { tooWarm = next; tell() },
    /** Calls the listener now, once something is known, and at every change. Returns a function that ends it. */
    listen: (listener: (air: Air) => void) => {
      listeners.add(listener)
      if (air) listener(air)
      return () => { listeners.delete(listener) }
    },
  }
}
