import { keepMessage, pagePartMessage, showsMessage, timeMessage } from '../protocol.ts'
import type { FromScreen } from '../protocol.ts'
import { zoneAt } from './pack.ts'
import type { Packed } from './pack.ts'

/** The time goes to the screen again, also because the clocks may change. */
const TIME_EVERY = 3_600_000
const TRY_AGAIN = 200
/** What the screen asks for when it could not store a page. */
const FAILED = 0xffffffff
/** Place 0 is for the parts of what is on the glass, the others are pages to turn to. */
export const PAGES = 3
const NOTHING: Packed = { name: Buffer.alloc(8), bytes: Buffer.alloc(0), picture: null }

/**
 * Gives a screen what it needs to go on alone. The screen asks for one piece after the other and stores nothing twice. A piece only
 * goes out while the screen `isCalm`.
 */
export const openKeeper = (say: (text: string) => void, isCalm: () => boolean) => {
  let send: ((message: Buffer) => void) | null = null
  /** A place that is missing was never drawn, so the screen keeps what it has. */
  const wanted = new Map<number, Packed>()
  let waiting: readonly number[] = []
  let underWay: { place: number, page: Packed } | null = null
  let stored: Packed = NOTHING
  let onGlass: Packed = NOTHING
  let told: Packed = NOTHING
  let clock: NodeJS.Timeout | undefined
  let later: NodeJS.Timeout | undefined

  const tell = (parts: Packed) => {
    if (told.name.equals(parts.name)) return
    told = parts
    send?.(showsMessage(parts.name))
  }
  const next = () => {
    const [place, ...rest] = waiting
    if (!send || underWay || place === undefined) return
    waiting = rest
    underWay = { place, page: wanted.get(place)! }
    send(keepMessage(place, underWay.page.name, underWay.page.bytes.length))
  }
  const keep = (place: number, page: Packed | null) => {
    wanted.set(place, page ?? NOTHING)
    waiting = [...waiting.filter((other) => other !== place), place]
    next()
  }
  const tellTime = () => send?.(timeMessage(new Date(), zoneAt(new Date())))
  const stop = () => {
    send = null
    underWay = null
    clearInterval(clock)
    clearTimeout(later)
  }

  return {
    /** The screen may be another one, or have lost all, so everything is offered again. */
    start: (sender: (message: Buffer) => void) => {
      stop()
      send = sender
      stored = told = NOTHING
      tellTime()
      clock = setInterval(tellTime, TIME_EVERY)
      waiting = [...wanted.keys()]
      next()
    },
    stop,
    isOn: () => send !== null,
    keep,
    /** What goes on of the page that is on the glass now. */
    shows: (parts: Packed | null) => {
      if (onGlass.name.equals((parts ?? NOTHING).name)) return
      onGlass = parts ?? NOTHING
      if (stored.name.equals(onGlass.name)) return tell(onGlass)
      tell(NOTHING)
      if (parts) keep(0, parts)
    },
    find: (name: Buffer) => [...wanted.values()].find((page) => page.name.equals(name))?.picture ?? null,
    hear: (said: FromScreen) => {
      if (said.kind !== 'wantsPage' || !underWay) return
      const { place, page } = underWay
      const answer = () => {
        if (isCalm()) send?.(pagePartMessage(said.at, page.bytes.subarray(said.at, said.at + said.count)))
        else later = setTimeout(answer, TRY_AGAIN)
      }
      if (said.at < page.bytes.length) return answer()
      if (said.at === FAILED) say(`Page ${place} could not be stored on the screen`)
      else if (place === 0) {
        stored = page
        if (onGlass.name.equals(page.name)) tell(page)
      }
      underWay = null
      next()
    },
  }
}
