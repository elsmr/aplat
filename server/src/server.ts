import { randomInt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { text } from 'node:stream/consumers'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'
import { blank, clean, countDifferent, finish, isInTheMiddle, isStill, newInk, paste, pasteColours, plan, resume, wholePage } from './areas.ts'
import type { Area, Picture } from './areas.ts'
import { openPage } from './page.ts'
import { png } from './png.ts'
import { areaMessage, challenge, isGenuine, newNonce, read, readBackMessage, showMessage, welcome } from './protocol.ts'
import type { FromScreen, ReadBack } from './protocol.ts'
import { openPictures } from './screens/picture.ts'
import type { Screen, Settings } from './settings.ts'
import { openThings } from './things/things.ts'
import type { Things } from './things/things.ts'
import { HOLD, follow, hold, letGo, noHand, readTouches } from './touch.ts'
import type { Finger } from './touch.ts'
import { watch } from './watch.ts'

const MOST_FOR_HELLO = 10_000
/** Areas that finish together free room for one larger area instead of several small ones. */
const TOGETHER = 5
/** Rest after which small changes get the refresh that they did without. */
const QUIET = 2000
/** A screen that is never done would stay behind for ever. After a new connection it gets what is missing. */
const MOST_FOR_DONE = 15_000
const MOST_FOR_STILL = 10_000
const MOST_FOR_STRIP = 5000
/** Tells the pretend screen not to come back. */
const REPLACED = 4000

type Hello = Extract<FromScreen, { kind: 'hello' }>
type Said = Exclude<FromScreen, Hello>

const log = (who: string, text: string) => console.log(`${new Date().toLocaleTimeString('en-GB')} ${who}: ${text}`)

/** Only a browser on this computer that asked for this computer by name. */
const isLocal = ({ socket, headers }: IncomingMessage, port: number) =>
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.remoteAddress ?? '')
  && [`127.0.0.1:${port}`, `localhost:${port}`].includes(headers.host ?? '')

