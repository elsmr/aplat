import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import * as v from 'valibot'
import { AplatError } from '@elsmr/aplat-api'
import type { TypedOutput } from '@elsmr/aplat-api'
import { readOr } from '@elsmr/aplat-core'
import { ABOUT, isDashboard } from '@elsmr/aplat-dashboard'
import { filesIn, nameIn } from './folder.ts'
import { inAplat, needLogin } from './login.ts'

/** What this folder is in an Aplat, or where it is from. It stays on this computer. */
type Known = { address: string, id: string, version: string } | { from: string }
const FOLDER = '.aplat'
const fileOf = (folder: string) => join(folder, FOLDER, 'origin.json')

/** A place for what is only of this computer: git leaves it out, and so does Aplat. */
export const ownFolder = (folder: string) => {
  const own = join(folder, FOLDER)
  mkdirSync(own, { recursive: true })
  writeFileSync(join(own, '.gitignore'), '*\n')
  return own
}
export const remember = (folder: string, known: Known) => {
  ownFolder(folder)
  writeFileSync(fileOf(folder), `${JSON.stringify(known)}\n`)
}
const TEXT = v.optional(v.string())
const known = (folder: string) => readOr(v.object({ address: TEXT, id: TEXT, version: TEXT, from: TEXT }), existsSync(fileOf(folder)) ? readFileSync(fileOf(folder), 'utf8') : '{}', {})

/** Puts the folder in the own Aplat. What somebody changed there since is only replaced when `isOver`. */
export const publish = async (given: string, { as, isOver }: { as?: string, isOver: boolean }): Promise<TypedOutput<'dashboard publish'>> => {
  const [login, folder] = [needLogin(), resolve(given)]
  const files = filesIn(folder)
  const about = files.get(ABOUT)
  if (!about) throw new Error(`There is no dashboard in ${folder}: it needs a ${ABOUT}.`)
  const before = known(folder)
  const isSame = before.address === login.address && (!as || as === before.id)
  const id = as ?? (isSame && before.id ? before.id : nameIn(about.toString()))
  if (!isDashboard(id)) throw new Error(`"${id}" cannot be a name. Take small letters, digits and dashes, at most 32.`)
  const base = isSame ? before.version ?? null : null
  const { version, isWaiting } = await inAplat((aplat) => aplat.publish(id, { files, version: base, overwrite: isOver, isFromOthers: before.from !== undefined })).catch((error: unknown) => {
    if (!(error instanceof AplatError) || error.reason !== 'changed') throw error
    throw new Error(`${error.message} ${base === null ? 'Give this one another name with --as, or let it take the place of that one with --over.' : 'Look at that first, or let yours take its place with --over. What is there now stays as a version.'}`)
  })
  // One from others stays that, whoever publishes it again.
  if (before.from === undefined) remember(folder, { address: login.address, id, version })
  else remember(folder, { ...before, address: login.address, id, version } as Known)
  return { address: login.address, id, version, isWaiting }
}
