import { randomInt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { networkInterfaces } from 'node:os'
import { dirname, extname, resolve } from 'node:path'
import { text } from 'node:stream/consumers'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocketServer } from 'ws'
import type { WebSocket } from 'ws'
import { openActions } from './actions/actions.ts'
import { catalog, withIds } from './actions/catalog.ts'
import { readSamples } from './actions/visit.ts'
import type { Samples } from './actions/visit.ts'
import { examples } from './app/examples.ts'
import { EXAMPLE, openDrawings, openPreviews, panelIn } from './app/preview.ts'
import { openWork, ownAgent } from './app/work.ts'
import { blank, clean, countDifferent, deepClean, finish, isDeepCleanDue, isInTheMiddle, isStill, newInk, paste, plan, resume, wholePage } from './areas.ts'
import type { Area, Picture } from './areas.ts'
import { openMeter } from './battery.ts'
import type { Meter } from './battery.ts'
import { signedInPage } from './connections/app/sign-in.ts'
import { isDashboard } from './dashboards/dashboard.ts'
import { TYPES, oneAtATime, openStore } from './dashboards/store.ts'
import type { Store } from './dashboards/store.ts'
import { keptFileOf, openManager, parse, triesFileOf, usedFileOf } from './manager.ts'
import { HELLO_PAGE, NO_PICTURE, POLICY, coverPage } from './messages/cover.ts'
import { TooMany, openDesk } from './messages/desk.ts'
import type { Mail } from './messages/desk.ts'
import type { Message } from './messages/messages.ts'
import { webSender } from './messages/web.ts'
import { openLook } from './mcp/look.ts'
import { openMcp } from './mcp/mcp.ts'
import { INSTRUCTIONS, openTools } from './mcp/tools.ts'
import { openPage } from './page.ts'
import type { Panel } from './panels/panel.ts'
import { png } from './png.ts'
import { areaMessage, challenge, isGenuine, newNonce, read, readBackMessage, showMessage, welcome } from './protocol.ts'
import type { FromScreen, ReadBack } from './protocol.ts'
import { openRehearsals } from './rehearse/rehearsals.ts'
import type { How, Trial } from './rehearse/rehearse.ts'
import { holds, inShades, openPictures } from './screens/picture.ts'
import { SOURCES } from './settings.ts'
import type { Owned, Screen, Settings } from './settings.ts'
import { connect } from './things/allowed.ts'
import type { Post } from './things/kinds.ts'
import { openThings, replace, secretIn } from './things/things.ts'
import { HOLD, cut, follow, hold, letGo, noHand, readTouches } from './touch.ts'
import type { Finger } from './touch.ts'
import { openUpdates } from './update.ts'
import type { Release } from './update.ts'
import { watch } from './watch.ts'

const MOST_FOR_HELLO = 10_000
/** Areas that finish together free room for one larger area instead of several small ones. */
const TOGETHER = 5
/** Rest after which small changes get the refresh that they did without. */
const QUIET = 2000
/** A screen that is never done would stay behind for ever. After a new connection it gets what is missing. */
const MOST_FOR_DONE = 15_000
const MOST_FOR_STILL = 10_000
const MINUTE = 60_000
const MOST_FOR_STRIP = 5000
const MOST_FOR_MESSAGE = 10_000
/** Where the page of a message is. No dashboard can have this name. */
const COVER = '_message'
/** For pictures of the newest version. No screen can have this id. */
const LOOK = '_look'
/** The page of a screen that has nothing on it yet. */
const HELLO = '_hello'
/** Tells the pretend screen not to come back. */
const REPLACED = 4000

type Hello = Extract<FromScreen, { kind: 'hello' }>
type Said = Exclude<FromScreen, Hello | { kind: 'unknown' }>

const log = (who: string, text: string) => console.log(`${new Date().toLocaleTimeString('en-GB')} ${who}: ${text}`)

/** Only a browser on this computer that asked for this computer by name. */
const isLocal = ({ socket, headers }: IncomingMessage, port: number, names = ['127.0.0.1', 'localhost']) =>
  ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.remoteAddress ?? '')
  && names.map((name) => `${name}:${port}`).includes(headers.host ?? '')

