export const RATE = 16_000
/** Between two looks at what is said now, in seconds. */
const EVERY = 1
/** Someone is done when there was no word for so long, however loud the room is. Before the first word there is more time. */
const DONE = 2
const NOBODY = 6
/** A pause between two words. The end of a word is heard up to 0.3 s too late, so this is about half a second. */
const PAUSE = 0.24
/** A word is only sure of its place when so much sound comes after it. */
const AFTER = 0.5
/** Pieces are as long as this, because words are understood by those around them. */
const PIECE = 3
/** Longer than this it does not wait for a pause: each look would take longer than the one before. */
const LONG = 8
/** Without a word only the last part is kept, because a word may have begun in it. */
const KEPT = 1
/** So little sound more has no word in it. */
const SAME = 0.2
/** To know how loud it is when nobody speaks, there was no word for so long, not counting the end of the last one. */
const KNOWN = 0.8
const FADES = 0.3
/** In energy: 3 decibels, and how much louder a voice is than a quiet room, 13. */
const LOUDER = 2
const VOICE = 20
/** Of so much sound one loudness is taken, to cut where it is quiet. */
const FRAME = RATE / 50

/** What was said, and when, in seconds from the start of the sound. The first word has what all of it may be `instead`. */
export type Word = { text: string, from: number, to: number, instead?: readonly string[] }
/** What is new: a piece that stays as it is, and what comes after it, which may still change. */
export type News = { sure: string, maybe: string, instead?: readonly string[] }
type Hear = (sound: Int16Array, words: readonly string[]) => Promise<readonly Word[]>

const textOf = (words: readonly Word[]) => words.map(({ text }) => text).join(' ')
const isSmall = (text: string) => /^\p{Ll}/u.test(text)
/** A piece begins like a sentence for one who did not hear what was before it. */
const inMiddle = (text: string, isMiddle: boolean) => (isMiddle ? text.replace(/^\p{Lu}(?=\p{Ll})/u, (one) => one.toLowerCase()) : text)

/** Something short is no sentence, so it has no full stop. */
const withoutStop = (text: string, isAlone: boolean) => (isAlone ? text.replace(/^([^.!?]*)\.$/, '$1') : text)

/** After how many of these words the text is sure, 0 for none yet. `end` is how long the sound is. */
export const sureUntil = (words: readonly Word[], end: number) => {
  const gaps = words.slice(1).map(({ from, to }, i) => ({ after: i + 1, gap: from - words[i].to, from, to })).filter(({ from, to }) => from >= PIECE && end - to >= AFTER)
  const best = gaps.length ? gaps.reduce((best, one) => (one.gap >= best.gap ? one : best)) : null
  return best && (best.gap >= PAUSE || end >= LONG) ? best.after : 0
}

/** How loud it is between two moments, for each `FRAME`. */
const loudness = (sound: Int16Array, from: number, to: number) => Array.from({ length: Math.max(1, Math.floor((to - from) * RATE / FRAME)) }, (_, i) => {
  const start = Math.max(0, Math.round(from * RATE)) + i * FRAME
  return { start, loud: sound.subarray(start, start + FRAME).reduce((sum, one) => sum + one * one, 0) }
})
/** The quietest place between two moments, in samples. */
const quietest = (sound: Int16Array, from: number, to: number) => loudness(sound, from, to).reduce((best, one) => (one.loud < best.loud ? one : best)).start + FRAME / 2
/** Whether it is as quiet after a moment as between the end of the last word and that moment. In a loud room nobody can say, and a word may just begin. */
const isStill = (sound: Int16Array, word: number, moment: number) => {
  if (moment - word < KNOWN) return false
  const loudest = (from: number, to: number) => Math.max(...loudness(sound, from, to).map(({ loud }) => loud))
  const room = loudest(word + FADES, moment)
  return room * VOICE <= loudest(word - 1, word) && loudest(moment, sound.length / RATE) <= room * LOUDER
}

/** Follows one who speaks, for as long as they do. Each look hears only what came after the last pause, so a long text costs no more than a short one. */
export const openStream = (hear: Hear, words: readonly string[], tell: (news: News) => void, end: (why: 'done' | 'broken') => void) => {
  let sound: Int16Array = new Int16Array()
  /** Seconds that were cut off, up to where the last word came, and how long the sound was at the last look. */
  let cut = 0
  let lastWord: number | null = null
  let looked = 0
  let isMiddle = false
  /** Nothing is sure yet. */
  let isAlone = true
  /** No look begins any more, and nobody wants to hear of one. */
  let isOver = false
  let isUnwanted = false
  /** What was not sure at the last look. */
  let open = ''
  let instead: readonly string[] = []
  let looking: Promise<void> | null = null

  const length = () => sound.length / RATE
  const quietFrom = () => (lastWord === null ? NOBODY : lastWord + DONE)
  const drop = (samples: number) => {
    sound = sound.slice(samples)
    cut += samples / RATE
  }
  const next = async () => {
    const seconds = length()
    looked = cut + seconds
    const heard = await hear(sound, words)
    if (isUnwanted) return
    const last = heard.at(-1)
    if (last) lastWord = cut + last.to
    const count = sureUntil(heard, seconds)
    const [sure, maybe] = [heard.slice(0, count), heard.slice(count)]
    const wasMiddle = isMiddle
    if (count) {
      isMiddle = isSmall(maybe[0].text)
      drop(quietest(sound, sure.at(-1)!.to, maybe[0].from))
    } else if (!last && seconds > 2 * KEPT) drop(Math.round((seconds - KEPT) * RATE))
    if (count) isAlone = false
    instead = isAlone ? heard[0]?.instead ?? [] : []
    open = withoutStop(inMiddle(textOf(maybe), count ? isMiddle : wasMiddle), isAlone)
    tell({ sure: inMiddle(textOf(sure), wasMiddle), maybe: open })
    if (looked >= quietFrom()) end('done')
  }
  const lookWhenDue = () => {
    const now = cut + length()
    if (looking || isOver) return
    if (lastWord !== null && isStill(sound, lastWord - cut, looked - cut)) {
      if (now < quietFrom()) return
      looked = now
      return end('done')
    }
    if (now < Math.min(looked + EVERY, Math.max(looked + 0.1, quietFrom()))) return
    looking = next().catch(() => end('broken')).finally(() => {
      looking = null
      lookWhenDue()
    })
  }
  return {
    add: (samples: Int16Array) => {
      const longer = new Int16Array(sound.length + samples.length)
      longer.set(sound)
      longer.set(samples, sound.length)
      sound = longer
      lookWhenDue()
    },
    /** Hears the last piece once more, unless nothing came after the last look. */
    end: async () => {
      isOver = true
      await looking
      if (cut + length() - looked >= SAME) {
        const heard = await hear(sound, words)
        open = withoutStop(inMiddle(textOf(heard), isMiddle), isAlone)
        instead = isAlone ? heard[0]?.instead ?? [] : []
      }
      tell({ sure: open, maybe: '', ...(instead.length && { instead }) })
    },
    stop: () => { isOver = isUnwanted = true },
  }
}
