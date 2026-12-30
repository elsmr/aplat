import { readFile, readdir } from 'node:fs/promises'
import { extname } from 'node:path'
import type { Changes } from '@elsmr/aplat-dashboard'
import { TYPES } from '@elsmr/aplat-dashboard/types'
import type { Store } from '../dashboards/store.ts'
import type { Grants } from './grants.ts'
import { isText } from '@elsmr/aplat-dashboard/package'

/** The files of a dashboard, or only those that change. */
type Some = Changes

/** Shorter lines are the same in many pages. */
const LINE = 20
/** Letters in lines that are the same. Less can be chance. */
const MANY = 200
const WHOLE_FILE = 64

/** The same picture in two of them says nothing: a family has it in more. Only one that is text can do something. */
const isCompared = (path: string) => extname(path).toLowerCase() !== '.json' && (isText(path) || !/^image\//.test(TYPES[extname(path).toLowerCase()] ?? ''))
const linesIn = (files: Some) => new Set([...files].flatMap(([path, bytes]) => (bytes && isCompared(path) && isText(path) ? bytes.toString().split('\n').map((line) => line.trim()).filter((line) => line.length >= LINE) : [])))
const contentsIn = (files: Some) => new Set([...files].flatMap(([path, bytes]) => (bytes && isCompared(path) && bytes.length >= WHOLE_FILE ? [bytes.toString('base64')] : [])))

/** Everything of the kit and of our own dashboards. Pages that are made of it look alike, whoever made them. */
const readKit = async (): Promise<Some> => {
  const folders = [new URL('.', import.meta.resolve('@elsmr/aplat-kit/kit.css')), new URL('../../../dashboards/', import.meta.url)]
  const all = (await Promise.all(folders.map((folder) => readdir(folder, { recursive: true, withFileTypes: true })))).flat().filter((one) => one.isFile()).map((one) => `${one.parentPath}/${one.name}`)
  return new Map(await Promise.all(all.map(async (path) => [path, await readFile(path)] as const)))
}

/** Whether the changes bring in text or files of a dashboard from others. What was there before, and what is of the kit, does not count. */
const isTakenFrom = (theirs: Some, changes: Some, before: Some, kit: Some): boolean => {
  const [lines, contents] = [linesIn, contentsIn].map((of) => {
    const [known, other] = [new Set([...of(before), ...of(kit)]), of(theirs)]
    return [...of(changes)].filter((one) => other.has(one) && !known.has(one))
  })
  return contents.length > 0 || lines.reduce((sum, line) => sum + line.length, 0) >= MANY
}

/**
 * The same store, but a page that takes over text or files from one of others gets the mark of that one before it is saved, and
 * nothing in apps until the person says yes. The versions before stay ours.
 */
export const markedStore = (store: Store, grants: Pick<Grants, 'isFromOthers' | 'giveWith' | 'mark' | 'rightsAt'>, strangers: () => readonly Some[]): Store => {
  const kit = readKit()
  kit.catch(() => {})
  const isTaken = async (name: string, changes: Changes) => {
    const others = (await store.list()).map(({ id }) => id).filter((id) => id !== name && grants.isFromOthers(id))
    const theirs = [...strangers(), ...await Promise.all(others.map(async (id) => (await store.open(id)).files))]
    if (!theirs.length) return false
    const before = await store.open(name).then(({ files }) => files, () => new Map())
    const known = await kit
    return theirs.some((one) => isTakenFrom(one, changes, before, known))
  }
  return {
    ...store,
    putBack: async (name) => {
      const on = await store.putBack(name)
      if (await store.hasOthers(name)) await grants.mark(name)
      return on
    },
    save: async (name, base, changes, why) => {
      const before = typeof base === 'string' ? base : null
      const save = () => store.save(name, base, changes, { ...why, hasOthers: grants.isFromOthers(name) })
      return !grants.isFromOthers(name) && await isTaken(name, changes) ? grants.giveWith(name, before, { waits: true }, await store.idsOf(name), save) : save()
    },
    /** The page of a version has the rights of that version again, also those of one that was only ours. */
    goBack: async (name, base, to, why) => {
      const [rights, save] = [typeof to === 'string' ? grants.rightsAt(name, to) : null, () => store.goBack(name, base, to, why)]
      return rights ? grants.giveWith(name, typeof base === 'string' ? base : null, rights, await store.idsOf(name), save) : save()
    },
  }
}
