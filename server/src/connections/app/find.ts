import { NotMcp, openMcp } from './mcp.ts'
import { ask } from './web.ts'
import type { Door } from './web.ts'

/** Whether there is an MCP server at the address, else null. Fails when the app wants a key or is not there. */
const tryMcp = async (door: Door) => {
  try {
    return { kind: 'mcp', url: door.url, label: await openMcp(door).name() || new URL(door.url).hostname }
  } catch (error) {
    if (error instanceof NotMcp) return null
    throw error
  }
}

/** Finds out what is at an address that someone pasted: an MCP server, there or at /mcp behind it, else an API. */
export const findOut = async (door: Door): Promise<{ kind: string, url: string, label: string }> => {
  const { origin, pathname, hostname } = new URL(door.url)
  const here = await tryMcp(door)
  if (here) return here
  const behind = pathname.endsWith('/mcp') ? null : await tryMcp({ ...door, url: `${origin}${pathname.replace(/\/+$/, '')}/mcp` })
  if (behind) return behind
  const answer = await ask(door, new URL(door.url))
  await answer.body?.cancel()
  if (answer.status >= 500) throw new Error(`The app answered ${answer.status}.`)
  const next = answer.headers.get('location')
  if (next && URL.canParse(next, door.url) && new URL(next, door.url).origin !== origin) throw new Error('This address sends us to another one. Give that one instead.')
  return { kind: 'api', url: door.url, label: hostname }
}
