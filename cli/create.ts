import { fileURLToPath } from 'node:url'
import { writeFileSync } from 'node:fs'
import type { TypedInput } from '../server/src/commands.ts'
import { ABOUT, isDashboard, renamed } from '../server/src/dashboards/dashboard.ts'
import { filesIn, putIn } from './folder.ts'
import { take } from './get.ts'
import { remember } from './publish.ts'
import { textOf } from './skills.ts'
import { trust } from './trust.ts'

const TEMPLATE = fileURLToPath(new URL('template', import.meta.url))
const titleOf = (name: string) => `${name[0].toUpperCase()}${name.slice(1).replaceAll('-', ' ')}`

/** Makes the folder of a new dashboard here, and says how to go on. */
export const create = async ({ name, from }: TypedInput<'dashboard create'>) => {
  if (!isDashboard(name)) throw new Error(`"${name}" cannot be a name. Take small letters, digits and dashes, at most 32.`)
  const start = from === undefined ? { files: filesIn(TEMPLATE), origin: null } : await take(from)
  if ('folders' in start) throw new Error(`There is more than one dashboard at ${from}. Take one first with: aplat dashboard get ${from}`)
  putIn(name, new Map([...start.files, [ABOUT, Buffer.from(renamed(start.files.get(ABOUT)!.toString(), name, titleOf(name)))]]))
  // What came from somebody else stays that under another name.
  if (start.origin && 'from' in start.origin) remember(name, start.origin)
  if (!start.origin || !('from' in start.origin)) trust(name)
  // An agent has it all without an Aplat, and without the skills.
  writeFileSync(`${name}/AGENTS.md`, ['aplat-dashboard/SKILL.md', 'aplat-dashboard/files.md', 'e-ink-pages/SKILL.md'].map(textOf).join('\n'))
  return { folder: name }
}
