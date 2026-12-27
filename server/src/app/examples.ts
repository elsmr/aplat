import { readFile, readdir } from 'node:fs/promises'
import { extname } from 'node:path'
import { isDashboard, readDashboard } from '../dashboards/dashboard.ts'
import { TYPES } from '../dashboards/store.ts'
import type { Store } from '../dashboards/store.ts'

const FOLDER = new URL('../../../kit/examples/', import.meta.url)

const read = (id: string, path: string) =>
  (isDashboard(id) && /^[\w-]+(\.[\w-]+)*(\/[\w-]+(\.[\w-]+)*)*$/.test(path) ? readFile(new URL(`${id}/${path}`, FOLDER)).catch(() => null) : null)
const textOf = async (id: string) => {
  const text = await read(id, 'dashboard.json')
  if (!text) throw new Error(`There is no example "${id}".`)
  return text.toString()
}

/** The examples of the kit, read like dashboards. */
export const examples: Pick<Store, 'read' | 'file'> = {
  read: async (id) => readDashboard(await textOf(id)),
  file: async (id, path) => {
    const bytes = await read(id, path)
    return bytes && { type: TYPES[extname(path)] ?? 'application/octet-stream', bytes }
  },
}

/** `ask` is what someone would say to get it. */
export const listExamples = async () => {
  const folders = (await readdir(FOLDER, { withFileTypes: true })).filter((one) => one.isDirectory())
  return Promise.all(folders.map(async ({ name: id }) => {
    const { name, about, uses } = await examples.read(id)
    return { id, name, about, uses, ask: String(JSON.parse(await textOf(id)).ask) }
  }))
}

/** All files of an example, to start a dashboard with. */
export const filesOf = async (id: string) => {
  await textOf(id)
  const all = (await readdir(new URL(`${id}/`, FOLDER), { withFileTypes: true, recursive: true })).filter((one) => one.isFile())
  const paths = all.map(({ parentPath, name }) => `${parentPath}/${name}`.split(`/examples/${id}/`)[1].replace(/^\/+/, ''))
  return new Map(await Promise.all(paths.map(async (path) => [path, await read(id, path)] as const)))
}
