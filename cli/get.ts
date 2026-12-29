import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ABOUT, isDashboard } from '../server/src/dashboards/dashboard.ts'
import type { Several } from '../server/src/api.ts'
import type { Files } from '../server/src/share/package.ts'
import { isWanted } from '../server/src/share/package.ts'
import { fromRepository } from '../server/src/share/repository.ts'
import { fromZip } from '../server/src/share/zip.ts'

const HOW = 'Give the address of a repository, a zip file, or the name of one that comes with Aplat'
const EXAMPLES = fileURLToPath(new URL('../kit/examples', import.meta.url))
const OURS: ReadonlyMap<string, string> = new Map([
  ['home', fileURLToPath(new URL('../dashboards/home', import.meta.url))],
  ...readdirSync(EXAMPLES, { withFileTypes: true }).filter((one) => one.isDirectory()).map(({ name }) => [name, join(EXAMPLES, name)] as const),
])

const filesIn = (folder: string): Files => new Map(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile())
  .map((one) => join(one.parentPath, one.name)).map((file) => [file.slice(folder.length + 1).replaceAll('\\', '/'), file] as const)
  .filter(([path]) => isWanted(path)).map(([path, file]) => [path, readFileSync(file)]))

const take = async (from: string, chosen?: string): Promise<{ files: Files } | Several> => {
  const own = OURS.get(from)
  if (own) return { files: filesIn(own) }
  if (from.toLowerCase().endsWith('.zip') && existsSync(from)) return fromZip(readFileSync(from), chosen)
  if (from.startsWith('https://')) return fromRepository(from, chosen)
  throw new Error(`There is no "${from}". ${HOW}: ${[...OURS.keys()].join(', ')}.`)
}

/** As Aplat calls its folder. */
const nameIn = (about: string) => {
  const name = String(JSON.parse(about).name).replace(/^@[^/]*\//, '').replace(/^aplat-/, '')
  return isDashboard(name) ? name : 'dashboard'
}

/** Puts a dashboard that somebody made in a folder here, to go on with it. */
export const get = async (from: string | undefined, chosen?: string) => {
  if (!from) throw new Error(`${HOW}: aplat get month`)
  const taken = await take(from, chosen)
  if ('folders' in taken) {
    const all = taken.folders.map(({ folder, name }) => `  aplat get ${from} ${folder}    ${name}`)
    throw new Error(`There is more than one in it. Take one of these:\n\n${all.join('\n')}`)
  }
  const name = nameIn(taken.files.get(ABOUT)!.toString())
  if (existsSync(name) && readdirSync(name).length) throw new Error(`There is something in the folder "${name}" already.`)
  for (const [path, bytes] of taken.files) {
    mkdirSync(dirname(join(name, path)), { recursive: true })
    writeFileSync(join(name, path), bytes)
  }
  return `${name} is ready.\n\n  cd ${name}\n  aplat dev`
}