/**
 * Every dashboard has a name of its own under localhost. Chromium takes each of those for another site: another process, other
 * cookies and storage, and a request to another one counts as from elsewhere. A port of its own would still share its cookies.
 * With a screen in front it is the version that this screen shows, with a version that one, with `_example` the example of the kit, else the newest.
 */
const hostOf = (dashboard: string, screen?: string) => `${screen ? `${screen}.` : ''}${dashboard}.localhost`
const addressOf = ({ id, dashboard, url }: Screen, port: number) => (dashboard ? `http://${hostOf(dashboard, id)}:${port}/` : url ?? `http://${hostOf(HELLO)}:${port}/`)
/** A dashboard loads only itself. Pictures of things come as data. It gets no service worker, which would keep showing an old version. */
const ONLY_ITSELF = {
  'content-security-policy': "default-src 'self' 'unsafe-inline' data: blob:; base-uri 'self'; form-action 'self'",
  'x-content-type-options': 'nosniff',
}

/** The blocks for pages, under `/kit/` of every dashboard. Null for anything else, and for what is not a plain name. */
const readKit = async (path: string) => {
  const name = path.match(/^kit\/((fonts\/)?[\w-]+(\.[\w-]+)+)$/)?.[1]
  const bytes = name && await readFile(new URL(`../../kit/${name}`, import.meta.url)).catch(() => null)
  return bytes ? { type: TYPES[extname(name)] ?? 'application/octet-stream', bytes } : null
}

/** The app. Each of its places is the same file. Null for any other address. */
const readApp = async (address: string) => {
  const name = /^\/(screens(\/[a-z0-9-]+)?|dashboards(\/[a-z0-9-]+){0,2}|examples\/[a-z0-9-]+|asked\/[a-z0-9-]+|data|agent)?$/.test(address) ? 'index.html' : address.match(/^\/(assets\/[\w-]+(\.[\w-]+)+)$/)?.[1]
  if (!name) return null
  const bytes = await readFile(new URL(`../../app/dist/${name}`, import.meta.url)).catch(() => {
    throw new Error('The app is not built yet. Run "npm install" and "npm run build" in the folder "app".')
  })
  return { type: TYPES[extname(name)] ?? 'application/octet-stream', bytes }
}
/** How other devices in the home reach this computer. */
const homeAddress = (port: number) => {
  const own = Object.values(networkInterfaces()).flatMap((all) => all ?? []).find(({ family, internal }) => family === 'IPv4' && !internal)
  return `${own?.address ?? '127.0.0.1'}:${port}`
}

type Page = ReturnType<typeof openPage>
/** `isAgain` when it takes the place of a page that showed something. */
type Open = (screen: Screen, show: (picture: Picture) => void, say: (text: string) => void, isAgain: boolean) => Page
type OpenCover = (screen: Screen, message: string, show: (picture: Picture) => void, say: (text: string) => void) => Page
type Cover = { message: string, page: Page }
type Status = Omit<Extract<Said, { kind: 'status' }>, 'kind'>

