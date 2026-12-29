/**
 * node release/numbers.ts <image> <version> [--accept]
 *
 * Measures an image with 1 and 5 screens, and writes the text of the release: what changed, and the numbers next to those of the release before, which are in
 * numbers.json. It fails when something became much worse, unless somebody accepts that.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, v } from '../server/src/contract.ts'

const HERE = import.meta.dirname
const FILE = join(HERE, 'numbers.json')
const MEASURED = v.object({ size: v.number(), rest: v.number(), touched: v.number(), processor: v.number(), tap: v.number() })
/** By how many screens there were. */
const KEPT = v.object({ version: v.string(), numbers: v.record(v.string(), MEASURED) })
export type Measured = v.InferOutput<typeof MEASURED>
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
  const [image, version, accept] = process.argv.slice(2)
  const before = existsSync(FILE) ? readJson(KEPT, readFileSync(FILE, 'utf8')) : null
  const measure = (screens: string) => { const said = execFileSync(join(HERE, '../docker/measure'), [image, screens], { encoding: 'utf8' }); console.log(said); return readMeasured(said) }
  const numbers = Object.fromEntries(['1', '5'].map((screens) => [screens, measure(screens)]))
  const changes = execFileSync('git', ['log', '--no-merges', '--format=- %s', ...(before ? [`v${before.version}..HEAD`] : ['-1'])], { cwd: HERE, encoding: 'utf8' })
  mkdirSync(join(HERE, 'out'), { recursive: true })
  writeFileSync(join(HERE, 'out/notes.md'), `${changes}\n## What it takes\n\n${tableOf(numbers, before)}\n`)
  const problems = worse(numbers, before?.numbers ?? null)
  if (problems.length && accept !== '--accept') throw new Error(`This release takes much more than ${before!.version}. Look why, or say --accept.\n${problems.join('\n')}`)
  writeFileSync(FILE, `${JSON.stringify({ version, numbers }, null, 2)}\n`)
}
