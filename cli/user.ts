import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as v from 'valibot'
import { readJson } from '@elsmr/aplat-core'

/** What the command keeps of the user, never in the folder of a dashboard, and for nobody else on this computer to read. */
const { env } = process
const folderOf = () => join(process.platform === 'win32' && env.APPDATA ? env.APPDATA : env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'aplat')

/** Null when it is not there or is no JSON. */
export const readOwn = (name: string): unknown => {
  try {
    return readJson(v.unknown(), readFileSync(join(folderOf(), name), 'utf8'))
  } catch {
    return null
  }
}
/** Gives where it is. */
export const writeOwn = (name: string, text: string): string => {
  mkdirSync(folderOf(), { recursive: true, mode: 0o700 })
  const file = join(folderOf(), name)
  const next = `${file}.new`
  rmSync(next, { force: true })
  writeFileSync(next, text, { mode: 0o600, flag: 'wx' })
  chmodSync(next, 0o600)
  renameSync(next, file)
  return file
}
export const forgetOwn = (name: string) => rmSync(join(folderOf(), name), { force: true })
