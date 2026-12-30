/** `npm create @elsmr/aplat my-dashboard`: the folder of a new dashboard, with the command in it. */
import { fileURLToPath } from 'node:url'
import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { ABOUT, isDashboard, renamed } from '../server/src/dashboards/dashboard.ts'
import { asProject, filesIn, nextIn, putIn } from './folder.ts'
import { isTheirs, take } from './get.ts'
import { remember } from './publish.ts'
import { textOf } from './skills.ts'
import { trust } from './trust.ts'

const TEMPLATE = fileURLToPath(new URL('template', import.meta.url))
const HELP = `Give the new dashboard a name of small letters, digits and dashes:

  npm create @elsmr/aplat@latest my-dashboard
  npm create @elsmr/aplat@latest my-dashboard -- --from month

--from begins with another one: one that comes with Aplat, one of your own Aplat after npx @elsmr/aplat login, or the address of a repository.`
const titleOf = (name: string) => `${name[0].toUpperCase()}${name.slice(1).replaceAll('-', ' ')}`

export const create = async ({ name, from }: { name: string, from?: string }) => {
  if (!isDashboard(name)) throw new Error(`"${name}" cannot be a name. Take small letters, digits and dashes, at most 32.`)
  const start = from === undefined ? { files: filesIn(TEMPLATE), origin: null } : await take(from)
  if ('folders' in start) throw new Error(`There is more than one dashboard at ${from}. Take one with: npx @elsmr/aplat dashboard get ${from}`)
  const about = asProject(renamed(start.files.get(ABOUT)!.toString(), name, titleOf(name)), { isTheirs: isTheirs(start), private: true })
  putIn(name, new Map([...start.files, [ABOUT, Buffer.from(about)]]))
  // What came from somebody else stays that under another name.
  if (start.origin && isTheirs(start)) remember(name, start.origin)
  else trust(name)
  // An agent has it all without an Aplat, and without the skills.
  writeFileSync(`${name}/AGENTS.md`, ['aplat-dashboard/SKILL.md', 'aplat-dashboard/files.md', 'e-ink-pages/SKILL.md'].map(textOf).join('\n'))
  return { folder: name }
}

const run = async (words: readonly string[]) => {
  const { values: { from, help }, positionals: [name, ...more] } = parseArgs({ args: [...words], allowPositionals: true, options: { from: { type: 'string' }, help: { type: 'boolean', short: 'h' } } })
  if (help) return console.log(HELP)
  if (name === undefined || more.length) throw new Error(HELP)
  console.log(nextIn((await create({ name, from })).folder))
}
export const main = (words: readonly string[]) => run(words).catch(({ message }: Error) => {
  console.error(message)
  process.exitCode = 1
})
if (import.meta.main) await main(process.argv.slice(2))