/** One screen: its page, and the connection when there is one. */
const openScreen = (screen: Screen, home: Things | null) => {
  const say = (text: string) => log(screen.id, text)
  let picture: Picture | null = null
  let ink = newInk(screen.panel)
  let session = 0
  let socket: WebSocket | null = null
  let hand = noHand(screen.panel)
  let held: NodeJS.Timeout | undefined
  let soon: NodeJS.Timeout | undefined
  let quiet: NodeJS.Timeout | undefined
  let overdue: NodeJS.Timeout | undefined
  let isLooking = false
  let answer: (strip: ReadBack | null) => void = () => {}

  const update = () => {
    clearTimeout(soon)
    clearTimeout(quiet)
    if (!picture || !socket || (isLooking && !isInTheMiddle(ink))) return
    send(plan(ink, picture, hand.is === 'dragging'))
    if (isStill(ink)) quiet = setTimeout(tidy, QUIET)
  }
  /** Not under a finger: the next change would have to wait for it. */
  const tidy = () => {
    if (hand.is !== 'up') quiet = setTimeout(tidy, QUIET)
    else if (!isLooking) send(clean(ink))
  }
  const send = (next: ReturnType<typeof plan>) => {
    if (!socket) return
    ink = next.ink
    for (const one of next.send) socket.send(one.kind === 'area' ? areaMessage(one) : showMessage(one))
    if (ink.underWay.length) overdue ??= setTimeout(giveUp, MOST_FOR_DONE)
  }
  const stopWaiting = () => {
    clearTimeout(overdue)
    overdue = undefined
  }
  const giveUp = () => {
    say('The screen does not say that it is done')
    socket?.terminate()
  }
  const page = openPage(screen, (newest) => { picture = newest; update() }, say, screen.home ? home : null)
  const move = (next: ReturnType<typeof follow>) => {
    clearTimeout(held)
    hand = next.hand
    if (hand.is === 'pending') held = setTimeout(() => move(hold(hand)), hand.since + HOLD - performance.now())
    for (const act of next.acts) {
      if (act.kind === 'ended') say(`Touch: ${act.became}. At most ${act.most} at once, largest ${act.largest}, ${act.ms} ms`)
      else page.act(act)
    }
  }
  const touch = (fingers: readonly Finger[]) => move(follow(hand, fingers, performance.now()))

  const ask = (from: WebSocket, strip: Area) => new Promise<ReadBack | null>((resolve) => {
    answer = resolve
    setTimeout(resolve, MOST_FOR_STRIP, null)
    from.send(readBackMessage(strip))
  })
  /** Reads the whole page back from the display chip. Nothing new is sent meanwhile, so it can be compared. */
  const look = async () => {
    const from = socket
    if (!from) throw new Error('The screen is away.')
    if (isLooking) throw new Error('Someone is already looking. Try again in a moment.')
    isLooking = true
    try {
      const end = performance.now() + MOST_FOR_STILL
      while (!isStill(ink)) {
        if (performance.now() > end) throw new Error('The screen does not come to rest.')
        await wait(20)
      }
      let chip = blank(screen.panel)
      for (const strip of wholePage(screen.panel)) {
        const read = from === socket ? await ask(from, strip) : null
        if (from !== socket) throw new Error('The screen went away.')
        if (read?.y !== strip.y || read.pixels.length !== strip.width / 8 * strip.height) throw new Error('The screen does not answer.')
        chip = paste(screen.panel, chip, strip, read.pixels)
      }
      const different = countDifferent(chip, ink.standing)
      say(different ? `The chip differs from what was sent in ${different} pixels` : 'The chip has exactly what was sent')
      return { chip, different }
    } finally {
      isLooking = false
      update()
    }
  }

  return {
    ...screen,
    page: page.contents,
    sent: () => ink.standing,
    look,
    touch,
    /** What the page looks like when it is asked, not when it last told us. */
    now: async () => {
      const image = await page.contents()?.capturePage()
      if (!image) throw new Error('The page is not open.')
      const { width, height } = screen.panel
      return pasteColours(screen.panel, blank(screen.panel), { x: 0, y: 0, width, height }, image.toBitmap())
    },
    /** Null while there is no page, or while it is still loading. What hangs for ever does not count for ever. */
    capture: async () => {
      const contents = page.contents()
      if (!contents || (page.isFresh() && contents.isLoading())) return null
      return { colours: (await contents.capturePage()).toBitmap(), isFresh: page.isFresh() }
    },
    /** Goes on from the last picture when the screen was only gone for a while. */
    connect: (newest: WebSocket, nonce: Buffer, hello: Hello) => {
      const isKnown = session !== 0 && hello.session === session
      socket?.close(REPLACED)
      stopWaiting()
      answer(null)
      move(letGo(hand, performance.now()))
      session = isKnown ? session : randomInt(1, 2 ** 32)
      ink = isKnown ? resume(ink) : newInk(screen.panel)
      socket = newest
      say(`Screen ${isKnown ? 'is back' : 'connected'}, firmware ${JSON.stringify(hello.firmware)}`)
      newest.send(welcome(session, screen.key, nonce, hello.nonce))
      update()
    },
    disconnect: (old: WebSocket) => {
      if (old !== socket) return
      socket = null
      stopWaiting()
      answer(null)
      move(letGo(hand, performance.now()))
      say('Screen is gone')
    },
    hear: (from: WebSocket, said: Said) => {
      if (from !== socket) return
      if (said.kind === 'done') {
        ink = finish(ink, said.number)
        stopWaiting()
        clearTimeout(soon)
        soon = setTimeout(update, ink.round ? 0 : TOGETHER)
      }
      if (said.kind === 'touch') touch(said.fingers)
      if (said.kind === 'read') answer(said)
      if (said.kind === 'button') page.act({ kind: 'press', which: said.which })
      if (said.kind === 'status') say(`Up ${said.uptime} s, free ${said.free}, lowest ${said.lowestFree}, Wi-Fi ${said.wifi} dBm`)
    },
  }
}