/** One screen: its page, a message that covers it, and the connection when there is one. */
const openScreen = (first: Screen, open: Open, mail: Mail, battery: Meter, openCover: OpenCover) => {
  let screen = first
  /** What the device has. Its page can be turned. */
  const glass: Panel = first.turn % 180 ? { ...first.panel, width: first.panel.height, height: first.panel.width } : first.panel
  const say = (text: string) => log(screen.id, text)
  /** What the screen has to show: `below`, the newest of the page, or that of the cover. */
  let picture: Picture | null = null
  let below: Picture | null = null
  let cover: Cover | null = null
  /** Takes over when it has something to show. */
  let coming: Cover | null = null
  let ink = newInk(glass)
  let session = 0
  let socket: WebSocket | null = null
  let hand = noHand(glass)
  let held: NodeJS.Timeout | undefined
  let soon: NodeJS.Timeout | undefined
  let quiet: NodeJS.Timeout | undefined
  let overdue: NodeJS.Timeout | undefined
  let isLooking = false
  /** Someone asked for it while the screen was busy or away. */
  let mustFlash = false
  let lastSeen: Date | null = null
  let lastTouched: Date | null = null
  let lastFlash: Date | null = null
  let lastStatus: Status | null = null
  let answer: (strip: ReadBack | null) => void = () => {}
  const updates = openUpdates(say)

  const update = () => {
    clearTimeout(soon)
    clearTimeout(quiet)
    if (!picture || !socket || (isLooking && !isInTheMiddle(ink))) return
    if (mustFlash && flash()) return say('Cleaned, as the green button asked')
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
    if (next.send.some((one) => one.kind === 'show' && one.look === 'flash')) lastFlash = new Date()
    for (const one of next.send) socket.send(one.kind === 'area' ? areaMessage(one) : showMessage(one))
    if (ink.underWay.length) overdue ??= setTimeout(giveUp, MOST_FOR_DONE)
  }
  /** Returns whether the screen could do it now. */
  const flash = (share?: number) => {
    const next = deepClean(ink, share)
    if (!socket || isLooking || !next.send.length) return false
    mustFlash = false
    send(next)
    return true
  }
  const night = setInterval(() => { if (first.deepClean && isDeepCleanDue(new Date(), lastFlash, lastTouched) && flash()) say('Cleaned for the night') }, MINUTE).unref()
  const stopWaiting = () => {
    clearTimeout(overdue)
    overdue = undefined
  }
  const giveUp = () => {
    say('The screen does not say that it is done')
    socket?.terminate()
  }
  const show = (newest: Picture) => { picture = newest; update() }
  const openIt = () => open(screen, (newest) => {
    below = newest
    if (!cover) show(newest)
  }, say, below !== null)
  let page = openIt()
  const reload = () => {
    page.close()
    page = openIt()
  }
  const move = (next: ReturnType<typeof follow>) => {
    clearTimeout(held)
    hand = next.hand
    if (hand.is === 'pending') held = setTimeout(() => move(hold(hand)), hand.since + HOLD - performance.now())
    for (const act of next.acts) {
      if (act.kind === 'ended') say(`Touch: ${act.became}. At most ${act.most} at once, largest ${act.largest}, ${act.ms} ms`)
      else top().act(act)
    }
  }
  const top = () => cover?.page ?? page
  /** The page below stays open and hears nothing. */
  const take = (next: Cover | null) => {
    move(cut(hand, performance.now()))
    cover?.page.close()
    cover = next
    if (!next) show(below ?? blank(glass))
  }
  const coverWith = (message: Message | null) => {
    if ((coming ?? cover)?.message === message?.id) return
    coming?.page.close()
    coming = null
    if (!message) return cover && take(null)
    if (cover?.message === message.id) return
    const next: Cover = { message: message.id, page: openCover(screen, message.id, (newest) => {
      if (coming === next && !newest.equals(blank(glass))) {
        coming = null
        take(next)
      }
      if (cover === next) show(newest)
    }, (text) => say(`Message: ${text}`)) }
    coming = next
  }
  const stopMail = mail.listen(() => coverWith(mail.covering()))
  const touch = (fingers: readonly Finger[]) => { if (glass.touch !== 'none') move(follow(hand, fingers, performance.now())) }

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
      let chip = blank(glass)
      for (const strip of wholePage(glass)) {
        const read = from === socket ? await ask(from, strip) : null
        if (from !== socket) throw new Error('The screen went away.')
        if (read?.y !== strip.y || read.pixels.length !== strip.width / 8 * strip.height) throw new Error('The screen does not answer.')
        chip = paste(glass, chip, strip, read.pixels)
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
    id: screen.id,
    key: screen.key,
    panel: screen.panel,
    glass,
    every: screen.every,
    turn: screen.turn,
    mac: screen.mac,
    battery,
    page: () => page.contents(),
    reload,
    /** Takes another name or page. With only another name the page stays as it is. */
    become: ({ name, dashboard, url, home }: Screen) => {
      const isOther = dashboard !== screen.dashboard || url !== screen.url || home !== screen.home
      screen = { ...screen, name, dashboard, url, home }
      if (isOther) reload()
    },
    /** For the manager, so without the key. */
    state: () => ({ id: screen.id, name: screen.name, model: screen.model, dashboard: screen.dashboard, hasUrl: screen.url !== null, panel: screen.panel, turn: screen.turn, isOnline: socket !== null, lastSeen, lastStatus, ...updates.state(), ...battery.state() }),
    /** Offers a new version. The screen then asks for it part by part. */
    update: (release: Release) => {
      const offer = updates.start(release)
      socket?.send(offer)
    },
    sent: () => ink.standing,
    flash,
    look,
    touch,
    /** What the page looks like when it is asked, not when it last told us. */
    now: async () => {
      const image = await top().contents()?.capturePage()
      if (!image) throw new Error('The page is not open.')
      const { size, bits, pixels } = inShades(screen.panel, 0, image.toBitmap())
      return png(size, pixels, bits)
    },
    close: () => {
      for (const timer of [held, soon, quiet, overdue, night]) clearTimeout(timer)
      stopMail()
      coming?.page.close()
      cover?.page.close()
      page.close()
      socket?.close()
      socket = null
    },
    /** Null while there is no page, or while it is still loading. What hangs for ever does not count for ever. */
    capture: async () => {
      const { contents: contentsOf, isFresh } = top()
      const contents = contentsOf()
      if (coming || !contents || (isFresh() && contents.isLoading())) return null
      return { colours: (await contents.capturePage()).toBitmap(), isFresh: isFresh() }
    },
    /** Goes on from the last picture when the screen was only gone for a while. */
    connect: (newest: WebSocket, nonce: Buffer, hello: Hello) => {
      const isKnown = session !== 0 && hello.session === session
      socket?.close(REPLACED)
      stopWaiting()
      answer(null)
      move(letGo(hand, performance.now()))
      session = isKnown ? session : randomInt(1, 2 ** 32)
      ink = isKnown ? resume(ink) : newInk(glass)
      socket = newest
      lastSeen = new Date()
      say(`Screen ${isKnown ? 'is back' : 'connected'}, firmware ${JSON.stringify(hello.firmware)}`)
      updates.connect(hello)
      newest.send(welcome(session, screen.key, nonce, hello.nonce))
      update()
    },
    disconnect: (old: WebSocket) => {
      if (old !== socket) return
      socket = null
      updates.disconnect()
      stopWaiting()
      answer(null)
      move(letGo(hand, performance.now()))
      say('Screen is gone')
    },
    hear: (from: WebSocket, said: Said) => {
      if (from !== socket) return
      lastSeen = new Date()
      if (said.kind === 'touch' || said.kind === 'button') lastTouched = lastSeen
      const next = updates.hear(said)
      if (next) from.send(next)
      if (said.kind === 'done') {
        ink = finish(ink, said.number)
        stopWaiting()
        clearTimeout(soon)
        soon = setTimeout(update, ink.round ? 0 : TOGETHER)
      }
      if (said.kind === 'touch') touch(said.fingers)
      if (said.kind === 'read') answer(said)
      if (said.kind === 'button' && said.which !== 'green' && !cover) page.act({ kind: 'press', which: said.which })
      if (said.kind === 'button' && said.which === 'green' && cover) mail.seen(cover.message)
      if (said.kind === 'button' && said.which === 'green' && !cover) {
        mustFlash = true
        update()
      }
      if (said.kind === 'status') {
        const { kind, ...status } = said
        lastStatus = status
        say(`Up ${said.uptime} s, free ${said.free}, lowest ${said.lowestFree}, Wi-Fi ${said.wifi} dBm`)
      }
      if (said.kind === 'battery') {
        battery.hear({ power: said.power, volts: said.volts })
        say(`Power: ${said.power}${said.volts === null ? '' : `, ${said.volts.toFixed(3)} V`}`)
      }
    },
  }
}

