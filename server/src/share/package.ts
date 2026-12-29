import { extname } from 'node:path'
import { readSamples } from '../actions/visit.ts'
import { readChanges, readDashboard } from '../dashboards/dashboard.ts'
import type { Dashboard } from '../dashboards/dashboard.ts'
import { TYPES } from '../dashboards/store.ts'

export type Files = ReadonlyMap<string, Buffer>
/** A dashboard in a folder, as it goes to others and comes from others, with made-up data. */
export type Package = { dashboard: Dashboard, files: Files }

export const MOST_BYTES = 10_000_000
export const MOST_FILES = 100
/** Words for people. They go along, but no page needs them. */
const WORDS = ['.md', '.license']
const CODE = ['.html', '.css', '.js', '.mjs', '.svg']
/** The names of formats are written like addresses, but nobody goes there. */
const ELSEWHERE = /\b(?:https?|wss?):\/\/(?!www\.w3\.org\/)[^\s'"`<>)]+/i
/** Of the home that it is in, so never in a folder for others. */
export const CHOSEN = 'choices.json'
/** Shows people in the repository what it looks like. No page has it. */
export const PREVIEW = 'aplat-preview.png'

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}

export const isText = (path: string) => [...CODE, ...WORDS, '.json', '.txt'].includes(extname(path).toLowerCase())
/** Not what is hidden, and not the tools and tests of its maker. */
export const isForPages = (path: string) => [...Object.keys(TYPES), ...WORDS].includes(extname(path).toLowerCase()) && !path.startsWith('test/') && !path.split('/').some((part) => /^\.[^.]/.test(part))
/** All three are the same thing: with choices it is a template, and with a part for others a block. */
export const kindOf = ({ block, choices }: Dashboard) => (block ? 'block' : Object.keys(choices).length ? 'template' : 'dashboard')

/** Checks a folder that someone made. It comes from a stranger, so everything that is not as it should be is refused. */
export const readFolder = (given: ReadonlyMap<string, Buffer>): Package => {
  const changes = [...readChanges(Object.fromEntries([...given].map(([path, bytes]) => [path, { base64: bytes.toString('base64') }])))]
  need(changes.length <= MOST_FILES, `There are too many files in it: at most ${MOST_FILES}.`)
  need([...given.values()].reduce((sum, { length }) => sum + length, 0) <= MOST_BYTES, `This is too large: at most ${MOST_BYTES / 1_000_000} MB.`)
  const files = new Map([...given].map(([path, content]) => {
    need(content.length, `The file "${path}" is empty.`)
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
  return { dashboard, files }
}
