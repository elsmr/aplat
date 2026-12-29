import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'

/** Below those that a computer gives to its own connections, so nobody takes it between this look and the start. */
export const freePort = async (): Promise<number> => {
  const port = 20_000 + randomInt(10_000)
  const probe = createServer().listen(port)
  const isFree = await once(probe, 'listening').then(() => true, () => false)
  probe.close()
  return isFree ? port : freePort()
}
