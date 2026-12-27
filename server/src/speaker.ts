import { clickMessage, soundMessage } from './protocol.ts'
import type { Sound } from './things/kinds.ts'

/** From this hour to the other one there is no click, and only what is urgent makes a sound. */
const NIGHT = { from: 22, to: 7 }
const BETWEEN_SOUNDS = 10_000

export const isNight = (at: Date) => at.getHours() >= NIGHT.from || at.getHours() < NIGHT.to

/** The buzzer of one screen. The screen itself clicks at once, and only while it has a cable. `first` is the number of its click, 0 for none. */
export const openSpeaker = (first: number) => {
  let click = first
  let told = 0
  let send: ((message: Buffer) => void) | null = null
  let rang = -Infinity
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
    stop: () => { send = null },
    become: (next: number, now?: Date) => { click = next; tell(now) },
    ring: (sound: Sound, isUrgent: boolean, now = new Date()) => {
      if (!send || (isNight(now) && !isUrgent) || +now - rang < BETWEEN_SOUNDS) return
      rang = +now
      send(soundMessage(sound))
    },
  }
}
