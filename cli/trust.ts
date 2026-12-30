import { realpathSync, statSync } from 'node:fs'
import * as v from 'valibot'
import { listOf } from '@elsmr/aplat-core'
import { readOwn, writeOwn } from './user.ts'

const FILE = 'trusted.json'
/** Another folder that comes to the same place later, like one of `git clone`, is another one. */
const markOf = (folder: string) => {
  const { dev, ino, birthtimeMs } = statSync(folder)
  return `${realpathSync(folder)} ${dev} ${ino} ${Math.round(birthtimeMs)}`
}
const all = (): readonly string[] => listOf(v.string(), readOwn(FILE))

/** Whether the user said that the code in this folder may use the real home. Nothing in the folder itself can say so. */
export const isTrusted = (folder: string) => all().includes(markOf(folder))
export const trust = (folder: string) => { if (!isTrusted(folder)) writeOwn(FILE, `${JSON.stringify([...all(), markOf(folder)], null, 1)}\n`) }
