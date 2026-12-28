import { deafMessage, listenMessage, unsealed } from '../protocol.ts'
import type { Sealed } from '../protocol.ts'
import { inWords, loudness, openLevelling, voiceAndRoom } from './level.ts'
import type { Speech } from './speech.ts'
import { openStream } from './stream.ts'
import type { News } from './stream.ts'

/** The tap that asks for it is at most so long ago, so that no page can listen by itself. */
const JUST_NOW = 1000
/** A screen that sends nothing for so long will not. In a browser somebody may have to allow it first. */
const MOST_FOR_SOUND = 8000
/** The screen turns its microphone off by itself 2 seconds after the last time that we say to go on. */
const GO_ON_EVERY = 700

/** The last minute says how well the microphone hears. */
const MOST_LEVELS = 600

export type { News }
type Listening = { number: number, add: (samples: Int16Array) => void, end: (why: 'done' | 'left' | 'silent' | 'broken') => void }

/** The microphone of one screen. What it hears is only in memory, and gone when it is text. */
export const openEar = (speech: Speech, say: (text: string) => void) => {
  let link: { send: (message: Buffer) => void, key: Buffer } | null = null
  let hasMicrophone = false
  let touchedAt = -Infinity
  let number = 0
  let turn = 0
  let count = -1
  let now: Listening | null = null

  const isReady = () => link !== null && hasMicrophone && speech.isThere()
  /** Sound until the one who speaks is done. */
  const record = (words: readonly string[], tell: (news: News) => void) => new Promise<{ why: Parameters<Listening['end']>[0], finish: () => Promise<void> }>((resolve) => {
    const { send, key } = link!
    const mine = ++number
    const levelled = openLevelling()
    let loud: readonly number[] = []
    const goOn = () => send(listenMessage(key, mine, turn++))
    const end: Listening['end'] = (why) => {
      if (now?.number !== mine) return
      now = null
      clearInterval(goingOn)
      clearTimeout(quiet)
      send(deafMessage(mine))
      if (loud.length) say(`Listened, ${inWords(voiceAndRoom(loud))}`)
      if (why !== 'done') stream.stop()
      resolve({ why, finish: stream.end })
    }
    const stream = openStream(speech.hear, words, tell, end)
    let quiet = setTimeout(end, MOST_FOR_SOUND, 'silent')
    const goingOn = setInterval(goOn, GO_ON_EVERY)
    const add = (samples: Int16Array) => {
      clearTimeout(quiet)
      quiet = setTimeout(end, MOST_FOR_SOUND, 'silent')
      const sound = levelled(samples)
      loud = [...loud.slice(-MOST_LEVELS), loudness(sound)]
      stream.add(sound)
    }
    now = { number: mine, add, end }
    goOn()
  })

  return {
    isReady,
    start: (send: (message: Buffer) => void, key: Buffer) => {
      now?.end('left')
      link = { send, key }
      hasMicrophone = false
      number = turn = 0
      count = -1
    },
    stop: () => {
      now?.end('left')
      link = null
    },
    hasMicrophone: () => { hasMicrophone = true },
    /** A finger is on the keyboard, or just left it. */
    touched: () => { touchedAt = performance.now() },
    /** Tells what is said while it is said. `isOver` is called when the microphone is off and the last words are still to come. Gives what went wrong. */
    listen: async (words: readonly string[], tell: (news: News) => void, isOver: () => void): Promise<string | null> => {
      if (!link || !isReady() || now) return 'No microphone'
      if (performance.now() - touchedAt > JUST_NOW) return 'Only after a tap'
      speech.warm()
      const { why, finish } = await record(words, tell)
      isOver()
      if (why === 'silent') return 'No sound from the microphone'
      if (why === 'broken') return 'Try again'
      return why === 'left' ? null : finish().then(() => null, () => 'Try again')
    },
    /** `isWanted` when what was said until now counts. */
    enough: (isWanted: boolean) => now?.end(isWanted ? 'done' : 'left'),
    hear: (piece: Sealed) => {
      if (!link || piece.count <= count) return
      const samples = unsealed(link.key, piece)
      if (!samples) return say('Sound that is not from this screen')
      count = piece.count
      if (piece.listening !== now?.number) return
      if (samples.length) now.add(samples)
      else now.end('done')
    },
  }
}
export type Ear = ReturnType<typeof openEar>
