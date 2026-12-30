import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Several } from '../server/src/api.ts'
import type { TypedInput } from '../server/src/commands.ts'
import { ABOUT, isDashboard } from '../server/src/dashboards/dashboard.ts'
import type { Files } from '../server/src/share/package.ts'
import { fromRepository } from '../server/src/share/repository.ts'
import { fromZip } from '../server/src/share/zip.ts'
import { asProject, filesIn, nameIn, putIn } from './folder.ts'
import { askAplat, readLogin } from './login.ts'
import { remember } from './publish.ts'

const EXAMPLES = fileURLToPath(new URL('../kit/examples', import.meta.url))
const OURS: ReadonlyMap<string, string> = new Map([
  ['home', fileURLToPath(new URL('../dashboards/home', import.meta.url))],
  ...readdirSync(EXAMPLES, { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => [name, join(EXAMPLES, name)] as const),
])

/** `origin` is what `aplat dashboard publish` has to know of it. */
type Taken = { files: Files, origin: Parameters<typeof remember>[1] | null }
const fromAplat = async (id: string): Promise<Taken | null> => {
  const login = readLogin()
  if (!login || !isDashboard(id)) return null
  const answer = await askAplat(login, `/computer/dashboards/${id}.zip`).catch((error: Error) => { if (OURS.has(id)) return null; throw error })
  if (!answer) return null
  const taken = fromZip(Buffer.from(await answer.arrayBuffer()))
  if ('folders' in taken) return null
  const origin = { address: login.address, id, version: answer.headers.get('x-version')! }
  return { files: taken.files, origin: answer.headers.has('x-from-others') ? { ...origin, from: login.address } : origin }
}
export const isTheirs = ({ origin }: Taken) => origin !== null && 'from' in origin
/** One of the own Aplat, one that comes with it, or one of somebody else. */
export const take = async (from: string, chosen?: string): Promise<Taken | Several> => {
  if (from.startsWith('https://')) {
    const taken = await fromRepository(from, chosen)
    return 'folders' in taken ? taken : { files: taken.files, origin: { from } }
  }
  if (from.toLowerCase().endsWith('.zip') && existsSync(from)) {
    const taken = fromZip(readFileSync(from), chosen)
    return 'folders' in taken ? taken : { files: taken.files, origin: { from } }
  }
  const own = await fromAplat(from)
  if (own) return own
  const ours = OURS.get(from)
  if (ours) return { files: filesIn(ours), origin: null }
  throw new Error(`There is no "${from}". Give the address of a repository, a zip file, or a name: ${[...OURS.keys()].join(', ')}${readLogin() ? '' : '. After npx @elsmr/aplat login those of your Aplat too'}.`)
}

/** Puts a dashboard in a folder here, to go on with it. */
export const get = async ({ from, folder }: TypedInput<'dashboard get'>) => {
  const taken = await take(from, folder)
  if ('folders' in taken) throw new Error(`There is more than one in it. Take one of these:\n\n${taken.folders.map(({ folder, name }) => `  npx @elsmr/aplat dashboard get ${from} ${folder}    ${name}`).join('\n')}`)
  const about = taken.files.get(ABOUT)!.toString()
  const name = nameIn(about)
  putIn(name, new Map([...taken.files, [ABOUT, Buffer.from(asProject(about, { isTheirs: isTheirs(taken) }))]]))
  if (taken.origin) remember(name, taken.origin)
  return { folder: name }
}
