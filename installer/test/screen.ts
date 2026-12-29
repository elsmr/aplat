/** Builds the screen that is not there, see `protocol/examples/pretend_screen.rs`, and gives it settings. */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { settingsPart } from '../src/parts.ts'
import type { Settings } from '../src/parts.ts'

const protocol = fileURLToPath(new URL('../../protocol', import.meta.url))

/** @param patience how many milliseconds it takes to look for networks or to join one */
export const pretendScreen = (file: string, settings: Settings | null, patience = 0) => {
  execFileSync('cargo', ['build', '--quiet', '--example', 'pretend_screen'], { cwd: protocol, stdio: 'inherit' })
  writeFileSync(file, settings ? settingsPart(settings).data : new Uint8Array(0x4000).fill(0xff))
  return [`${protocol}/target/debug/examples/pretend_screen`, file, `${patience}`] as const
}
