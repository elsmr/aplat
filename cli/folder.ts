import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import * as v from 'valibot'
import { readJson } from '@elsmr/aplat-core'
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

const TOOL = readJson(v.object({ version: v.string() }), readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const ON_NPM = '@elsmr/aplat'
export const SCRIPTS = { dev: 'aplat dev', picture: 'aplat dashboard picture', push: 'aplat dashboard publish' }
const PROJECT = v.looseObject({ scripts: v.optional(v.looseObject({})), dependencies: v.optional(v.looseObject({})), devDependencies: v.optional(v.looseObject({})), aplat: v.looseObject({}) })
/** All that a dashboard from others keeps. Installing would run its scripts, and what it depends on. */
const HARMLESS = ['$schema', 'name', 'version', 'description', 'author', 'license', 'type', 'repository', 'aplat']
/** The package.json with the command in it, for `pnpm dev`. Aplat itself reads none of that. What is there already stays, when it is our own. */
export const asProject = (about: string, { isTheirs, ...more }: { isTheirs: boolean, private?: true }) => {
  const all = readJson(PROJECT, about)
  const { aplat, scripts, devDependencies, ...rest }: typeof all = isTheirs ? { ...Object.fromEntries(Object.entries(all).filter(([name]) => HARMLESS.includes(name))), aplat: all.aplat } : all
  const tools = { ...(!rest.dependencies?.[ON_NPM] && { [ON_NPM]: `^${TOOL.version}` }), ...devDependencies }
  return `${JSON.stringify({ ...rest, ...more, scripts: { ...SCRIPTS, ...scripts }, devDependencies: tools, aplat }, null, 2)}\n`
}
/** What to type then, for the package manager that somebody has. */
export const nextIn = (folder: string) => {
  const manager = process.env.npm_config_user_agent?.match(/^(pnpm|yarn|bun)\//)?.[1] ?? 'npm'
  const start = manager === 'npm' ? 'npm run' : manager
  return `${folder} is ready.\n\n  cd ${folder}\n  ${manager} install\n  ${start} dev\n\nAnd to put it in your Aplat: ${start} push`
}

/** Never over something that is there. */
export const putIn = (folder: string, files: Files) => {
  if (existsSync(folder) && readdirSync(folder).length) throw new Error(`There is something in the folder "${folder}" already.`)
  for (const [path, bytes] of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), bytes)
  }
  writeFileSync(join(folder, '.gitignore'), 'node_modules\n')
}
