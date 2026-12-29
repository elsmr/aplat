/**
 * node release/numbers.ts <image> <image of the release before, or none> <file>
 *
 * Measures both here, one after the other, with 1 and 5 screens, and writes the numbers side by side in a file. It fails when the new one takes much more,
 * unless ACCEPT is the name of that image.
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type Measured = Readonly<Record<'size' | 'rest' | 'touched' | 'processor' | 'tap', number>>
/** By how many screens there were. */
type All = Readonly<Record<string, Measured>>

/** `most` is how much worse it may become. A tap and the processor are never twice the same. */
const ROWS: readonly { name: string, of: keyof Measured, unit: string, most: number }[] = [
  { name: 'Size', of: 'size', unit: 'MB', most: 1.1 }, { name: 'Memory at rest', of: 'rest', unit: 'MB', most: 1.1 }, { name: 'Memory after touches', of: 'touched', unit: 'MB', most: 1.1 },
  { name: 'Processor at rest', of: 'processor', unit: '% of a core', most: 2 }, { name: 'From a tap to the first change', of: 'tap', unit: 'ms', most: 1.5 },
]
/** What `docker/measure` says. */
export const readMeasured = (said: string): Measured => {
  const find = (what: RegExp) => { const found = said.match(what)?.[1]; if (found === undefined) throw new Error(`docker/measure did not say ${what}:\n${said}`); return Number(found) }
  return { size: find(/: (\d+) MB to download/), rest: find(/^after \d+ s +(\d+) MB/m), touched: find(/^after touches +(\d+) MB/m), processor: find(/^at rest +([\d.]+) %/m), tap: find(/middle ([\d.]+) ms/) }
}
export const worse = (now: All, before: All | null) => Object.entries(now).flatMap(([screens, one]) => ROWS.flatMap(({ name, of, unit, most }) => {
  const was = before?.[screens]?.[of]
  return was && one[of] > was * most ? [`${name} with ${screens} ${screens === '1' ? 'screen' : 'screens'}: ${one[of]} ${unit}, and it was ${was}.`] : []
}))
export const tableOf = (now: All, before: { version: string, numbers: All } | null) => {
  const counts = Object.keys(now)
  const cell = (screens: string, { of, unit }: typeof ROWS[number]) => { const was = before?.numbers[screens]?.[of]; return `${now[screens][of]} ${unit}${was === undefined ? '' : ` (${was})`}` }
  return [`| | ${counts.map((one) => (one === '1' ? '1 screen' : `${one} screens`)).join(' | ')} |`, `|---|${counts.map(() => '---|').join('')}`, ...ROWS.map((row) => `| ${row.name} | ${counts.map((one) => cell(one, row)).join(' | ')} |`), ...(before ? ['', `In brackets: ${before.version}.`] : [])].join('\n')
}

if (import.meta.main) {
  const [image, before, file] = process.argv.slice(2)
  const measure = (one: string): All => Object.fromEntries(['1', '5'].map((screens) => {
    const said = execFileSync(join(import.meta.dirname, '../docker/measure'), [one, screens], { encoding: 'utf8' })
    console.log(said)
    return [screens, readMeasured(said)]
  }))
  const [old, now] = [before === 'none' ? null : { version: before, numbers: measure(before) }, measure(image)]
  writeFileSync(file, `${tableOf(now, old)}\n`)
  const problems = worse(now, old?.numbers ?? null)
  if (problems.length && process.env.ACCEPT !== image) throw new Error(`This takes much more than ${before}. Look why.\n${problems.join('\n')}`)
}
