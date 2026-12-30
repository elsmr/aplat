import { extname } from 'node:path'
import type { Several } from '../api.ts'
import { ABOUT, isOwn, isPackage, readChanges, readPackage } from '../dashboards/dashboard.ts'
import type { Dashboard } from '../dashboards/dashboard.ts'
import { TYPES } from '../dashboards/store.ts'

export type Files = ReadonlyMap<string, Buffer>
/** A dashboard in a folder, as it goes to others and comes from others. */
export type Package = { dashboard: Dashboard, files: Files }

export const MOST_BYTES = 10_000_000
export const MOST_FILES = 100
/** Words for people. They go along, but no page needs them. */
const WORDS = ['.md', '.license']
const CODE = ['.html', '.css', '.js', '.mjs', '.ts', '.svg']
/** The names of formats are written like addresses, but nobody goes there. */
const ELSEWHERE = /\b(?:https?|wss?):\/\/(?!www\.w3\.org\/)[^\s'"`<>)]+/i

export const NONE = 'There is no dashboard here: a folder with an index.html and a package.json that has "aplat" in it.'

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}

export const isText = (path: string) => [...CODE, ...WORDS, '.json', '.txt'].includes(extname(path).toLowerCase())
/** Not what is hidden, and not the tools and tests of its maker. */
export const isForPages = (path: string) => [...Object.keys(TYPES), ...WORDS].includes(extname(path).toLowerCase()) && !path.toLowerCase().startsWith('test/') && path !== 'package-lock.json' && !path.split('/').some((part) => /^\.[^.]/.test(part))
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
  need(![...files.keys()].some(isOwn), 'It has choices or files that are only for the home that it is in.')
  const [about, page] = [ABOUT, 'index.html'].map((path) => files.get(path))
  if (!about || !page) throw new Error('There is no dashboard in it.')
  const dashboard = readPackage(about.toString())
  need(Object.entries(dashboard.uses).every(([app, names]) => /^[a-z0-9-]{1,32}$/.test(app) && names.every((name) => /^[\w.:/-]{1,64}$/.test(name))), 'It uses an app or an action with a name that no app has.')
  need(!dashboard.block || files.has(dashboard.block), `The file "${dashboard.block}" is missing.`)
  return { dashboard, files }
}

const MOST_FOLDERS = 100
/** Every folder that can be a dashboard. Not in what is hidden. */
export const foldersIn = (paths: readonly string[]) => {
  const files = new Set(paths)
  return paths.filter((path) => path === ABOUT || path.endsWith(`/${ABOUT}`)).map((path) => path.slice(0, -ABOUT.length))
    .filter((start) => files.has(`${start}index.html`) && !start.split('/').some((part) => part.startsWith('.') || part === 'node_modules')).map((start) => start.replace(/\/$/, '')).slice(0, MOST_FOLDERS)
}
/** What a folder is called when one has to choose. Null when its package.json is of something else. */
const titleOf = (folder: string, text: string): Several['folders'][number] | null => {
  if (!isPackage(text)) return null
  try {
    const { name, about } = readPackage(text)
    return { folder, name, about }
  } catch ({ message }: any) {
    return { folder, name: folder || 'The one at the start', about: `This one is not right yet: ${message}` }
  }
}
/** The one that is meant: by `chosen`, by the address, or because there is only one. Else all of them, to choose. */
export const folderOf = (texts: ReadonlyMap<string, string>, named: string, chosen?: string): string | Several['folders'] => {
  const all = [...texts].filter(([folder]) => named === '' || folder === named || folder.startsWith(`${named}/`)).flatMap(([folder, text]) => titleOf(folder, text) ?? [])
  const folders = all.map(({ folder }) => folder)
  const folder = chosen ?? (named !== '' && folders.includes(named) ? named : folders.length === 1 ? folders[0] : undefined)
  need(folders.length && (folder === undefined || folders.includes(folder)), NONE)
  return folder ?? all
}
/** What goes along, out and in: only what a page can have, and nothing that is of one home. */
export const isWanted = (path: string) => isForPages(path) && !isOwn(path)
