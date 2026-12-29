import { readFile, readdir } from 'node:fs/promises'
import { extname } from 'node:path'
import * as v from 'valibot'
import { readJson } from '../contract.ts'
import { ABOUT, isDashboard, readPackage } from '../dashboards/dashboard.ts'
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
  const text = await read(id, ABOUT)
  if (!text) throw new Error(`There is no example "${id}".`)
  return text.toString()
}

/** The examples of the kit and Home, read like dashboards. */
export const examples: Pick<Store, 'read' | 'file'> = {
  read: async (id) => readPackage(await textOf(id)),
  file: async (id, path) => {
    const bytes = await read(id, path)
    return bytes && { type: TYPES[extname(path)] ?? 'application/octet-stream', bytes }
  },
}

/** `ask` is what someone would say to get it. Only those that come with Aplat have it. */
const ASK = v.object({ aplat: v.object({ ask: v.string() }) })
export const listExamples = async () => {
  const folders = (await readdir(KIT, { withFileTypes: true })).filter((one) => one.isDirectory()).map(({ name }) => name)
  return Promise.all([HOME, ...folders].map(async (id) => {
    const { name, about, uses, optional } = await examples.read(id)
    return { id, name, about, uses, optional, ask: readJson(ASK, await textOf(id)).aplat.ask }
  }))
}

/** All files of an example, to start a dashboard with. A tool can keep something of its own beside them, like `.aplat`. */
export const filesOf = async (id: string) => {
  await textOf(id)
  const folder = folderOf(id)
  const all = (await readdir(folder, { withFileTypes: true, recursive: true })).filter((one) => one.isFile())
  const paths = all.map(({ parentPath, name }) => `${parentPath}/${name}`.split(decodeURIComponent(folder.pathname))[1].replace(/^\/+/, '')).filter((path) => !isTest(path) && !path.split('/').some((part) => part.startsWith('.')))
  return new Map(await Promise.all(paths.map(async (path) => [path, await read(id, path)] as const)))
}