export type OpenScreen = ReturnType<typeof openScreen>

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
    const said = isBinary ? read(data, screen?.glass) : null
    if (!said) return refuse('broken message or other version')
    if (said.kind === 'unknown') return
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

/** `file` is where the settings came from. The dashboards are in a folder next to it. */
export const serve = async ({ port, screens, pretend, messages, things, rights, mail }: Settings, file: string) => {
  /** What the manager can change while pages are open. */
  let owned: Owned = { things, rights, mail }
  const everyScreen = pretend ? [...screens, pretend] : screens
  const waitsFor = ({ id, panel, every }: Screen) => ({ id, extra: panel.listens === 'always' ? 0 : every * 60_000 })
  const desk = openDesk(everyScreen.map(waitsFor), (text) => log('messages', text))
  const batteries = new Map(everyScreen.map(({ id }) => [id, openMeter()]))
  const senders = messages.apps.map(({ name, key, answer }) => ({ key, sender: webSender(name, answer) }))
  for (const name of messages.from) if (!things.connections.has(name)) log('messages', `There is no connection "${name}".`)
  const keepInTurn = oneAtATime()
  const keptIn = (path: string) => {
    try {
      return secretIn(path)
    } catch {
      return null
    }
  }
  const keep = (path: string, value: unknown) => keepInTurn(() => replace(path, JSON.stringify(value), 0o600))
  const postFor = (name: string): Post | undefined => (!messages.from.includes(name) ? undefined : {
    screens: everyScreen.map(({ id, name }) => ({ id, name })),
    kept: keptIn(keptFileOf(file, name)),
    keep: (value) => keep(keptFileOf(file, name), value),
    send: (input, sender) => { desk.send({ name, ...sender }, input) },
    withdraw: (tag, phone) => desk.withdraw({ name, phone }, tag),
  })
  const home = openThings(things, log, postFor)
  const apps = () => withIds(home.offers())
  const rehearsals = openRehearsals({
    live: () => actions, kept: keptIn(triesFileOf(file)), keep: (kept) => keep(triesFileOf(file), kept), nameOf: (id) => apps().find((one) => one.id === id)?.name,
  })
  rehearsals.forget((name) => !things.connections.has(name))
  const actions = openActions({
    heard: rehearsals.heard,
    connected: () => apps().map(({ id, title, offer, problem }) => ({ id, name: title, offer, problem })),
    others: () => catalog.map(({ id, name, connect }) => ({ id, name, actions: SOURCES.find(({ kind }) => kind === connect)?.offers ?? [] })),
  })
  const store = openStore(resolve(dirname(file), 'dashboards'))
  store.ready.catch(({ message }) => log('server', `Dashboards cannot be saved: ${message}`))
  const connected = (dashboard: string, needs: Parameters<typeof connect>[0]) => connect(needs, owned.rights.get(dashboard) ?? new Map(), owned.things.allowed)
  /** Without the file there are no examples. One that is wrong must not keep the page away. */
  const samplesOf = async (dashboard: string, say: (text: string) => void, from: Pick<Store, 'file'> = store): Promise<Samples> => {
    try {
      const file = await from.file(dashboard, 'sample.json')
      return file ? readSamples(file.bytes.toString()) : {}
    } catch (error) {
      say((error as Error).message)
      return {}
    }
  }
  const open: Open = (screen, show, say, isAgain) => openPage({ ...screen, url: addressOf(screen, port) }, show, say, async () => {
    const noMail = desk.of(screen.id, () => [])
    const battery = batteries.get(screen.id)!
    if (!screen.dashboard) return screen.home ? { home, mail: noMail, battery, aplat: null } : null
    try {
      const shown = store.on(screen.id)
      const { needs, messages, uses } = await shown.read(screen.dashboard)
      const samples = await samplesOf(screen.dashboard, say, shown)
      const now = () => connected(screen.dashboard!, needs)
      for (const { name, problem } of now().needs) if (problem) say(`"${name}" of "${screen.dashboard}": ${problem}`)
      const mayNow = () => messages.filter((what) => owned.mail.get(screen.dashboard!)?.includes(what))
      if (mayNow().length < messages.length) say(`"${screen.dashboard}" waits for you to allow what it asks to do with messages.`)
      return { home: home.only(() => now().allowed), mail: desk.of(screen.id, mayNow), battery, aplat: { uses, actions: rehearsals.open({ way: 'live', samples }) } }
    } catch (error) {
      say((error as Error).message)
      return { home: home.only(() => new Map()), mail: noMail, battery, aplat: null }
    }
  }, isAgain)
  const openCover: OpenCover = ({ id, panel, turn }, message, show, say) =>
    openPage({ id, panel, turn, dashboard: COVER, url: `http://${hostOf(COVER)}:${port}/${message}?shades=${panel.shades}` }, show, say, async () => null)
  const used = keptIn(usedFileOf(file))
  const pictures = openPictures([], log, { all: Array.isArray(used) ? used : [], keep: (all) => keep(usedFileOf(file), all) })
  /** A screen that fetches is away when it missed two pictures. */
  const stateOf = ({ id, every, state }: OpenScreen) => {
    const seen = pictures.seen(id)
    const now = state()
    const more = { olderVersion: now.dashboard && store.keptOn(now.dashboard, id) }
    return seen ? { ...now, ...more, lastSeen: seen.at, isOnline: Date.now() - seen.at.getTime() < every * 2.5 * 60_000 } : { ...now, ...more }
  }
  /** All that are open now. The same list for everybody, because screens come and go. */
  const all: OpenScreen[] = []
  const take = (id: string) => {
    const at = all.findIndex((one) => one.id === id)
    if (at < 0) return
    all.splice(at, 1)[0].close()
    pictures.take(id)
    desk.forget(id)
  }
  /** Opens a new screen, or one again whose shape changed. */
  const put = (screen: Screen) => {
    const at = all.findIndex(({ id }) => id === screen.id)
    take(screen.id)
    if (!batteries.has(screen.id)) batteries.set(screen.id, openMeter())
    desk.meet(waitsFor(screen))
    const opened = openScreen(screen, open, desk.of(screen.id), batteries.get(screen.id)!, openCover)
    all.splice(at < 0 ? all.length : at, 0, { ...opened, state: () => stateOf(opened) })
    if (screen.panel.listens === 'sometimes' && screen.id !== pretend?.id) pictures.put(opened)
  }
  everyScreen.forEach(put)
  /** What is at an address of ours: the newest version, an older one, that of a screen, or an example. */
  const sourceOf = (on: string | undefined): Pick<Store, 'read' | 'file'> => {
    if (!on) return store
    if (on === EXAMPLE) return examples
    return /^[0-9a-f]{40}$/.test(on) ? store.at(on) : store.on(on)
  }
  /** A page that is on no screen. `what` is the start of its address. Only with `live` it can change something at home. */
  const openUnseen = (slot: string, what: string, panel: Panel, { answers, ...how }: Partial<How> & { answers?: Samples }, changed: () => void, hear: (error: string) => void = () => {}) => {
    const [id, on] = what.split('.').reverse()
    const source = sourceOf(on)
    const way = on === EXAMPLE ? 'made-up' : how.way ?? 'look'
    let trial: Trial | null = null
    const page = openPage({ id: slot, name: 'Look', panel, dashboard: id, url: `http://${what}.localhost:${port}/` }, changed, (text) => log('look', `${what}: ${text}`), async () => {
      try {
        const { needs, uses } = await source.read(id)
        const samples = answers ?? await samplesOf(id, hear, source)
        trial = rehearsals.open({ ...how, way, samples })
        const seen = home.only(() => connected(id, needs).allowed)
        return { home: way === 'live' ? seen : { ...seen, act: async () => null }, mail: desk.of(LOOK, () => []), battery: openMeter(), aplat: { uses, actions: trial } }
      } catch (error) {
        hear((error as Error).message)
        return null
      }
    }, false, hear)
    return { ...page, trial: () => trial }
  }
  /** Sees what a screen would see, and changes nothing. */
  const look = openLook((id, panel, wish, changed, hear) => openUnseen(LOOK, id, panel, wish, changed, hear))
  /** Has a queue of its own, so that an agent and the app do not wait for each other. */
  const drawing = openDrawings(openLook((what, panel, wish, changed, hear) => openUnseen('_draw', what, panel, wish, changed, hear)))
  const previews = openPreviews((slot, what, panel, how, changed) => openUnseen(slot, what, panel, how, changed))
  const work = openWork({ maker: ownAgent, nameOf: { screen: (id) => all.find((one) => one.id === id)?.state().name ?? id, app: (id) => catalog.find((one) => one.id === id)?.name ?? id } })
  const manage = openManager({
    file, store, screens: all, connected, home, actions, work, previews, put, take,
    rehearsals, near: () => ({ address: homeAddress(port), strangers: pictures.strangers() }),
    invite: (id) => `http://${homeAddress(port)}${pictures.invite(id)}`,
    owned: () => owned,
    own: (next, changed) => {
      owned = next
      home.become(next.things, changed)
      rehearsals.forget((name) => name === changed || !next.things.connections.has(name))
      actions.refresh()
      desk.tell()
    },
  })
  const show = async (screen: string, dashboard: string) => {
    const { code, body } = await manage('POST', `/api/screens/${screen}`, JSON.stringify({ dashboard }))
    if (code !== 200) throw new Error((body as { problem: string }).problem)
  }
  const answerAgent = openMcp(work.watched(openTools({ store, screens: all, actions, rehearse: rehearsals.open, look, show })), INSTRUCTIONS, work.meet)
  /** From any app on the network that has a key. */
  const receive = async (request: IncomingMessage): Promise<{ code: number, body: object }> => {
    const problem = (code: number, text: string) => ({ code, body: { problem: text } })
    const key = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1]
    const known = senders.find((one) => holds(one.key, key))
    if (!known) return problem(401, 'This needs the key of an app, as "Authorization: Bearer <key>".')
    if (request.method !== 'POST') return problem(405, 'Send a message with POST.')
    if (!(Number(request.headers['content-length']) <= MOST_FOR_MESSAGE)) return problem(413, `A message has at most ${MOST_FOR_MESSAGE} bytes.`)
    const body = await text(request)
    try {
      return { code: 200, body: { id: desk.send(known.sender, parse(body)) } }
    } catch (error) {
      return problem(error instanceof TooMany ? 429 : 400, (error as Error).message)
    }
  }
  /** The page of a message, its picture, and what someone pressed on it. */
  const answerCover = async (request: IncomingMessage) => {
    const { pathname, searchParams } = new URL(request.url!, 'http://localhost')
    const [, id = '', what = ''] = pathname.match(/^\/([0-9a-f-]{36})(?:\/(picture|seen))?$/) ?? []
    const message = desk.find(id)
    const route = `${request.method} ${what}`
    if (!message) return null
    if (route === 'GET ') return { code: 200, type: 'text/html; charset=utf-8', body: coverPage(message, Number(searchParams.get('shades'))) }
    if (route === 'POST seen') {
      const pressed = new URLSearchParams(await text(request)).get('button')
      desk.seen(id, message.buttons[Number(pressed ?? NaN)]?.id ?? null)
      return { code: 204, type: 'text/plain', body: '' }
    }
    if (route !== 'GET picture') return null
    const { type, bytes } = await desk.picture(id) ?? { type: TYPES['.svg'], bytes: NO_PICTURE }
    return { code: 200, type, body: bytes }
  }
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 9 + 32768 })

  const server = createServer(async (request, response) => {
    const answer = (code: number, type: string, body: string | Buffer, more = {}) =>
      response.writeHead(code, { 'content-type': type, 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store', 'x-frame-options': 'DENY', ...more }).end(body)
    const { origin, host, 'sec-fetch-site': site } = request.headers
    const isFromOtherPage = ![undefined, `http://${host}`].includes(origin) || ![undefined, 'none', 'same-origin'].includes(site as string | undefined)
    const [, id, what] = request.url?.match(/^\/screens\/([^/]+)\/([^/]+)$/) ?? []
    const screen = all.find((one) => one.id === id)
    const route = `${request.method} ${screen ? what : request.url}`
    const name = host?.split('.localhost:')[0] ?? ''
    const [dashboard, on, ...rest] = name.split('.').reverse()
    try {
      if (isDashboard(dashboard) && !rest.length && isLocal(request, port, [hostOf(name)])) {
        const isRefused = isFromOtherPage || request.method !== 'GET' || request.headers['service-worker'] !== undefined
        const path = decodeURIComponent(new URL(request.url!, 'http://localhost').pathname).slice(1)
        const found = isRefused ? null : await readKit(path) ?? await sourceOf(on).file(dashboard, path === '' || path.endsWith('/') ? `${path}index.html` : path)
        return found ? answer(200, found.type, found.bytes, ONLY_ITSELF) : answer(404, 'text/plain', 'Not here', ONLY_ITSELF)
      }
      if (isLocal(request, port, [hostOf(COVER)])) {
        const { code, type, body } = (isFromOtherPage ? null : await answerCover(request)) ?? { code: 404, type: 'text/plain', body: 'Not here' }
        return answer(code, type, body, { 'content-security-policy': POLICY, 'x-content-type-options': 'nosniff' })
      }
      if (isLocal(request, port, [hostOf(HELLO)])) return answer(200, 'text/html; charset=utf-8', HELLO_PAGE, { 'content-security-policy': POLICY })
      const picture = await pictures.answer(request)
      if (picture) return answer(picture.code, picture.type, picture.body, picture.more)
      if (request.url === '/api/messages' && !isFromOtherPage) {
        const { code, body } = await receive(request)
        return answer(code, 'application/json', JSON.stringify(body))
      }
      if (isLocal(request, port) && request.method === 'GET' && request.url?.startsWith('/signed-in?')) {
        const { body } = await manage('GET', `/api${request.url}`, '')
        const { title, problem } = body as { title?: string, problem?: string }
        const page = signedInPage(problem ? 'That did not work' : `${title} is connected`, problem ?? 'You can close this page.')
        return answer(problem ? 400 : 200, 'text/html; charset=utf-8', page, { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'referrer-policy': 'no-referrer' })
      }
      if (!isLocal(request, port) || isFromOtherPage) return answer(404, 'text/plain', 'Not here')
      if (request.url === '/mcp') {
        if (request.method !== 'POST') return answer(405, 'text/plain', 'Send a message with POST.', { allow: 'POST' })
        const { code, body, more } = await answerAgent(request.headers, await text(request))
        return answer(code, 'application/json', body ? JSON.stringify(body) : '', more)
      }
      if (request.url?.startsWith('/api/')) {
        const { code, body } = await manage(request.method!, request.url, request.method === 'POST' ? await text(request) : '')
        return answer(code, 'application/json', JSON.stringify(body))
      }
      const { pathname, searchParams } = new URL(request.url!, 'http://localhost')
      const page = request.method === 'GET' ? await readApp(pathname) : null
      if (page) return answer(200, page.type, page.bytes)
      const [, drawn] = pathname.match(/^\/drawings\/([a-z0-9_-]+(\.[a-z0-9-]+)?)\.png$/) ?? []
      if (drawn && request.method === 'GET') return answer(200, 'image/png', await drawing(drawn, panelIn(searchParams)), { 'cache-control': 'private, max-age=60' })
      const [, watched] = pathname.match(/^\/previews\/([0-9a-f-]{36})\.png$/) ?? []
      if (watched && request.method === 'GET') {
        const next = await previews.next(watched, Number(searchParams.get('after') ?? 0))
        return next ? answer(200, 'image/png', next.bytes, { 'x-number': next.number }) : answer(204, 'image/png', '')
      }
      if (pretend && route === 'GET /pretend') return answer(200, 'text/html; charset=utf-8', await readFile(new URL('pretend.html', import.meta.url)))
      const pretended = all.find(({ id }) => id === pretend?.id)
      if (pretended && route === 'GET /pretend/key') return answer(200, 'application/json', JSON.stringify({ id: pretended.id, key: pretended.key.toString('hex'), panel: pretended.glass }))
      if (screen && route === 'GET page.png') return answer(200, 'image/png', await screen.now())
      if (screen && route === 'GET sent.png') return answer(200, 'image/png', png(screen.glass, screen.sent()))
      if (screen && route === 'GET chip.png') {
        const { chip, different } = await screen.look()
        return answer(200, 'image/png', png(screen.glass, chip), { 'x-different-pixels': different })
      }
      if (screen && route === 'POST flash') {
        const isDone = screen.flash((await text(request)) === 'left' ? 0.5 : 1)
        return answer(isDone ? 200 : 503, 'text/plain', isDone ? 'Done\n' : 'The screen is away or busy. Try again in a moment.\n')
      }
      if (screen && route === 'POST touch') {
        for (const { ms, fingers } of readTouches(screen.glass, await text(request))) {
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
    const isOurs = ({ id, panel }: OpenScreen) => (origin === undefined ? id !== pretend?.id && panel.listens === 'always' : id === pretend?.id)
    const allowed = all.filter(isOurs)
    sockets.handleUpgrade(request, socket, head, (connection) => meet(connection, allowed))
  })

  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(port, resolve) })
  log('server', `Ready on port ${port}${pretend ? `, pretend screen on http://127.0.0.1:${port}/pretend` : ''}`)
  return { screens: all, seen: pictures.seen }
}
