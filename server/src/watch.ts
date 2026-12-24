import type { WebSocket } from 'ws'

const BETWEEN_PINGS = 15_000
/** After so many pings in a row without hearing anything the screen is gone. */
const UNHEARD = 3

/**
 * Pings every 15 seconds, whatever the screen says: it closes when it hears nothing for 45 seconds, and it
 * hears nothing while someone touches a page that does not change.
 */
export const watch = (socket: Pick<WebSocket, 'on' | 'ping' | 'terminate'>, every = BETWEEN_PINGS) => {
  let unheard = 0
  const timer = setInterval(() => {
    if (unheard >= UNHEARD) return socket.terminate()
    unheard += 1
    socket.ping()
  }, every)
  for (const event of ['message', 'ping', 'pong']) socket.on(event, () => { unheard = 0 })
  socket.on('close', () => clearInterval(timer))
}