type OpenScreen = ReturnType<typeof openScreen>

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
    const said = isBinary ? read(data, screen?.panel) : null
    if (!said) return refuse('broken message or other version')
    if (screen && said.kind !== 'hello') return screen.hear(socket, said)
    if (screen || said.kind !== 'hello') return refuse('message out of order')
    const known = screens.find(({ id }) => id === said.id)
    if (!known) return refuse(`unknown id ${JSON.stringify(said.id)}`)
    if (!isGenuine(known.key, nonce, said)) return refuse(`wrong key for ${known.id}`)
    clearTimeout(tooLate)
    screen = known
    known.connect(socket, nonce, said)
  })
  socket.send(challenge(nonce))
}

export const serve = async ({ port, screens, pretend, things }: Settings) => {
  const home = things && openThings(things, log)
  const real = screens.map((screen) => openScreen(screen, home))
  const pretended = pretend && openScreen(pretend, home)
  const all = pretended ? [...real, pretended] : real
  const live = real.filter(({ panel }) => panel.listens === 'always')
  const pictures = openPictures(real.filter((screen) => !live.includes(screen)), log)
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 9 + 32768 })

  const server = createServer(async (request, response) => {
    const answer = (code: number, type: string, body: string | Buffer, more = {}) =>
      response.writeHead(code, { 'content-type': type, 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store', 'x-frame-options': 'DENY', ...more }).end(body)
    const { origin, host, 'sec-fetch-site': site } = request.headers
    const isFromOtherPage = ![undefined, `http://${host}`].includes(origin) || ![undefined, 'none', 'same-origin'].includes(site as string | undefined)
    const [, id, what] = request.url?.match(/^\/screens\/([^/]+)\/([^/]+)$/) ?? []
    const screen = all.find((one) => one.id === id)
    const route = `${request.method} ${screen ? what : request.url}`
    try {
      const picture = await pictures.answer(request)
      if (picture) return answer(picture.code, picture.type, picture.body, picture.more)
      if (!isLocal(request, port) || isFromOtherPage) return answer(404, 'text/plain', 'Not here')
      if (pretend && route === 'GET /pretend') return answer(200, 'text/html; charset=utf-8', await readFile(new URL('pretend.html', import.meta.url)))
      if (pretend && route === 'GET /pretend/key') return answer(200, 'application/json', JSON.stringify({ id: pretend.id, key: pretend.key.toString('hex'), panel: pretend.panel }))
      if (screen && route === 'GET page.png') return answer(200, 'image/png', png(screen.panel, await screen.now()))
      if (screen && route === 'GET sent.png') return answer(200, 'image/png', png(screen.panel, screen.sent()))
      if (screen && route === 'GET chip.png') {
        const { chip, different } = await screen.look()
        return answer(200, 'image/png', png(screen.panel, chip), { 'x-different-pixels': different })
      }
      if (screen && route === 'POST touch') {
        for (const { ms, fingers } of readTouches(screen.panel, await text(request))) {
          await wait(ms)
          screen.touch(fingers)
        }
        return answer(200, 'text/plain', 'Done\n')
      }
      answer(404, 'text/plain', 'Not here')
    } catch (error) {
      answer(503, 'text/plain', `${(error as Error).message}\n`)
    }
  })

  /** Browsers always say where they come from, a real screen never does. Each only gets its own kind. */
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {})
    const { origin, host } = request.headers
    const isPretend = isLocal(request, port) && origin === `http://${host}`
    if (request.url !== '/screen' || (origin !== undefined && !isPretend)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    const allowed = origin === undefined ? live : pretended ? [pretended] : []
    sockets.handleUpgrade(request, socket, head, (connection) => meet(connection, allowed))
  })

  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(port, resolve) })
  log('server', `Ready on port ${port}${pretend ? `, pretend screen on http://127.0.0.1:${port}/pretend` : ''}`)
  return { screens: all, seen: pictures.seen }
}
