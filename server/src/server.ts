import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'
import { finish, plan, unknownInk } from './areas.ts'
import type { Picture } from './areas.ts'
import { openPage } from './page.ts'
import { areaMessage, challenge, isGenuine, newNonce, read, welcome } from './protocol.ts'
import type { FromScreen } from './protocol.ts'
import type { Screen, Settings } from './settings.ts'

const SILENT = 2000
const GONE = 8000
/** Tells the pretend screen not to come back. */
const REPLACED = 4000

type Said = Exclude<FromScreen, { kind: 'hello' }>

const log = (who: string, text: string) => console.log(`${new Date().toLocaleTimeString('en-GB')} ${who}: ${text}`)

/** Only a browser on this computer that asked for this computer by name. */
const isLocal = ({ socket, headers }: IncomingMessage, port: number) =>
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.remoteAddress ?? '')
  && [`127.0.0.1:${port}`, `localhost:${port}`].includes(headers.host ?? '')

/** One screen: its page, and the connection when there is one. */
const openScreen = (screen: Screen) => {
  const say = (text: string) => log(screen.id, text)
  let picture: Picture | null = null
  let ink = unknownInk()
  let socket: WebSocket | null = null
  let finger: { x: number, y: number } | null = null

  const update = () => {
    if (!picture || !socket) return
    const next = plan(ink, picture)
    ink = next.ink
    for (const area of next.send) socket.send(areaMessage(area))
  }
  const page = openPage(screen, (newest) => { picture = newest; update() }, say)
  const liftFinger = () => {
    if (finger) page.touch({ phase: 'up', ...finger })
    finger = null
  }

  return {
    ...screen,
    page: page.page,
    connect: (newest: WebSocket, firmware: string) => {
      socket?.close(REPLACED)
      liftFinger()
      socket = newest
      ink = unknownInk()
      say(`Screen connected, firmware ${JSON.stringify(firmware)}`)
      update()
    },
    disconnect: (old: WebSocket) => {
      if (old !== socket) return
      socket = null
      liftFinger()
      say('Screen is gone')
    },
    hear: (from: WebSocket, said: Said) => {
      if (from !== socket) return
      if (said.kind === 'done') {
        ink = finish(ink, said.number)
        update()
      }
      if (said.kind === 'touch') {
        finger = said.phase === 'up' ? null : { x: said.x, y: said.y }
        page.touch(said)
      }
      if (said.kind === 'button') page.press(said)
      if (said.kind === 'status') say(`Up ${said.uptime} s, free ${said.free}, lowest ${said.lowestFree}, Wi-Fi ${said.wifi} dBm`)
    },
  }
}

type OpenScreen = ReturnType<typeof openScreen>

/** Gives up on a connection that says nothing for 8 seconds, or that does not say who it is. */
const watch = (socket: WebSocket, isWelcome: () => boolean) => {
  const start = performance.now()
  let heard = start
  const hear = () => { heard = performance.now() }
  const timer = setInterval(() => {
    const silent = performance.now() - (isWelcome() ? heard : start)
    if (silent >= GONE) socket.terminate()
    else if (silent >= SILENT) socket.ping()
  }, 1000)
  for (const event of ['message', 'ping', 'pong']) socket.on(event, hear)
  socket.on('close', () => clearInterval(timer))
}

const meet = (socket: WebSocket, screens: readonly OpenScreen[]) => {
  const nonce = newNonce()
  let screen: OpenScreen | null = null
  const refuse = (why: string) => {
    log(screen?.id ?? 'server', `Connection refused: ${why}`)
    socket.close()
  }
  watch(socket, () => screen !== null)
  socket.on('error', () => {})
  socket.on('close', () => screen?.disconnect(socket))
  socket.on('message', (data: Buffer, isBinary: boolean) => {
    if (socket.readyState !== socket.OPEN) return
    const said = isBinary ? read(data) : null
    if (!said) return refuse('broken message or other version')
    if (screen && said.kind !== 'hello') return screen.hear(socket, said)
    if (screen || said.kind !== 'hello') return refuse('message out of order')
    const known = screens.find(({ id }) => id === said.id)
    if (!known) return refuse(`unknown id ${JSON.stringify(said.id)}`)
    if (!isGenuine(known.key, nonce, said)) return refuse(`wrong key for ${known.id}`)
    screen = known
    socket.send(welcome(known.key, nonce, said.nonce))
    screen.connect(socket, said.firmware)
  })
  socket.send(challenge(nonce))
}

export const serve = async ({ port, screens, pretend }: Settings) => {
  const real = screens.map(openScreen)
  const pretended = pretend && openScreen(pretend)
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 })

  const server = createServer(async (request, response) => {
    const answer = (code: number, type: string, body: string | Buffer) =>
      response.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-frame-options': 'DENY' }).end(body)
    if (!pretend || request.method !== 'GET' || !isLocal(request, port)) return answer(404, 'text/plain', 'Not here')
    if (request.url === '/pretend') return answer(200, 'text/html; charset=utf-8', await readFile(new URL('pretend.html', import.meta.url)))
    if (request.url === '/pretend/key') return answer(200, 'application/json', JSON.stringify({ id: pretend.id, key: pretend.key.toString('hex') }))
    answer(404, 'text/plain', 'Not here')
  })

  /** Browsers always say where they come from, a real screen never does. Each only gets its own kind. */
  server.on('upgrade', (request, socket, head) => {
    const { origin, host } = request.headers
    const isPretend = isLocal(request, port) && origin === `http://${host}`
    if (request.url !== '/screen' || (origin !== undefined && !isPretend)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    const allowed = origin === undefined ? real : pretended ? [pretended] : []
    sockets.handleUpgrade(request, socket, head, (connection) => meet(connection, allowed))
  })

  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(port, resolve) })
  log('server', `Ready on port ${port}${pretend ? `, pretend screen on http://127.0.0.1:${port}/pretend` : ''}`)
  return { screens: pretended ? [...real, pretended] : real }
}
