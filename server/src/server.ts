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
import { follow, noHand } from './touch.ts'

const SILENT = 15_000
/** After so many silences in a row the screen is gone. */
const SILENCES = 3
const MOST_FOR_HELLO = 10_000
/** Areas that finish together free room for one larger area instead of several small ones. */
const TOGETHER = 5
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
  let hand = noHand
  let soon: NodeJS.Timeout | undefined

  const update = () => {
    clearTimeout(soon)
    if (!picture || !socket) return
    const next = plan(ink, picture)
    ink = next.ink
    for (const area of next.send) socket.send(areaMessage(area))
  }
  const page = openPage(screen, (newest) => { picture = newest; update() }, say)
  const forgetHand = () => {
    if (hand.is === 'touching') page.act({ kind: 'cancel' })
    hand = noHand
  }

  return {
    ...screen,
    page: page.contents,
    connect: (newest: WebSocket, firmware: string) => {
      socket?.close(REPLACED)
      forgetHand()
      socket = newest
      ink = unknownInk()
      say(`Screen connected, firmware ${JSON.stringify(firmware)}`)
      update()
    },
    disconnect: (old: WebSocket) => {
      if (old !== socket) return
      socket = null
      forgetHand()
      say('Screen is gone')
    },
    hear: (from: WebSocket, said: Said) => {
      if (from !== socket) return
      if (said.kind === 'done') {
        ink = finish(ink, said.number)
        clearTimeout(soon)
        soon = setTimeout(update, TOGETHER)
      }
      if (said.kind === 'touch') {
        const next = follow(hand, said)
        hand = next.hand
        next.acts.forEach(page.act)
      }
      if (said.kind === 'button') page.act({ kind: 'press', which: said.which })
      if (said.kind === 'status') say(`Up ${said.uptime} s, free ${said.free}, lowest ${said.lowestFree}, Wi-Fi ${said.wifi} dBm`)
    },
  }
}

type OpenScreen = ReturnType<typeof openScreen>

/** Asks after 15 seconds of silence whether the screen is still there, and gives up after 45. */
const watch = (socket: WebSocket) => {
  let silences = 0
  const timer = setInterval(() => {
    silences += 1
    if (silences >= SILENCES) socket.terminate()
    else socket.ping()
  }, SILENT)
  const hear = () => {
    silences = 0
    timer.refresh()
  }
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
  watch(socket)
  const tooLate = setTimeout(() => refuse('no hello'), MOST_FOR_HELLO)
  socket.on('error', () => {})
  socket.on('close', () => {
    clearTimeout(tooLate)
    screen?.disconnect(socket)
  })
  socket.on('message', (data: Buffer, isBinary: boolean) => {
    if (socket.readyState !== socket.OPEN) return
    const said = isBinary ? read(data) : null
    if (!said) return refuse('broken message or other version')
    if (screen && said.kind !== 'hello') return screen.hear(socket, said)
    if (screen || said.kind !== 'hello') return refuse('message out of order')
    const known = screens.find(({ id }) => id === said.id)
    if (!known) return refuse(`unknown id ${JSON.stringify(said.id)}`)
    if (!isGenuine(known.key, nonce, said)) return refuse(`wrong key for ${known.id}`)
    clearTimeout(tooLate)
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
    socket.on('error', () => {})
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
