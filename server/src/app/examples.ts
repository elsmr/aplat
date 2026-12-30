import { glob, readFile, readdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as v from 'valibot'
import { readJson } from '@elsmr/aplat-core'
import { ABOUT, isDashboard, readPackage } from '@elsmr/aplat-dashboard'
import { typed } from '@elsmr/aplat-dashboard/types'
import type { Store } from '../dashboards/store.ts'

const OURS = new URL('../../../dashboards/', import.meta.url)
const HOME = 'home'
const folderOf = (id: string) => new URL(`${id}/`, OURS)
/** Only for whoever changes the page. */
const isTest = (path: string) => path.startsWith('test/')

const read = (id: string, path: string) =>
  (isDashboard(id) && !isTest(path) && /^[\w-]+(\.[\w-]+)*(\/[\w-]+(\.[\w-]+)*)*$/.test(path) ? readFile(new URL(path, folderOf(id))).catch(() => null) : null)
const textOf = async (id: string) => {
  const text = await read(id, ABOUT)
  if (!text) throw new Error(`There is no example "${id}".`)
  return text.toString()
}

/** What comes with Aplat, read like the dashboards of a home. */
export const examples: Pick<Store, 'read' | 'file'> = {
  read: async (id) => readPackage(await textOf(id)),
  file: async (id, path) => typed(path, await read(id, path)),
}

/** `ask` is what someone would say to get it. Only those that come with Aplat have it. */
const ASK = v.object({ aplat: v.object({ ask: v.string() }) })
export const listExamples = async () => {
  const all = (await Array.fromAsync(glob(`*/${ABOUT}`, { cwd: fileURLToPath(OURS) }))).map(dirname).toSorted()
  return Promise.all([HOME, ...all.filter((id) => id !== HOME)].map(async (id) => {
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
