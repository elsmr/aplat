/**
 * What the log said lately, for a report that someone sends. Not as it was, because it has names in it: only in words that stand in our
 * own source, with "…" for all that was filled in. So nothing of a home can pass, also not from a line that is written later.
 */
import { readFile, readdir } from 'node:fs/promises'
import { constants } from 'node:os'

export type Line = { at: number, who: string, text: string }
type Sentence = readonly string[]

const MOST_LINES = 200
/** What is longer has a lot in it that is not ours. */
const LONGEST = 1000
/** In letters. With less, like "…: …", a sentence says nothing and fits everything. */
const LEAST = 5
/** What fills a sentence can be a name, and "Kitchen screen" must not fit "… screen". So it has to begin with our words, and with more of them. */
const LEAST_IN_GAP = 8
const GAP = '…'
const CODES = new Set([...Object.keys(constants.errno), 'ENOTFOUND', 'EAI_AGAIN'])

let lines: readonly Line[] = []
/** Only in memory: after a start there is nothing. */
export const remember = (line: Line) => { lines = [...lines.slice(1 - MOST_LINES), line] }
export const lately = () => lines

const lettersIn = (parts: Sentence) => parts.join('').replace(/[^a-z]/gi, '').length
/** In front of a regular expression, and never of a division. A quote in one begins no text. */
const [BEFORE_RULE, RULE] = [/(?:^|[(=,:[!&|?{};\n]|=>|return)\s*$/, /^\/(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/]
const plain = (text: string) => text.replace(/\\(.)/g, (_, one) => (one === 'n' ? '\n' : one))
/** Each text of some code as what stands around its gaps. A template in a gap counts on its own. */
export const sentencesIn = (code: string): Sentence[] => {
  const found: string[][] = []
  /** From behind the start of a template or a gap to behind its end. */
  const inTemplate = (from: number): number => {
    const parts = ['']
    let at = from
    while (at < code.length && code[at] !== '`') {
      if (code.startsWith('${', at)) { at = inCode(at + 2, '}'); parts.push('') } else {
        const size = code[at] === '\\' ? 2 : 1
        parts[parts.length - 1] += plain(code.slice(at, at += size))
      }
    }
    found.push(parts)
    return at + 1
  }
  const inCode = (from: number, end?: string): number => {
    let [at, deep] = [from, 0]
    while (at < code.length) {
      const [skipped, text] = /^(?:\/\/.*|\/\*[^]*?\*\/|'((?:[^'\\\n]|\\.)*)'|"(?:[^"\\\n]|\\.)*")/.exec(code.slice(at, at + LONGEST)) ?? []
      if (text) found.push([plain(text)])
      const rule = skipped ?? (code[at] === '/' && BEFORE_RULE.test(code.slice(Math.max(0, at - 20), at)) ? RULE.exec(code.slice(at, at + LONGEST))?.[0] : undefined)
      if (rule) { at += rule.length; continue }
      if (code[at] === '`') { at = inTemplate(at + 1); continue }
      if (end && code[at] === end && deep === 0) return at + 1
      deep += code[at] === '{' ? 1 : code[at] === '}' ? -1 : 0
      at++
    }
    return at
  }
  inCode(0)
  return found.filter((parts) => lettersIn(parts) >= LEAST && /\S\s|\s\S/.test(parts.join(' ')))
}
/** Those of the server, read when someone asks. */
export const ownSentences = async (folder = new URL('.', import.meta.url)): Promise<Sentence[]> => {
  const files = (await readdir(folder, { recursive: true })).filter((name) => name.endsWith('.ts'))
  return (await Promise.all(files.map((name) => readFile(new URL(name, folder), 'utf8')))).flatMap(sentencesIn)
}

/** A text in our own words. What fills a sentence is looked at in the same way, and of those that fit the one that says most counts. */
export const inOwnWords = (sentences: readonly Sentence[]) => {
  const known = sentences.map((parts) => ({ parts, fitsGap: parts[0].trim() !== '' && lettersIn(parts) >= LEAST_IN_GAP, fits: new RegExp(`^${parts.map(RegExp.escape).join('([^]*?)')}$`) }))
  const say = (text: string, isGap = false): string => {
    if (CODES.has(text) || /^[45]\d\d$/.test(text) || text === '') return text
    const fitting = text.length > LONGEST ? [] : known.filter(({ parts, fits, fitsGap }) => (fitsGap || !isGap) && parts.every((part) => text.includes(part)) && fits.test(text))
    const said = fitting.map(({ parts, fits }) => parts.map((part, i) => (i ? say(fits.exec(text)![i], true) : '') + part).join(''))
    if (said.length) return said.reduce((best, one) => (lettersIn([one]) > lettersIn([best]) ? one : best))
    const code = text.match(/\bE[A-Z_]{3,}\b/g)?.find((word) => CODES.has(word))
    return code ? `${GAP} ${code}` : GAP
  }
  return (text: string) => say(text)
}
