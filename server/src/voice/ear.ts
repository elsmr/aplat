import { deafMessage, listenMessage, unsealed } from '../protocol.ts'
import type { Sealed } from '../protocol.ts'
import { judge } from './pause.ts'
import type { Speech } from './speech.ts'

/** The tap that asks for it is at most so long ago, so that no page can listen by itself. */
const JUST_NOW = 1000
/** A screen that sends nothing for so long will not. In a browser somebody may have to allow it first. */
const MOST_FOR_SOUND = 8000

/** `text` is empty when there was nothing to hear. */
export type Heard = { text: string } | { problem: string }
type Ending = Int16Array | { problem: string } | null
type Listening = { number: number, sound: Int16Array, end: (ending: Ending) => void }

/** The microphone of one screen. What it hears is only in memory, and gone when it is text. */
export const openEar = (speech: Speech, say: (text: string) => void) => {
  let link: { send: (message: Buffer) => void, key: Buffer } | null = null
  let hasMicrophone = false
  let touchedAt = -Infinity
  let number = 0
  let count = -1
  let now: Listening | null = null
  let quiet: NodeJS.Timeout | undefined

  /** `null` when there is nothing in it, or nobody wants it any more. */
  const end = (ending: Ending) => {
    if (!now) return
    const { end, number } = now
    now = null
    clearTimeout(quiet)
    link?.send(deafMessage(number))
    end(ending)
  }
  const waitForSound = () => {
    clearTimeout(quiet)
    quiet = setTimeout(end, MOST_FOR_SOUND, { problem: 'No sound from the microphone' })
  }
  const isReady = () => link !== null && hasMicrophone && speech.isThere()

  return {
    isReady,
    start: (send: (message: Buffer) => void, key: Buffer) => {
      end(null)
      link = { send, key }
      hasMicrophone = false
      number = 0
      count = -1
    },
    stop: () => {
      end(null)
      link = null
    },
    hasMicrophone: () => { hasMicrophone = true },
    /** A finger is on the keyboard, or just left it. */
    touched: () => { touchedAt = performance.now() },
    /** Until the one who speaks is done. `isOver` is called when the microphone is off again and the text is still to come. */
    listen: async (words: readonly string[], isOver: () => void): Promise<Heard> => {
      if (!link || !isReady() || now) return { problem: 'No microphone' }
      if (performance.now() - touchedAt > JUST_NOW) return { problem: 'Only after a tap' }
      speech.warm()
      const sound = await new Promise<Ending>((resolve) => {
        now = { number: ++number, sound: new Int16Array(), end: resolve }
        link!.send(listenMessage(number))
        waitForSound()
      })
      isOver()
      if (sound && 'problem' in sound) return sound
      if (!sound?.length) return { text: '' }
      const began = performance.now()
      const answer = await speech.hear(sound, words).then((text) => ({ text }), ({ message }) => {
        say(`Speech was not understood: ${message}`)
        return { problem: 'Try again' }
      })
      say(`Listened, and had the text after ${Math.round(performance.now() - began)} ms`)
      return answer
    },
    /** `isWanted` when what was said until now counts. */
    enough: (isWanted: boolean) => end(isWanted ? now?.sound ?? null : null),
    hear: (piece: Sealed) => {
      if (!link || piece.count <= count) return
      const samples = unsealed(link.key, piece)
      if (!samples) return say('Sound that is not from this screen')
      count = piece.count
      if (piece.listening !== now?.number) return
      const sound = new Int16Array(now.sound.length + samples.length)
      sound.set(now.sound)
      sound.set(samples, now.sound.length)
      now = { ...now, sound }
      waitForSound()
      const is = samples.length ? judge(sound) : 'done'
      if (is !== 'speaks') end(is === 'done' ? sound : null)
    },
  }
}
export type Ear = ReturnType<typeof openEar>
