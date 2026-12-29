import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readJson, v } from '../server/src/contract.ts'
import { isDashboard } from '../server/src/dashboards/dashboard.ts'
import type { Files } from '../server/src/share/package.ts'
import { isWanted } from '../server/src/share/package.ts'

/** All that a page can have. What is only for who makes it stays behind. */
export const filesIn = (folder: string): Files => new Map(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile())
  .map((one) => join(one.parentPath, one.name)).map((file) => [file.slice(folder.length + 1).replaceAll('\\', '/'), file] as const)
  .filter(([path]) => isWanted(path) && !path.startsWith('node_modules/')).map(([path, file]) => [path, readFileSync(file)]))

const NAME = v.object({ name: v.string() })
/** As Aplat calls the folder of a package. */
export const nameIn = (about: string) => {
  const name = readJson(NAME, about).name.replace(/^@[^/]*\//, '').replace(/^aplat-/, '')
  return isDashboard(name) ? name : 'dashboard'
}

/** Never over something that is there. */
export const putIn = (folder: string, files: Files) => {
  if (existsSync(folder) && readdirSync(folder).length) throw new Error(`There is something in the folder "${folder}" already.`)
  for (const [path, bytes] of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), bytes)
  }
}
