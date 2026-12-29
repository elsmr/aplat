import { spawn } from 'node:child_process'
import type { Socket } from 'node:net'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'

/**
 * Whoever imports this has a temp folder of its own, for all that it and the programs that it starts put there. The name is short, because the address of
 * a socket in it may have about 100 letters.
 */
const own = mkdtempSync(`${tmpdir()}/a-`)
process.env.TMPDIR = own
/** Its input ends when we do, also when a test failed or somebody killed us. Electron writes for a moment longer. */
const cleaner = spawn('sh', ['-c', 'read -r _; sleep 2; chmod -R u+w "$1"; rm -rf "$1"', 'sh', own], { stdio: ['pipe', 'ignore', 'ignore'], detached: true, cwd: '/' })
cleaner.unref()
;(cleaner.stdin as unknown as Socket).unref()
