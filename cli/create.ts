import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDashboard } from '../server/src/dashboards/dashboard.ts'
import { textOf } from './skills.ts'

const TEMPLATE = fileURLToPath(new URL('template', import.meta.url))
const titleOf = (name: string) => `${name[0].toUpperCase()}${name.slice(1).replaceAll('-', ' ')}`

/** Makes the folder of a new dashboard here, and says how to go on. */
export const create = (name: string | undefined) => {
  if (!name) throw new Error('Give it a name: aplat create my-dashboard')
  if (!isDashboard(name)) throw new Error(`"${name}" cannot be a name. Take small letters, digits and dashes, at most 32.`)
  if (existsSync(name) && readdirSync(name).length) throw new Error(`There is something in the folder "${name}" already.`)
  cpSync(TEMPLATE, name, { recursive: true })
  const about = readFileSync(`${name}/package.json`, 'utf8')
  writeFileSync(`${name}/package.json`, about.replace('"aplat-name"', `"aplat-${name}"`).replace('"Title"', JSON.stringify(titleOf(name))))
  // An agent has it all without an Aplat, and without the skills.
  writeFileSync(`${name}/AGENTS.md`, ['aplat-dashboard/SKILL.md', 'aplat-dashboard/files.md', 'e-ink-pages/SKILL.md'].map(textOf).join('\n'))
  return `${name} is ready.\n\n  cd ${name}\n  aplat dev

For your coding agent, in every folder: aplat skills`
}
