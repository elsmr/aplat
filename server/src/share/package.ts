import { extname } from 'node:path'
import { readSamples } from '../actions/visit.ts'
import { readChanges, readDashboard } from '../dashboards/dashboard.ts'
import type { Dashboard } from '../dashboards/dashboard.ts'
import { TYPES } from '../dashboards/store.ts'
import { known as devices } from '../panels/panel.ts'

export type Files = ReadonlyMap<string, Buffer>
/** What someone sends: a dashboard with made-up data. `looked` are the kinds of screens on which its maker saw nothing wrong. */
export type Package = { dashboard: Dashboard, files: Files, looked: readonly string[] }

/** The number of the format. What comes later and cannot be read by this gets a higher one. */
const FORMAT = 1
export const MOST_BYTES = 10_000_000
const MOST_FILES = 100
/** Words for people. They go along, but no page needs them. */
const WORDS = ['.md', '.license']
const CODE = ['.html', '.css', '.js', '.mjs', '.svg']
/** The names of formats are written like addresses, but nobody goes there. */
const ELSEWHERE = /\b(?:https?|wss?):\/\/(?!www\.w3\.org\/)[^\s'"`<>)]+/i
/** Of the home that it is in, so never in a file that is sent. */
export const CHOSEN = 'choices.json'

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}

export const isText = (path: string) => [...CODE, ...WORDS, '.json', '.txt'].includes(extname(path).toLowerCase())
/** Not the tools and tests of its maker. */
export const isForPages = (path: string) => [...Object.keys(TYPES), ...WORDS].includes(extname(path).toLowerCase())
/** All three are the same thing: with choices it is a template, and with a part for others a block. */
export const kindOf = ({ block, choices }: Dashboard) => (block ? 'block' : Object.keys(choices).length ? 'template' : 'dashboard')

/** Reads a file that someone sent. It comes from a stranger, so everything that is not as it should be is refused. */
export const readPackage = (bytes: Buffer): Package => {
  need(bytes.length <= MOST_BYTES, `This is too large: at most ${MOST_BYTES / 1_000_000} MB.`)
  const { aplat, looked = [], files: given } = (() => {
    try {
      return Object(JSON.parse(bytes.toString()))
    } catch {
      throw new Error('This is not a file from Aplat.')
    }
  })()
  need(Number.isInteger(aplat), 'This is not a file from Aplat.')
  need(aplat === FORMAT, 'This was made with a newer Aplat than this one.')
  const changes = [...readChanges(given)]
  need(changes.length <= MOST_FILES, `There are too many files in it: at most ${MOST_FILES}.`)
  const files = new Map(changes.map(([path, content]) => {
    if (!content) throw new Error(`The file "${path}" is empty.`)
    need(isForPages(path), `"${path}" is not a kind of file that a page can have.`)
    const elsewhere = CODE.includes(extname(path).toLowerCase()) && content.toString().match(ELSEWHERE)?.[0]
    need(!elsewhere, `"${path}" has an address in it: ${elsewhere}. A page only has its own files, and may not say where else to go.`)
    return [path, content] as const
  }))
  const names = [...files.keys()].map((path) => path.toLowerCase())
  need(new Set(names).size === names.length && !names.some((one) => names.some((other) => other.startsWith(`${one}/`))), 'Two files in it have the same name.')
  need(!files.has(CHOSEN), `"${CHOSEN}" may not be in it.`)
  const [about, page, sample] = ['dashboard.json', 'index.html', 'sample.json'].map((path) => files.get(path))
  if (!about || !page) throw new Error('There is no dashboard in it.')
  if (sample) readSamples(sample.toString())
  const dashboard = readDashboard(about.toString())
  need(Object.entries(dashboard.uses).every(([app, names]) => /^[a-z0-9-]{1,32}$/.test(app) && names.every((name) => /^[\w.:/-]{1,64}$/.test(name))), 'It uses an app or an action with a name that no app has.')
  need(!dashboard.block || files.has(dashboard.block), `The file "${dashboard.block}" is missing.`)
  return { dashboard, files, looked: Object.keys(devices).filter((one) => Array.isArray(looked) && looked.includes(one)) }
}

/** The file to send. It is read again as a stranger would, so nothing goes out that nobody could take. */
export const writePackage = ({ files, looked }: Pick<Package, 'files' | 'looked'>): Buffer => {
  const contents = [...files].map(([path, bytes]) => [path, isText(path) ? bytes.toString() : { base64: bytes.toString('base64') }])
  const bytes = Buffer.from(JSON.stringify({ aplat: FORMAT, looked, files: Object.fromEntries(contents) }, null, 1))
  readPackage(bytes)
  return bytes
}
