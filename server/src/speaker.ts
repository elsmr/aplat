import { ANSWERS, SETS, USUAL } from './gestures.ts'
import type { Answer } from './gestures.ts'
import { clickMessage, ticksMessage, soundMessage } from './protocol.ts'
import type { Ticks } from './protocol.ts'
import type { Sound } from './things/connection.ts'

/** From this hour to the other one there is no click, and only what is urgent makes a sound. */
const NIGHT = { from: 22, to: 7 }
const BETWEEN_SOUNDS = 10_000
/** Between two sounds that somebody wants to compare. */
const BETWEEN_ANSWERS = 1200
const TIMER_EVERY = 20_000
/** When nobody is there to stop it. */
const TIMER_FOR = 180_000
/** Longer than 24 days would be no wait at all. */
const LONGEST_WAIT = 3_600_000

export const isNight = (at: Date) => at.getHours() >= NIGHT.from || at.getHours() < NIGHT.to

/** The buzzer of one screen. The screen itself clicks at once, and only while it has a cable. `first` is the number of its click, 0 for none. */
export const openSpeaker = (first: number) => {
  let click = first
  let told = 0
  let send: ((message: Buffer) => void) | null = null
  let rang = -Infinity
  let sounds = USUAL
  let playing: NodeJS.Timeout | undefined
  /** To be called now and then, because the night begins and ends by itself. */
  const tell = (now = new Date()) => {
    const next = isNight(now) ? 0 : click
    if (!send || next === told) return
    told = next
    send(clickMessage(next))
  }
  return {
    tell,
    /** A screen that just connected does not click until it hears that it may. */
    start: (to: (message: Buffer) => void, now?: Date) => {
      send = to
      told = 0
      tell(now)
    },
    stop: () => { send = null; clearTimeout(playing) },
    /** What a gesture did, by the same rules as the click. The screen adds its own: only with a cable, and one sound for a hand. */
    answer: (what: Answer, now = new Date()) => { if (click && !isNight(now)) send?.(ticksMessage(sounds[what])) },
    /** From now on until a restart, gestures sound like this set, counted from 1. */
    choose: (set: number) => { sounds = SETS[set - 1] },
    /** For somebody who listens, so at any time. One after the other, all of the set that is chosen when nothing else is given. */
    play: (names: readonly Answer[] = ANSWERS, all: readonly Ticks[] = names.map((what) => sounds[what])) => {
      clearTimeout(playing)
      const next = ([first, ...rest]: readonly Ticks[]) => {
        if (first) send?.(ticksMessage(first))
        if (rest.length) playing = setTimeout(next, BETWEEN_ANSWERS, rest)
      }
      next(all)
    },
    become: (next: number, now?: Date) => { click = next; tell(now) },
    ring: (sound: Sound, isUrgent: boolean, now = new Date()) => {
      if (!send || (isNight(now) && !isUrgent) || +now - rang < BETWEEN_SOUNDS) return
      rang = +now
      send(soundMessage(sound))
    },
    /** Someone set it for this moment, so nothing holds it back, and it does not hold back a doorbell. */
    ringTimer: () => send?.(soundMessage('timer')),
  }
}

/** The first moment after `now` at which timers with these ends ring, or null. Of those that are over only the last counts, else they would ring in turns. */
export const nextRing = (ends: readonly number[], now: number) => {
  const over = ends.filter((end) => end <= now)
  const last = Math.max(...over)
  const again = last + (Math.floor((now - last) / TIMER_EVERY) + 1) * TIMER_EVERY
  const next = [...ends.filter((end) => end > now), ...(over.length && again - last < TIMER_FOR ? [again] : [])]
  return next.length ? Math.min(...next) : null
}

/** Rings for timers whether or not a page shows them. Call `look` when `endsOf` gives others. */
export const openAlarm = (endsOf: () => readonly number[], ring: () => void) => {
  let timer: NodeJS.Timeout | undefined
  const look = () => {
    clearTimeout(timer)
    const now = Date.now()
    const next = nextRing(endsOf(), now)
    if (next === null) return
    timer = setTimeout(() => {
      const late = Date.now() - next
      if (late >= 0 && late < TIMER_EVERY) ring()
      look()
    }, Math.min(next - now, LONGEST_WAIT))
  }
  return { look, stop: () => clearTimeout(timer) }
}
