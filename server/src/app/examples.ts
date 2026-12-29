import { readFileSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { extname } from 'node:path'
import { isDashboard, readDashboard } from '../dashboards/dashboard.ts'
import { TYPES } from '../dashboards/store.ts'
import type { Store } from '../dashboards/store.ts'

const KIT = new URL('../../../kit/examples/', import.meta.url)
const HOME = 'home'
/** Home is a page of its own, next to the kit. */
const folderOf = (id: string) => (id === HOME ? new URL('../../../dashboards/home/', import.meta.url) : new URL(`${id}/`, KIT))
/** Only for whoever changes the page. */
const isTest = (path: string) => path.startsWith('test/')

const read = (id: string, path: string) =>
  (isDashboard(id) && !isTest(path) && /^[\w-]+(\.[\w-]+)*(\/[\w-]+(\.[\w-]+)*)*$/.test(path) ? readFile(new URL(path, folderOf(id))).catch(() => null) : null)
const textOf = async (id: string) => {
  const text = await read(id, 'dashboard.json')
  if (!text) throw new Error(`There is no example "${id}".`)
  return text.toString()
}

/** The examples of the kit and Home, read like dashboards. */
export const examples: Pick<Store, 'read' | 'file'> = {
  read: async (id) => readDashboard(await textOf(id)),
  file: async (id, path) => {
    const bytes = await read(id, path)
    return bytes && { type: TYPES[extname(path)] ?? 'application/octet-stream', bytes }
  },
}

/** Where its page shows a home that is made up, for one that would be empty without. */
export const demoOf = (id: string) => {
  try {
    return readDashboard(readFileSync(new URL('dashboard.json', folderOf(id)), 'utf8')).demo
  } catch {
    return ''
  }
}

/** `ask` is what someone would say to get it. */
export const listExamples = async () => {
  const folders = (await readdir(KIT, { withFileTypes: true })).filter((one) => one.isDirectory()).map(({ name }) => name)
  return Promise.all([HOME, ...folders].map(async (id) => {
    const { name, about, uses, optional } = await examples.read(id)
    return { id, name, about, uses, optional, ask: String(JSON.parse(await textOf(id)).ask) }
  }))
}

/** All files of an example, to start a dashboard with. */
export const filesOf = async (id: string) => {
  await textOf(id)
  const folder = folderOf(id)
  const all = (await readdir(folder, { withFileTypes: true, recursive: true })).filter((one) => one.isFile())
  const paths = all.map(({ parentPath, name }) => `${parentPath}/${name}`.split(decodeURIComponent(folder.pathname))[1].replace(/^\/+/, '')).filter((path) => !isTest(path))
  return new Map(await Promise.all(paths.map(async (path) => [path, await read(id, path)] as const)))
}
