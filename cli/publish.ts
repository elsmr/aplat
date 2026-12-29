import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PUBLISHED } from '../server/src/commands.ts'
import type { Publish, TypedOutput } from '../server/src/commands.ts'
import { read } from '../server/src/contract.ts'
import { ABOUT, isDashboard } from '../server/src/dashboards/dashboard.ts'
import { filesIn, nameIn } from './folder.ts'
import { askAplat } from './login.ts'
import { needLogin } from './tool.ts'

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
/** Null for one of the own. */
export const fromOthers = (folder: string) => known(folder).from ?? null
const known = (folder: string): Partial<{ address: string, id: string, version: string, from: string }> => {
  try {
    return Object(JSON.parse(readFileSync(fileOf(folder), 'utf8')))
  } catch {
    return {}
  }
}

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
  const wish: Publish = {
    version: isSame ? before.version ?? null : null, isOver,
    files: Object.fromEntries([...files].map(([path, bytes]) => [path, { base64: bytes.toString('base64') }])),
  }
  const { version, isWaiting } = read(PUBLISHED, await (await askAplat(login, `/computer/dashboards/${id}`, { method: 'POST', body: JSON.stringify(wish) })).json())
  // One from others stays that, whoever publishes it again.
  if (before.from === undefined) remember(folder, { address: login.address, id, version })
  else remember(folder, { ...before, address: login.address, id, version } as Known)
  return { address: login.address, id, version, isWaiting }
}
