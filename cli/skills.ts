import { cpSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILLS = fileURLToPath(new URL('../skills', import.meta.url))
/** Without what is only for whoever looks for a skill. */
export const textOf = (path: string) => readFileSync(join(SKILLS, path), 'utf8').replace(/^---\n[^]*?\n---\n+/, '')

/** Puts what we know about good pages where coding agents look for it. Again gives the newest. */
export const installSkills = (home = homedir()) => {
  // Most agents read the first. Claude Code only has its own.
  const places = [join(home, '.agents', 'skills'), ...(existsSync(join(home, '.claude')) ? [join(home, '.claude', 'skills')] : [])]
  const names = readdirSync(SKILLS)
  for (const place of places) for (const name of names) cpSync(join(SKILLS, name), join(place, name), { recursive: true })
  return `${names.join(' and ')} are in:\n${places.map((place) => `  ${place}`).join('\n')}`
}
