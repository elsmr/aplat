/** How much a letter of a known word is worth, as the logarithm of a chance. With 1, "room" became a known "rum". */
const WORTH = 0.6

/** Shorter words are too often a part of something else: "me twee" would become "met twee". */
const LEAST_LETTERS = 5

const bare = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const isLetter = (sign: string | undefined) => sign !== undefined && /[\p{L}\p{N}]/u.test(sign)

/** Shorter words out of a name are mostly like "met" and "de". */
const LEAST_IN_NAME = 4
/** Of a name, so many words one after the other are something that one can say. */
const MOST_OF_NAME = 3
/** How much less likely a known word may be than what was heard, as the logarithm of a chance: one for each letter, and never more than `MOST_DOUBT`. In a trial most right words were 4 to 10 less likely, right names of some words up to 15, and what nobody said 12 to 60. */
const MOST_DOUBT = 15
/** With so much more it may still be the one, so it is offered. */
const OFFERED = 4
const MOST_OFFERED = 3
/** One that is so many times longer than what was heard is only offered: "spijt" is no "spaghetti". */
const MOST_LONGER = 1.6

/** Only letters and digits, with one space between words. */
const spelled = (text: string) => bare(text).replace(/[^\p{L}\p{N}]+/gu, ' ')
const capital = (text: string) => text[0].toUpperCase() + text.slice(1)

/** What someone may say who means one of these names: all of it, or some words out of it. Gives how each is written, by its letters. */
export const sayable = (names: readonly string[]): ReadonlyMap<string, string> => {
  const parts = names.flatMap((name) => {
    const words = name.split(/[^\p{L}\p{M}\p{N}'’-]+/u).filter(Boolean)
    const isMeant = (word: string) => spelled(word).trim().length >= LEAST_IN_NAME
    return words.flatMap((_, i) => Array.from({ length: MOST_OF_NAME }, (_, more) => words.slice(i, i + more + 1))).filter((some) => isMeant(some[0]) && isMeant(some.at(-1)!)).map((some) => capital(some.join(' ')))
  })
  return new Map([...parts, ...names].map((text) => [spelled(text).trim(), text]))
}

/** For a search that hears nothing but these: which pieces of words can come after a text, and whether it is one of them. */
export const openOnly = (texts: ReadonlyMap<string, string>, pieces: readonly string[]) => {
  const beginnings = new Set([...texts.keys()].flatMap((text) => Array.from({ length: text.length + 1 }, (_, i) => text.slice(0, i))))
  const letters = pieces.map(spelled)
  return {
    mayFollow: (text: string, piece: number) => letters[piece].trim() !== '' && beginnings.has(`${spelled(text)}${letters[piece]}`.trimStart().replaceAll('  ', ' ')),
    find: (text: string) => texts.get(spelled(text).trim()) ?? null,
  }
}

type Likely = { text: string, likely: number }
/** Out of what was heard and the known texts that are nearest to it, the best first: what to write, and what else it may have been. */
export const chosen = (heard: Likely, known: readonly Likely[]) => {
  const beyond = ({ text, likely }: Likely) => heard.likely - likely - Math.min(MOST_DOUBT, text.length)
  const near = known.filter((one) => beyond(one) <= OFFERED)
  const [first] = near
  const lettersIn = (text: string) => spelled(text).replaceAll(' ', '').length
  const isTaken = first !== undefined && beyond(first) <= 0 && lettersIn(first.text) <= MOST_LONGER * lettersIn(heard.text)
  const isSame = isTaken && spelled(first.text).trim() === spelled(heard.text).trim()
  const others = isTaken ? [...(isSame ? [] : [heard]), ...near.slice(1)] : near
  return { text: isTaken ? first.text : null, instead: others.map(({ text }) => text.replace(/[.,!?]+$/, '')).slice(0, MOST_OFFERED) }
}

/** How much of `word` is in `text` from `at` on: all of it, or as far as a text goes that is not over. */
const covered = (text: string, at: number, word: string, isOver: boolean) => {
  const rest = text.slice(at, at + word.length)
  if (rest === word) return isLetter(text[at + word.length]) ? 0 : word.length
  return !isOver && at + rest.length === text.length && word.startsWith(rest) ? rest.length : 0
}

/** Gives back the last letter of known words that nobody can hear, because the next word begins with it: "gehak toe" is "gehakt toe". Only t and d: with an s it could be one or more. */
export const withLostLetters = <W extends { text: string }>(heard: readonly W[], words: readonly string[]): W[] => {
  const known = new Set(words.flatMap((word) => bare(word).split(/[^\p{L}]+/u)).filter((word) => word.length >= LEAST_LETTERS))
  return heard.map((one, i) => {
    const letter = bare(heard[i + 1]?.text ?? '')[0]
    return (letter === 't' || letter === 'd') && known.has(bare(one.text) + letter) ? { ...one, text: one.text + letter } : one
  })
}

/** Gives what a text gets extra for the known words in it. The last one may be half there, until the text `isOver`. Accents and capitals do not matter. */
export const openKnown = (words: readonly string[]) => {
  const known = [...new Set(words.map((word) => bare(word).trim()))].filter(Boolean)
  return (text: string, isOver = false) => {
    const said = bare(text)
    const from = (at: number): number => {
      const start = [...said.slice(at)].findIndex(isLetter)
      if (start < 0) return 0
      const most = known.reduce((most, word) => Math.max(most, covered(said, at + start, word, isOver)), 0)
      const end = at + start + most
      const next = said.indexOf(' ', end)
      return most + (next < 0 ? 0 : from(next))
    }
    return known.length ? from(0) * WORTH : 0
  }
}
