/** In °C and percent relative humidity. */
export type Air = { celsius: number, humidity: number }
/** What a page and a home get: one digit, and whole percent. It is that of the device until `isRoom`: someone compared it with a thermometer in the room. */
export type Told = Air & { isRoom: boolean }

const isSame = (a: Told | null, b: Told) => a?.celsius === b.celsius && a.humidity === b.humidity && a.isRoom === b.isRoom

/** How much water the air can hold, by the formula of Magnus: https://en.wikipedia.org/wiki/Clausius–Clapeyron_relation */
const mostWater = (celsius: number) => Math.exp(17.625 * celsius / (celsius + 243.04))

/** What a thermometer in the room says, when the one in the screen is so many degrees `tooWarm`. The same water is more percent in colder air. */
export const roomOf = ({ celsius, humidity }: Air, tooWarm: number): Air => {
  const room = celsius - tooWarm
  return { celsius: Math.round(room * 10) / 10, humidity: Math.min(100, Math.round(humidity * mostWater(celsius) / mostWater(room))) }
}

export type Sniffer = ReturnType<typeof openSniffer>
/** The air around one screen, in memory. `first` is by how much its thermometer is too warm, null while nobody compared it. */
export const openSniffer = (first: number | null = null) => {
  const listeners = new Set<(air: Told) => void>()
  let tooWarm = first
  let measured: Air | null = null
  /** Null while nothing is known. */
  let air: Told | null = null
  const tell = () => {
    if (!measured) return
    const next = { ...roomOf(measured, tooWarm ?? 0), isRoom: tooWarm !== null }
    if (isSame(air, next)) return
    air = next
    for (const listener of listeners) listener(next)
  }
  return {
    state: () => air,
    hear: (next: Air) => { measured = next; tell() },
    correct: (next: number | null) => { tooWarm = next; tell() },
    /** Calls the listener now, once something is known, and at every change. Returns a function that ends it. */
    listen: (listener: (air: Told) => void) => {
      listeners.add(listener)
      if (air) listener(air)
      return () => { listeners.delete(listener) }
    },
  }
}
