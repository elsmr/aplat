import { DRAWS_DIGITS, keepMessage, oldTimeMessage, pagePartMessage, runsMessage, showsMessage, timeMessage } from '../protocol.ts'
import type { FromScreen } from '../protocol.ts'
import { zoneAt } from './pack.ts'
import type { Own, Packed } from './pack.ts'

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
 *
 * It also says who draws the digits. `mayRun` is asked before the screen does, and `ended` hears when it no longer does.
 */
export const openKeeper = (say: (text: string) => void, isCalm: () => boolean, mayRun: (own: Own) => boolean, ended: (own: Own) => void) => {
  let send: ((message: Buffer) => void) | null = null
  /** A place that is missing was never drawn, so the screen keeps what it has. */
  const wanted = new Map<number, Packed>()
  let waiting: readonly number[] = []
  let underWay: { place: number, page: Packed } | null = null
  let stored: Packed = NOTHING
  let onGlass: Packed = NOTHING
  let isOld = false
  /** The parts that the screen goes on with, and what it draws of them now. */
  let told: Packed = NOTHING
  let running: Own | null = null
  let clock: NodeJS.Timeout | undefined
  let later: NodeJS.Timeout | undefined

  const release = () => {
    if (told === NOTHING) return
    const own = running
    told = NOTHING
    running = null
    send?.((isOld ? showsMessage : runsMessage)(NOTHING.name))
    if (own) ended(own)
  }
  const run = () => {
    if (!send || told !== NOTHING || onGlass === NOTHING || !stored.name.equals(onGlass.name)) return
    if (!isOld && !(onGlass.own && mayRun(onGlass.own))) return
    told = onGlass
    running = isOld ? null : onGlass.own!
    send((isOld ? showsMessage : runsMessage)(onGlass.name))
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
  const tellTime = () => send?.((isOld ? oldTimeMessage : timeMessage)(new Date(), zoneAt(new Date())))
  const stop = () => {
    release()
    onGlass = NOTHING
    send = null
    underWay = null
    clearInterval(clock)
    clearTimeout(later)
  }

  return {
    /** The screen may be another one, or have lost all, so everything is offered again. */
    start: (sender: (message: Buffer) => void, speaks: number) => {
      stop()
      isOld = speaks < DRAWS_DIGITS
      send = sender
      stored = NOTHING
      tellTime()
      clock = setInterval(tellTime, TIME_EVERY)
      waiting = [...wanted.keys()]
      next()
    },
    stop,
    isOn: () => send !== null,
    keep,
    /** What goes on of the page that is on the glass now. Said again after every change of the page, also when it is the same. */
    shows: (parts: Packed | null) => {
      const next = parts ?? NOTHING
      if ((!isOld && !next.own) || !onGlass.name.equals(next.name)) release()
      onGlass = next
      if (parts && !stored.name.equals(next.name) && !wanted.get(0)?.name.equals(next.name)) keep(0, parts)
      run()
    },
    running: () => running,
    release,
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
        run()
      }
      underWay = null
      next()
    },
  }
}
