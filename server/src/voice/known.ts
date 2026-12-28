/** How much a letter of a known word is worth, as the logarithm of a chance. With 1, "room" became a known "rum". */
const WORTH = 0.6

/** Shorter words are too often a part of something else: "me twee" would become "met twee". */
const LEAST_LETTERS = 5

const bare = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const isLetter = (sign: string | undefined) => sign !== undefined && /[\p{L}\p{N}]/u.test(sign)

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
