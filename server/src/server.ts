import { randomBytes, randomInt } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { dirname, extname, resolve } from 'node:path'
import { text } from 'node:stream/consumers'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocketServer } from 'ws'
import * as v from 'valibot'
import type { WebSocket } from 'ws'
import { openActions } from './actions/actions.ts'
import { catalog, withIds } from './actions/catalog.ts'
import { idIn, linked, mayTake } from './actions/links.ts'
import { Gone, openScenes } from './actions/scenes.ts'
import type { Scene } from './actions/scenes.ts'
import { openSniffer } from './air.ts'
import type { Sniffer } from './air.ts'
import { listOf } from '@elsmr/aplat-core'
import { readIn } from './form.ts'
import { marksOf, openDrawer, touchesOf } from './alone/draw.ts'
import type { Drawer } from './alone/draw.ts'
import { PAGES, openKeeper } from './alone/keeper.ts'
import { follow as followClock, wordsOf } from './alone/drift.ts'
import type { Drift } from './alone/drift.ts'
import { sameTouches } from './alone/pack.ts'
import type { Packed, Touch } from './alone/pack.ts'
import { withLine, withLowBattery } from './alone/line.ts'
import { isRight, isStillThere, withoutDigits } from './alone/own.ts'
import { demoChoices } from '@elsmr/aplat-kit/demo'
import { withDemo } from '@elsmr/aplat-kit/demo/script'
import { examples } from './app/examples.ts'
import { EXAMPLE, openDrawings, openPreviews, panelIn } from './app/preview.ts'
import { openWork } from './app/work.ts'
import { blank, countDifferent, cutOut, deepClean, finish, forgetPhotos, foundAgain, greysIn, isInTheMiddle, isStill, newInk, overlap, paste, plan, planPhotos, resume, wholePage } from './areas.ts'
import type { Area, Greys, Picture } from './areas.ts'
import type { Answers } from './api.ts'
import { openMeter } from './battery.ts'
import type { Meter } from './battery.ts'
import { signedInPage } from './connections/app/sign-in.ts'
import { giveCopy, listBefore, takeCopy } from './copy.ts'
import { CHOSEN, choicesFor, isDashboard } from '@elsmr/aplat-dashboard'
import type { Dashboard } from '@elsmr/aplat-dashboard'
import { judgeOnce, openGuarded } from './dashboards/guard.ts'
import { openPockets, openTrial } from './dashboards/pockets.ts'
import { TYPES } from '@elsmr/aplat-dashboard/types'
import { oneAtATime, openStore } from './dashboards/store.ts'
import type { Store } from './dashboards/store.ts'
import { MOST_BYTES as MOST_FROM_COMPUTER, answerComputer, openComputers } from './computer.ts'
import { openDoor } from './door.ts'
import type { Answer } from './gestures.ts'
import { noHistory, openHistories } from './history.ts'
import type { Diary } from './history.ts'
import { devicesFileOf, folderOf, historyFileOf, keptFileOf, openManager, pocketsFileOf, triesFileOf, usedFileOf } from './manager.ts'
import { HELLO_PAGE, NO_PICTURE, POLICY, coverPage } from './messages/cover.ts'
import { TooMany, openDesk } from './messages/desk.ts'
import type { Mail } from './messages/desk.ts'
import type { Message } from './messages/messages.ts'
import { webSender } from './messages/web.ts'
import { keysIn, lately, remember, withoutKeys } from './lately.ts'
import { openLook } from './mcp/look.ts'
import { openMcp, toolsFrom } from './mcp/mcp.ts'
import { INSTRUCTIONS, openTools } from './mcp/tools.ts'
import { factsOf, openPage } from './page.ts'
import type { Judge } from './page.ts'
import { closesMessages } from './chosen.ts'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import { png } from './png.ts'
import { DRAWS_DIGITS, SHOWS_GREYS, SKIPS_UNKNOWN, TELLS_GLASS, areaMessage, challenge, hangsMessage, isGenuine, newNonce, read, readBackMessage, showMessage, voiceKey, welcome } from './protocol.ts'
import type { FromScreen, Kept, ReadBack } from './protocol.ts'
import { openNewest, ownVersion } from './newest.ts'
import { isContainer, numbersOf, openKnocker, openReach, ownNumbers } from './reach.ts'
import { reportOf } from './report.ts'
import { openRehearsals } from './rehearse/rehearsals.ts'
import type { How, Trial } from './rehearse/rehearse.ts'
import type { State, Tried } from '@elsmr/aplat-api/ways'
import { withDots } from './screens/dots.ts'
import { holds, inShades, openPictures } from './screens/picture.ts'
import { keptOf, openRound, turnFrom } from './screens/round.ts'
import { after, dueNow, isCleanDue } from './screens/schedule.ts'
import type { Direction } from './screens/round.ts'
import { actOnPage, glassOf, pictureOnGlass } from './screens/turned.ts'
import { SOURCES } from './settings.ts'
import type { Owned, Screen, Settings } from './settings.ts'
import { openGrants } from './share/grants.ts'
import { guarded, idsOf, startsIn } from './share/guard.ts'
import { markedStore } from './share/origin.ts'
import { secretsIn } from './share/secrets.ts'
import { openSharing } from './share/share.ts'
import type { Sharing } from './share/share.ts'
import { shareTools } from './share/tools.ts'
import { answerShared } from './share/web.ts'
import { openAlarm, openSpeaker } from './speaker.ts'
import { barsOf, noStatus, openStatus } from './status.ts'
import { connect, manyIn } from './things/allowed.ts'
import type { Allowed } from './things/allowed.ts'
import type { Post, Screens, Senses, SignIn, Sound } from './things/connection.ts'
import { baseIn, isApp, isThroughHome } from './supervisor.ts'
import { openThings, replace, secretIn } from './things/things.ts'
import type { Home } from './things/things.ts'
import { follow as followPinch } from './pinch.ts'
import type { Pinch } from './pinch.ts'
import { HOLD, THREE, cut, follow, hold, letGo, noHand, noTyping, readTouches, spend, typed } from './touch.ts'
import type { Finger, Gesture } from './touch.ts'
import { forCable, newestRelease, openUpdates } from './update.ts'
import type { Release } from './update.ts'
import { openEar } from './voice/ear.ts'
import { speechFolderOf } from './voice/files.ts'
import { openSpeech } from './voice/speech.ts'
import type { Speech } from './voice/speech.ts'
import { watch } from './watch.ts'

const MOST_FOR_HELLO = 10_000
/** Areas that finish together free room for one larger area instead of several small ones. */
const TOGETHER = 5
/** A screen that is never done would stay behind for ever. After a new connection it gets what is missing. */
const MOST_FOR_DONE = 15_000
const MOST_FOR_STILL = 10_000
/** For a page to draw what a gesture did. Later than this a sound would belong to nothing. */
const MOST_FOR_ANSWER = 300
/** For a page to say that it shows another of its pages. */
const MOST_FOR_TURN = 1000
const MINUTE = 60_000
/** How long a finger is down in a press from a browser, which only says where it was. */
const PRESS = 60
/** After the last finger, and after the last change in a photo, it stays dots for so long. */
const REST = 1000
/** Each time that a photo goes to grey and back is a small push for its white, and thousands of those make it grey. One in which something keeps changing stays dots for a while. */
const MOST_BACK = 3
const BACK_COUNTS = 60 * MINUTE
/** In percent. Then the screen says so on every page, some hours before it stops. */
const LOW = 20
/** Between two cleanings that a page asks for. */
const CLEAN_EVERY = 10_000
const MOST_FOR_STRIP = 5000
const MOST_FOR_MESSAGE = 10_000
/** From somebody who is not let in yet. */
const MOST_FOR_DOOR = 1000
/** All files of a dashboard as text, which makes them a third larger. */
const MOST_FOR_PUBLISH = 15_000_000
/** Shorter than a message covers a screen. After that a dashboard could read the code. */
const CODE_SHOWS = 55_000
/** Between two looks at what is worth keeping for a screen that is alone, and the first one after something new. */
const KEEP_EVERY = 10 * MINUTE
const KEEP_SOON = 5000
const MARKS_EVERY = 1000
const MOST_KEPT = 2 * PAGES
/** A page to keep that was drawn before is good for so long, so that turning draws none again. */
const KEEP_FOR = KEEP_EVERY / 2
const LOOK_FOR_TURN = 5000
/** A screen that fetches comes about as often as it has to turn, and not to the second. */
const NEARLY = 30_000
/** Where the page of a message is. No dashboard can have this name. */
const COVER = '_message'
/** For pictures of the newest version. No screen can have this id. */
const LOOK = '_look'
/** For the pages that somebody makes on another computer. */
const MAKING = '_making'
/** Before the id of a screen, for the pages that it keeps. */
const KEPT = '_kept-'
/** The page that puts Aplat on a screen over USB, on an origin of its own. A browser allows USB on any name under localhost. */
const INSTALLER = '_installer'
/** The start of the address of a page in Demo, with a number of its own behind it. */
const DEMO = '_demo-'
/** The page of a screen that has nothing on it yet. */
const HELLO = '_hello'
/** Beside what the dashboards of a screen keep: when the timers of each of them end. No dashboard can have this name. */
const TIMERS = '_timers'
/** And when a screen turned last. */
const SCHEDULE = '_schedule'
const TURNED = v.object({ at: v.number(), shown: v.string() })
/** For a page that is on no screen. */
const noRing = async () => {}
/** Tells the pretend screen not to come back. */
const REPLACED = 4000

type Hello = Extract<FromScreen, { kind: 'hello' }>
type Said = Exclude<FromScreen, Hello | { kind: 'unknown' }>

/** What must never be read in the log, looked up at each line because apps get new keys. */
let secrets: () => readonly string[] = () => []
const log = (who: string, text: string, { isKept = true } = {}) => {
  const said = withoutKeys(text, secrets())
  if (isKept) remember({ at: Date.now(), who, text: said })
  console.log(`${new Date().toLocaleTimeString('en-GB')} ${who}: ${said}`)
}

/** Only a browser on this computer that asked for this computer by name. A proxy here speaks for others, and often says that name. */
const isLocal = ({ socket, headers }: IncomingMessage, port: number, names = ['127.0.0.1', 'localhost']) =>
  headers['x-forwarded-for'] === undefined && headers.forwarded === undefined
  && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.remoteAddress ?? '')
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

/** Counts what really comes: what a request says of itself can be anything. */
const textWithin = async (request: IncomingMessage, most: number) => {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += part.length
    if (size > most) {
      // The rest is thrown away, so that the other side can hear why.
      request.resume()
      throw new Error('This is too large.')
    }
    parts.push(part)
  }
  return Buffer.concat(parts).toString()
}

/** The blocks for pages, under `/kit/` of every dashboard. Null for anything else, and for what is not a plain name. */
const readKit = async (path: string) => {
  const name = path.match(/^kit\/(((fonts|photos)\/)?[\w-]+(\.[\w-]+)+)$/)?.[1]
  const bytes = name && await readFile(new URL(name, import.meta.resolve('@elsmr/aplat-kit/kit.css'))).catch(() => null)
  return bytes ? { type: TYPES[extname(name)] ?? 'application/octet-stream', bytes } : null
}

/** The app. Each of its places is the same file. Null for any other address. */
const readApp = async (address: string) => {
  const name = /^\/(screens(\/[a-z0-9-]+)?|dashboards(\/[a-z0-9-]+){0,2}|data(\/connect)?|settings(\/[a-z]+)?|devices|aplat|report|shared(\/[a-z0-9-]+)?)?$/.test(address) ? 'index.html' : address.match(/^\/(assets\/[\w-]+(\.[\w-]+)+)$/)?.[1]
  if (!name) return null
  const bytes = await readFile(new URL(`../../app/dist/${name}`, import.meta.url)).catch(() => {
    throw new Error('The app is not built yet. Run "pnpm install", then "pnpm build" in the folder "app".')
  })
  return { type: TYPES[extname(name)] ?? 'application/octet-stream', bytes }
}
/** What `pnpm build` made in the folder "installer", and the firmware that it writes: the one that the app offers too, whatever version it asks for. Null for all else. */
const readInstaller = async (address: string, settings: string) => {
  if (/^\/firmware\/[\w.-]+\.bin$/.test(address)) return newestRelease(settings).then(forCable).then((bytes) => ({ type: 'application/octet-stream', bytes }), () => null)
  const name = address === '/' ? 'index.html' : address.match(/^\/((assets\/)?[\w-]+(\.[\w-]+)+)$/)?.[1]
  const bytes = name && await readFile(new URL(`../../installer/dist/${name}`, import.meta.url)).catch(() => null)
  return bytes ? { type: TYPES[extname(name)] ?? 'application/octet-stream', bytes } : null
}
const isVersion = (on: string | undefined): on is string => /^[0-9a-f]{40}$/.test(on ?? '')
/** The page that installs over USB, at an https address for everybody. It has only the firmware of releases. */
const PUBLIC_INSTALLER = 'https://aplat.elsmr.dev/'

/** Of a panel only what the app needs. */
const shapeOf = ({ width, height, dpi, shades, touch, listens }: Panel) => ({ width, height, dpi, shades, touch: touch !== 'none', isLive: listens === 'always' })

type Page = ReturnType<typeof openPage>
type Guarded = ReturnType<typeof openGuarded>
/** `isAgain` when it takes the place of a page that showed something. `changed` when something else about it is new. Only a dashboard is guarded. */
type Open = (screen: Screen, show: (picture: Picture) => void, say: (text: string) => void, isAgain: boolean, changed: () => void) => Omit<Guarded, OnlyGuarded> & Partial<Pick<Guarded, OnlyGuarded>>
type OnlyGuarded = 'trouble' | 'sign' | 'tryAgain'
type OpenCover = (screen: Screen, message: string, show: (picture: Picture) => void, say: (text: string) => void) => Page
type Cover = { message: string, page: Page }
type Status = Omit<Extract<Said, { kind: 'status' }>, 'kind'>

/** Our own signs lie over a photo, and those pixels do not become grey. */
const greysOnGlass = (greys: Greys | null, onGlass: (picture: Picture) => Picture, page: Picture, shown: Picture): Greys | null => {
  if (!greys) return null
  const [middle, plain] = [Buffer.from(onGlass(greys.middle)), onGlass(page)]
  if (plain !== shown) for (let i = 0; i < middle.length; i++) middle[i] |= plain[i] ^ shown[i]
  return { middle, light: onGlass(greys.light) }
}

/** One screen: its page, a message that covers it, and the connection when there is one. */
/** What it showed last and since when, also before a restart: so the time goes on, and what somebody chose stays until the next one comes. */
type Turned = { last: () => { at: number, shown: string | null } | null, keep: (now: { at: number, shown: string | null }) => void }
const openScreen = (first: Screen, open: Open, mail: Mail, battery: Meter, air: Sniffer, diary: Diary, openCover: OpenCover, drawer: Drawer, aloneOf: (screen: Screen) => Promise<readonly string[]>, endsOf: (screen: Screen) => readonly number[], speech: Speech, start: (scene: Scene, say: (text: string) => void) => void, turned: Turned) => {
  let screen = first
  /** What the device has. Its page can be turned. */
  const glass: Panel = glassOf(first)
  const say = (text: string) => log(screen.id, text)
  /** What the screen has to show: `below`, the newest of the page, or that of the cover. */
  let picture: Picture | null = null
  let below: Picture | null = null
  /** What `picture` is without our own line. */
  let bare: Picture | null = null
  /** Of its photos, as they are on the glass. */
  let greys: Greys | null = null
  /** What was drawn in the last second. */
  let drawn: readonly { area: Area, at: number }[] = []
  /** Photos that went back to dots because of something small in them. */
  let backs: readonly { area: Area, at: number }[] = []
  let resting: NodeJS.Timeout | undefined
  let cover: Cover | null = null
  /** Takes over when it has something to show. */
  let coming: Cover | null = null
  let ink = newInk(glass)
  let session = 0
  let socket: WebSocket | null = null
  let hand = noHand(glass)
  let typing = noTyping
  /** This hand was heard already. */
  let isAnswered = false
  /** What the page may do with a gesture. When a new picture comes in time, it did. */
  let hoped: { what: Answer, until: number } | null = null
  let pinch: Pinch | null = null
  let held: NodeJS.Timeout | undefined
  let soon: NodeJS.Timeout | undefined
  let overdue: NodeJS.Timeout | undefined
  let isLooking = false
  /** Someone asked for it while the screen was busy or away. */
  let mustFlash = false
  let lastSeen: Date | null = null
  /** When it connected. A short dropout does not count. */
  let since: Date | null = null
  let lastTouched: Date | null = null
  let lastFlash: Date | null = null
  let lastStatus: Status | null = null
  let network: string | null = null
  let charger: Kept & { at: Date } | null = null
  let answer: (strip: ReadBack | null) => void = () => {}
  const updates = openUpdates(say)
  const ear = openEar(speech, say)
  const speaker = openSpeaker(first.click)
  const tellings = setInterval(() => speaker.tell(), MINUTE).unref()
  const alarm = openAlarm(() => endsOf(screen), speaker.ringTimer)
  alarm.look()
  /** The screen went on with the session that we know. */
  let isKnown = false
  /** It has not said yet what is on its glass. */
  let isUntold = false
  let speaks = 0
  let keepAt: NodeJS.Timeout | undefined
  let marksAt: NodeJS.Timeout | undefined
  let looks = 0
  let touched: readonly Touch[] = []
  /** What was being drawn before the last one is old. */
  let reloads = 0
  /** Pages to keep that were drawn, the newest last. */
  let kept: readonly { dashboard: string | null, address: string, page: Packed | null, at: number }[] = []
  let drift: Drift | null = null
  const boxesOnly = (picture: Picture, from: Picture) => [...keeper.running()?.boxes ?? [], ...left].reduce((result, box) => paste(glass, result, box, cutOut(glass, from, box)), picture)
  /** Where the screen drew digits until now, and still has them. They may be in a page that is only half there, so this waits until that is shown, or until a look at the chip is over. */
  let left: readonly Area[] = []
  /** While the screen draws the digits, their places count as empty. */
  const keeper = openKeeper(say, () => isStill(ink) && hand.is === 'up', (own) => {
    if (ink.round || isUntold || isLooking) {
      lookForMarks()
      return false
    }
    if (!picture || !withoutDigits(glass, own, picture, Date.now())) return false
    const empty = (known: Picture) => own.boxes.reduce((result, box) => paste(glass, result, box, cutOut(glass, own.ground, box)), known)
    ink = { ...ink, standing: empty(ink.standing), shown: empty(ink.shown) }
    return true
  }, (own) => { left = own.boxes })

  const keepPages = async () => {
    clearTimeout(keepAt)
    if (!keeper.isOn()) return
    keepAt = setTimeout(keepPages, KEEP_EVERY)
    const [of, shown, before] = [screen, round.shown(), reloads]
    try {
      const all = round.all().map((_, i, all) => on(after(all, shown, i)))
      const lists = await Promise.all(all.map(async (one) => (await aloneOf(one).catch(() => [])).map((address) => ({ one, address }))))
      if (!lists.flat().length) throw new Error('No dashboard can be read.')
      const names = new Set<string>()
      const pages = []
      for (const { one, address } of keptOf(lists, PAGES)) {
        const last = kept.find((other) => other.dashboard === one.dashboard && other.address === address)
        const known = last && Date.now() - last.at < KEEP_FOR ? last : null
        const drawn = known ? known.page : await drawer.page(one, address).catch(({ message }) => say(`"${one.dashboard ?? one.url}" is not kept for when it is alone, ${last ? 'the page before stays' : 'and there is none before'}: ${message}`))
        if (before !== reloads) return
        const page = drawn === undefined ? last?.page : drawn
        if (page === undefined) continue
        if (drawn !== undefined && !known) kept = [...kept.filter((other) => other.dashboard !== one.dashboard || other.address !== address), { dashboard: one.dashboard, address, page, at: Date.now() }].slice(-MOST_KEPT)
        if (of !== screen || shown !== round.shown()) return
        const name = page?.name.toString('hex') ?? ''
        if (page && !names.has(name)) pages.push(page)
        names.add(name)
      }
      if (!names.size) return
      for (let i = 0; i < PAGES; i++) keeper.keep(i + 1, pages[i] ?? null)
    } catch (error) {
      say(`The pages for when it is alone stay as they are: ${(error as Error).message}`)
    }
  }
  const keepSoon = () => {
    clearTimeout(keepAt)
    if (keeper.isOn()) keepAt = setTimeout(keepPages, KEEP_SOON)
  }
  /** `isNewest` says whether nobody looked again since. */
  const partsNow = async (isNewest: () => boolean) => {
    const [contents, seen] = [cover || isTypedOn() ? null : round.page().contents(), picture]
    const marks = contents && seen ? await marksOf(contents) : []
    const now = Date.now()
    const own = keeper.running()
    if (own && isNewest() && !isStillThere(own, marks)) {
      keeper.release()
      update()
    }
    touched = sameTouches(touched, contents && seen ? await touchesOf(contents) : [])
    const touches = touched
    if (!seen || !(marks.length + touches.length)) return null
    const partsWith = (some: typeof marks) => drawer.parts(on(round.shown()), seen, some, touches)
    const parts = await partsWith(marks)
    // An older screen only goes on with its clocks when we are away.
    return !parts?.own || isRight(parts.own, now) || speaks < DRAWS_DIGITS ? parts : partsWith([])
  }
  /** Finds the clocks on the page that is on the glass now. A newer look counts more than one that took long. */
  const readMarks = async () => {
    marksAt = undefined
    const turn = ++looks
    const isNewest = () => turn === looks
    const parts = await partsNow(isNewest).catch(() => null)
    if (!isNewest()) return
    keeper.shows(parts)
    update()
  }
  const lookForMarks = () => { if (keeper.isOn()) marksAt ??= setTimeout(readMarks, MARKS_EVERY) }

  const update = () => {
    clearTimeout(soon)
    if (!picture || !socket || isUntold || (isLooking && !isInTheMiddle(ink))) return
    if (mustFlash && flash()) return say('Cleaned, as someone asked')
    const own = ink.round ? null : keeper.running()
    const bare = own && withoutDigits(glass, own, picture, Date.now())
    if (own && !bare) keeper.release()
    if (left.length && !ink.round) {
      ink = foundAgain(ink, 'same', left)
      left = []
    }
    if (speaks >= SHOWS_GREYS) ink = forgetPhotos(ink, greys)
    const next = plan(ink, bare ?? picture, top().isScrolling() ? 'scrolls' : hand.is === 'dragging' ? 'drags' : null)
    if (next.send.length || !greys || speaks < SHOWS_GREYS) return send(next)
    ink = next.ink
    send(planPhotos(ink, bare ?? picture, greys, isCalm))
  }
  const isCalm = (area: Area) => {
    const now = Date.now()
    const isIn = (one: { area: Area }) => overlap(one.area, area)
    return hand.is === 'up' && now - (lastTouched?.getTime() ?? 0) >= REST && !drawn.some((one) => now - one.at < REST && isIn(one))
      && backs.filter((one) => now - one.at < BACK_COUNTS && isIn(one)).length < MOST_BACK
  }
  /** Keeps in mind what is drawn, for `isCalm`, and looks again when that is over. */
  const remember = ({ ink: { photos }, send }: ReturnType<typeof plan>) => {
    const at = Date.now()
    const changes = send.filter((one) => one.kind === 'area' || (one.kind === 'show' && one.look !== 'grey'))
    if (!changes.length) return
    const isSmall = (photo: Area) => changes.filter((one) => overlap(one, photo)).reduce((sum, { width, height }) => sum + width * height, 0) < photo.width * photo.height / 4
    backs = [...backs.filter((one) => at - one.at < BACK_COUNTS), ...ink.photos.filter((photo) => !photos.includes(photo) && isSmall(photo)).map((area) => ({ area, at }))]
    drawn = [...drawn.filter((one) => at - one.at < REST), ...changes.map((area) => ({ area, at }))]
    lookSoon()
  }
  const lookSoon = () => {
    clearTimeout(resting)
    if (speaks >= SHOWS_GREYS && greys) resting = setTimeout(update, REST)
  }
  const send = (next: ReturnType<typeof plan>) => {
    if (!socket) return
    remember(next)
    if (next.ink.round && !ink.round && !keeper.running()) keeper.shows(null)
    ink = next.ink
    if (next.send.some((one) => one.kind === 'show' && one.look === 'flash')) lastFlash = new Date()
    for (const one of next.send) socket.send(one.kind === 'show' ? showMessage(one) : areaMessage(one))
    if (ink.underWay.length) overdue ??= setTimeout(giveUp, MOST_FOR_DONE)
  }
  /** Returns whether the screen could do it now. */
  const flash = (share?: number) => {
    const next = deepClean(ink, share)
    if (!socket || isLooking || isUntold || !next.send.length) return false
    mustFlash = false
    send(next)
    return true
  }
  const nights = setInterval(() => { if (screen.deepClean !== false && isCleanDue(screen.deepClean, new Date(), lastFlash, lastTouched) && flash()) say('Cleaned for the night') }, MINUTE).unref()
  const stopWaiting = () => {
    clearTimeout(overdue)
    overdue = undefined
  }
  const giveUp = () => {
    say('The screen does not say that it is done')
    socket?.terminate()
  }
  /** Lets hear what a hand did, once for each hand. */
  const letHear = (what: Answer) => {
    hoped = null
    if (isAnswered) return
    isAnswered = true
    speaker.answer(what)
  }
  const isLow = () => { const now = battery.state().battery; return now?.power === 'battery' && now.percent !== null && now.percent < LOW }
  const show = (newest: Picture) => {
    if (hoped && newest !== bare && performance.now() < hoped.until) letHear(hoped.what)
    bare = newest
    const dotted = isTypedOn() || cover || screen.panel.listens !== 'always' ? newest : withDots(screen.panel, newest, round.place())
    const line = cover ? null : round.page().sign?.()
    const lined = line ? withLine(screen.panel, dotted, line) : dotted
    const onGlass = (picture: Picture) => pictureOnGlass(screen.panel, screen.turn, glass, picture)
    picture = onGlass(isLow() && (cover || !round.page().showsStatus()) ? withLowBattery(screen.panel, lined) : lined)
    greys = greysOnGlass(greysIn(newest), onGlass, newest, picture)
    update()
    lookSoon()
    lookForMarks()
  }
  const on = (dashboard: string | null): Screen => ({ ...screen, dashboard })
  const allOf = ({ dashboards }: Screen): readonly (string | null)[] => (dashboards.length ? dashboards : [null])
  const round = openRound<string | null, ReturnType<Open>>({ all: allOf(first), shown: turned.last()?.shown ?? first.dashboard }, (dashboard, show, isAgain) => open(on(dashboard), show, say, isAgain, () => renew(dashboard)), (newest) => {
    below = newest
    if (!cover) show(newest)
  })
  const stopBattery = battery.listen(() => { if (bare) show(bare) })
  /** Something about it is new, so what was drawn of it to keep is old. */
  const renew = (dashboard: string | null) => {
    reloads += 1
    kept = kept.map((one) => (one.dashboard === dashboard ? { ...one, at: 0 } : one))
    if (dashboard === round.shown()) keeper.shows(null)
    if (bare && dashboard === round.shown()) show(bare)
    lookForMarks()
    keepSoon()
  }
  const reload = (dashboard: string | null) => {
    round.reload(dashboard)
    renew(dashboard)
  }
  /** Where a page was sent and may not be yet. Without this two quick presses would be one. `at` is Infinity for its last page. */
  let sent: { page: unknown, at: number, until: number } | null = null
  const turnTo = (at: number) => {
    sent = { page: round.page(), at, until: performance.now() + MOST_FOR_TURN }
    round.page().turnTo(at)
  }
  const pagesNow = () => {
    const pages = round.page().pages()
    return pages.at !== null && sent?.page === round.page() && performance.now() < sent.until ? { ...pages, at: Math.min(sent.at, pages.count - 1) } : pages
  }
  let turnedAt = turned.last()?.at ?? (first.turns && 'every' in first.turns ? Date.now() : 0)
  const goTo = (dashboard: string | null, by: Direction = 1, among = round.all()) => {
    turnedAt = Date.now()
    const isOther = dashboard !== round.shown()
    if (isOther) {
      ear.enough(false)
      if (!cover) move(cut(hand, performance.now()))
      looks += 1
      keeper.shows(null)
    }
    round.go(dashboard, by, among)
    if (screen.turns) turned.keep({ at: turnedAt, shown: round.shown() })
    if (isOther) sent = { page: round.page(), at: by > 0 ? 0 : Infinity, until: performance.now() + MOST_FOR_TURN }
    if (bare && !cover && round.page().sign?.()) show(bare)
    lookForMarks()
    keepSoon()
  }
  /** For the left and right button and a swipe. Whether there was something to turn to. */
  const turn = (by: Direction) => {
    const to = turnFrom(pagesNow(), round.all().length, by)
    if (to === 'next') goTo(after(round.all(), round.shown(), by), by)
    else if (to !== null) turnTo(to)
    return to !== null
  }
  const hope = (what: Answer) => { hoped = { what, until: performance.now() + MOST_FOR_ANSWER } }
  /** The first page of the first dashboard, with nothing over it. A page that shows can do three fingers up itself. */
  const goHome = async (gesture: Gesture | null) => {
    const hadCover = cover !== null
    if (cover) mail.seen(cover.message)
    else if (gesture && await round.page().isOwn(gesture)) return hope('up')
    const [home] = round.all()
    if (hadCover || home !== round.shown() || round.page().pages().at !== 0 || round.page().keysFrom() !== null) letHear('home')
    round.page().leaveKeys()
    showFirst(home)
  }
  /** The first page of this dashboard. */
  const showFirst = (dashboard: string | null) => {
    if (dashboard !== round.shown()) goTo(dashboard)
    else if (pagesNow().at !== 0) turnTo(0)
  }
  const press = (button: string) => {
    const what = screen.buttons[button]
    if (cover && closesMessages(glass, button)) return mail.seen(cover.message)
    if (what?.does === 'scene') return start(what, say)
    if (!what || cover) return
    if (what.does === 'clean') {
      mustFlash = true
      update()
    } else if (what.does === 'dashboard') {
      if (!round.all().includes(what.id)) return say(`The ${button} button shows "${what.id}", but that is not on this screen`)
      showFirst(what.id)
    } else if (what.does !== 'nothing' && !turn(what.does === 'next' ? 1 : -1)) round.page().act({ kind: 'press', which: what.does === 'next' ? 'right' : 'left' })
  }
  const turnWhenDue = (early = 0) => {
    const due = dueNow(screen.turns, round.all(), round.shown(), { turnedAt, touchedAt: lastTouched?.getTime() ?? 0 }, new Date(Date.now() + early))
    if (due !== null) goTo(due)
  }
  const turnings = setInterval(() => { if (socket) turnWhenDue() }, LOOK_FOR_TURN).unref()
  const move = (next: ReturnType<typeof follow>) => {
    clearTimeout(held)
    hand = next.hand
    if (hand.is === 'pending') held = setTimeout(() => move(hold(hand)), hand.since + HOLD - performance.now())
    /** Also what comes after a turn is still about the page that was there. */
    const to = top()
    for (const done of next.acts) {
      const act = actOnPage(screen.panel, screen.turn, done)
      if (act.kind === 'ended') say(`Touch: ${act.became}. At most ${act.most} at once, largest ${act.largest}, ${act.ms} ms`)
      else if (act.kind === 'gesture' && act.direction === 'up' && act.fingers === THREE) void goHome(act)
      else if (!cover && act.kind === 'gesture' && (act.direction === 'left' || act.direction === 'right') && turn(act.direction === 'left' ? 1 : -1)) letHear(act.direction)
      else {
        if (act.kind === 'gesture') hope(act.direction)
        to.act(act)
      }
    }
  }
  const top = () => cover?.page ?? round.page()
  /** Then nothing of the page is for the screen to keep or to draw on. */
  const isTypedOn = () => top().keysFrom() !== null
  /** The page below stays open and hears nothing. */
  const take = (next: Cover | null) => {
    ear.enough(false)
    move(cut(hand, performance.now()))
    cover?.page.close()
    cover = next
    looks += 1
    keeper.shows(null)
    if (!next) show(below ?? blank(screen.panel))
  }
  const coverWith = (message: Message | null) => {
    if ((coming ?? cover)?.message === message?.id) return
    coming?.page.close()
    coming = null
    if (!message) return cover && take(null)
    if (cover?.message === message.id) return
    const next: Cover = { message: message.id, page: openCover(screen, message.id, (newest) => {
      if (coming === next && !newest.equals(blank(screen.panel))) {
        coming = null
        take(next)
      }
      if (cover === next) show(newest)
    }, (text) => say(`Message: ${text}`)) }
    coming = next
  }
  const stopMail = mail.listen(() => coverWith(mail.covering()))
  const isOnKey = ({ x, y }: Finger) => {
    const at = actOnPage(screen.panel, screen.turn, { kind: 'mouse', phase: 'down', x, y })
    return at.kind === 'mouse' && at.y >= (top().keysFrom() ?? Infinity)
  }
  /** `isGlass` when these are really fingers. Only then may the microphone go on. */
  const touch = (fingers: readonly Finger[], isGlass = false) => {
    if (glass.touch === 'none') return
    if (hand.is === 'up' && fingers.length) [isAnswered, hoped] = [false, null]
    const now = typed(glass, typing, fingers, isOnKey)
    typing = now.typing
    lookSoon()
    if (now.isTyping && isGlass) ear.touched()
    const { hand: next, acts } = follow(hand, now.fingers, performance.now())
    move({ hand: next, acts: now.isTyping ? acts.filter(({ kind }) => kind !== 'ended') : acts })
    if (screen.pinch) lookForPinch(fingers)
  }
  const lookForPinch = (fingers: readonly Finger[]) => {
    const seen = followPinch(glass, pinch, fingers, performance.now())
    pinch = seen.pinch
    if (seen.said) say(seen.said)
    if (!seen.isPinch) return
    move(spend(hand, 'pinch'))
    void goHome(null)
  }
  const loseHand = () => {
    typing = noTyping
    pinch = null
    move(letGo(hand, performance.now()))
  }

  const ask = (from: WebSocket, strip: Area) => new Promise<ReadBack | null>((resolve) => {
    answer = resolve
    setTimeout(resolve, MOST_FOR_STRIP, null)
    from.send(readBackMessage(strip))
  })
  /** Reads the whole page back from the display chip. Nothing new is sent meanwhile, so it can be compared. */
  const look = async () => {
    const from = socket
    if (!from) throw new Error('The screen is offline.')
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
        if (from !== socket) throw new Error('The screen went offline.')
        if (read?.y !== strip.y || read.pixels.length !== strip.width / 8 * strip.height) throw new Error('The screen does not answer.')
        chip = paste(glass, chip, strip, read.pixels)
      }
      const different = countDifferent(boxesOnly(chip, ink.standing), ink.standing)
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
    ear,
    every: screen.every,
    turn: screen.turn,
    mac: screen.mac,
    battery,
    ring: (sound: Sound, isUrgent: boolean) => speaker.ring(sound, isUrgent),
    /** Something that only its page knows. */
    did: letHear,
    sounds: { choose: speaker.choose, play: speaker.play },
    /** Its timers are others now. */
    timers: alarm.look,
    page: () => round.page().contents(),
    reload,
    /** Takes another name or other dashboards. What is shown stays, unless it is gone or `dashboard` `isChosen` now. */
    become: ({ name, dashboard, dashboards, turns, url, home, click, tooWarm, deepClean, pinch: hasPinch, buttons }: Screen, isChosen: boolean) => {
      const before = screen
      screen = { ...screen, name, dashboard, dashboards, turns, url, home, click, tooWarm, deepClean, pinch: hasPinch, buttons }
      speaker.become(click)
      alarm.look()
      air.correct(tooWarm)
      const all = allOf(screen)
      const shown = round.shown()
      kept = kept.filter((one) => all.includes(one.dashboard))
      if (JSON.stringify(turns) !== JSON.stringify(before.turns) && turns && 'every' in turns) {
        turnedAt = Date.now()
        turned.keep({ at: turnedAt, shown })
      }
      if (isChosen || !all.includes(shown)) goTo(dashboard, 1, all)
      else if (dashboards.join() !== before.dashboards.join()) {
        round.go(shown, 1, all)
        keepSoon()
      }
      if (bare && !cover && shown === round.shown()) show(bare)
      if (url !== before.url || home !== before.home) reload(null)
    },
    /** For the manager, so without the key. */
    state: () => ({ id: screen.id, name: screen.name, model: screen.model, dashboard: round.shown(), dashboards: screen.dashboards, turns: screen.turns, hasUrl: screen.url !== null, panel: shapeOf(screen.panel), turn: screen.turn, every: screen.panel.listens === 'sometimes' ? screen.every : null, troubles: Object.fromEntries(round.opened().flatMap(([name, { trouble }]) => (trouble?.() ? [[name, trouble()!]] : []))), isOnline: socket !== null, since, lastSeen, lastStatus, bars: socket && lastStatus ? barsOf(null, lastStatus.wifi) : null, network, charger, ...updates.state(), ...battery.state(), air: air.state(), click: screen.click, tooWarm: screen.tooWarm, deepClean: screen.deepClean, touch: screen.panel.touch !== 'none', pinch: screen.pinch, buttons: screen.buttons }),
    /** Offers a new version. The screen then asks for it part by part. */
    update: (release: Release) => {
      const offer = updates.start(release)
      socket?.send(offer)
    },
    sent: () => (picture ? boxesOnly(ink.standing, picture) : ink.standing),
    flash,
    /** As the green button does: now, or as soon as the screen can. */
    clean: () => {
      if (lastFlash && Date.now() - lastFlash.getTime() < CLEAN_EVERY) return
      mustFlash = true
      update()
    },
    look,
    touch: (fingers: readonly Finger[]) => touch(fingers),
    /** A short press on a screen that only has a browser. */
    press: async ({ x, y }: { x: number, y: number }) => {
      lastTouched = new Date()
      touch([{ id: 0, x, y, size: 20 }])
      await wait(PRESS)
      touch([])
    },
    /** What the page looks like when it is asked, not when it last told us. */
    now: async () => {
      const image = await top().contents()?.capturePage()
      if (!image) throw new Error('The page is not open.')
      const { size, bits, pixels } = inShades(screen.panel, 0, image.toBitmap())
      return png(size, pixels, bits)
    },
    close: () => {
      for (const timer of [held, soon, resting, overdue, keepAt, marksAt, nights, tellings, turnings]) clearTimeout(timer)
      stopMail()
      stopBattery()
      speaker.stop()
      ear.stop()
      alarm.stop()
      keeper.stop()
      coming?.page.close()
      cover?.page.close()
      round.close()
      const last = socket
      socket = null
      last?.close()
      if (last) diary.gone()
    },
    /** Null while there is no page, or while it is still loading. What hangs for ever does not count for ever. */
    capture: async () => {
      turnWhenDue(NEARLY)
      const { contents: contentsOf, isFresh } = top()
      const contents = contentsOf()
      if (coming || !contents || (isFresh() && contents.isLoading())) return null
      return { colours: (await contents.capturePage()).toBitmap(), isFresh: isFresh() }
    },
    /** Goes on from the last picture when the screen was only gone for a while. */
    connect: (newest: WebSocket, nonce: Buffer, hello: Hello) => {
      keeper.stop()
      isKnown = session !== 0 && hello.session === session
      speaks = hello.speaks
      isUntold = speaks >= TELLS_GLASS
      socket?.close(REPLACED)
      stopWaiting()
      answer(null)
      loseHand()
      session = isKnown ? session : randomInt(1, 2 ** 32)
      ink = isKnown ? resume(ink) : newInk(glass)
      socket = newest
      lastSeen = new Date()
      diary.here()
      if (!isKnown || !since) since = lastSeen
      say(`Screen ${isKnown ? 'is back' : 'connected'}, firmware ${JSON.stringify(hello.firmware)}`)
      updates.connect(hello)
      newest.send(welcome(session, screen.key, nonce, hello.nonce))
      if (speaks >= SKIPS_UNKNOWN) {
        newest.send(hangsMessage(screen.turn))
        speaker.start((message) => newest.send(message))
      } else speaker.stop()
      ear.start((message) => newest.send(message), voiceKey(screen.key, nonce, hello.nonce))
      update()
    },
    disconnect: (old: WebSocket) => {
      if (old !== socket) return
      socket = null
      diary.gone()
      updates.disconnect()
      speaker.stop()
      ear.stop()
      keeper.stop()
      stopWaiting()
      answer(null)
      loseHand()
      say('Screen is gone')
    },
    hear: (from: WebSocket, said: Said) => {
      if (from !== socket) return
      lastSeen = new Date()
      diary.here()
      if (said.kind === 'touch' || said.kind === 'button') lastTouched = lastSeen
      if (said.kind === 'glass' && isUntold) {
        isUntold = false
        if (said.below !== 'white') ink = foundAgain(ink, said.below === 'page' ? keeper.find(said.name) : isKnown ? 'same' : null, said.drew)
        const found = said.below === 'page' ? kept.find(({ page }) => page?.name.equals(said.name)) : undefined
        if (found && found.dashboard !== round.shown() && round.all().includes(found.dashboard)) {
          // What it keeps is as on the glass, so of a turned page there is no picture to draw our own lines on.
          const last = found.page?.picture ?? null
          below = screen.turn ? null : last ?? below
          if (!cover) {
            bare = below
            picture = last ?? below ?? picture
            greys = null
          }
          goTo(found.dashboard)
        }
        if (said.below === 'page' || said.drew.length) say(`It went on alone, with ${said.below === 'page' ? 'a page that it kept' : 'the page that it had'}`)
        if (said.canStore) {
          keeper.start((message) => from.send(message), speaks)
          keepSoon()
          lookForMarks()
        }
        update()
      }
      keeper.hear(said)
      if (said.kind === 'clock') {
        drift = followClock(drift, said, lastSeen.getTime())
        say(wordsOf(drift, said.celsius))
      }
      const next = updates.hear(said)
      if (next) from.send(next)
      if (said.kind === 'done') {
        ink = finish(ink, said.number)
        stopWaiting()
        clearTimeout(soon)
        soon = setTimeout(update, ink.round ? 0 : TOGETHER)
      }
      if (said.kind === 'touch') touch(said.fingers, true)
      if (said.kind === 'read') answer(said)
      if (said.kind === 'ears') ear.hasMicrophone()
      if (said.kind === 'sound') ear.hear(said)
      if (said.kind === 'button') press(said.which)
      if (said.kind === 'wifi') network = said.name
      if (said.kind === 'status') {
        const { kind, ...status } = said
        lastStatus = status
        diary.wifi(said.wifi)
        say(`Up ${said.uptime} s, free ${said.free}, lowest ${said.lowestFree}, Wi-Fi ${said.wifi} dBm`)
      }
      if (said.kind === 'air') air.hear(said)
      if (said.kind === 'charger') {
        const { kind: _, ...kept } = said
        charger = { ...kept, at: lastSeen }
        battery.limitTo(said.limit)
        say(`Charger: ends at ${said.limit.toFixed(3)} V, ${{ right: 'had that', written: 'did not have that and has it now', off: 'DID NOT TAKE THAT, so it does not charge' }[said.outcome]}. Found ${said.found}, now ${said.now}`)
      }
      if (said.kind === 'battery') {
        battery.hear({ power: said.power, volts: said.volts })
        say(`Power: ${said.power}${said.volts === null ? '' : `, ${said.volts.toFixed(3)} V`}`)
      }
    },
  }
}

type Opened = ReturnType<typeof openScreen>
/** With what only the versions of its dashboard know. */
export type OpenScreen = Omit<Opened, 'state'> & { state: () => ReturnType<Opened['state']> & { olderVersion: string | null } }

const meet = (socket: WebSocket, screens: readonly OpenScreen[], proved: () => void) => {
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
    proved()
    known.connect(socket, nonce, said)
  })
  socket.send(challenge(nonce))
}

/** `file` is where the settings came from. The dashboards are in a folder next to it. `restart` ends the program where something starts it again. */
export const serve = async ({ port, isNew, asksForVersions, screens, pretend, messages, sensors, things, rights, mail, links }: Settings, file: string, restart: (() => void) | null = null) => {
  /** What the manager can change while pages are open. */
  let owned: Owned = { things, rights, mail, links }
  const everyScreen = pretend ? [...screens, pretend] : screens
  const waitsFor = ({ id, panel, every }: Screen) => ({ id, extra: panel.listens === 'always' ? 0 : every * 60_000 })
  const desk = openDesk(everyScreen.map(waitsFor), (text) => log('messages', text), ({ sound, level, screens }) => {
    for (const screen of all) if (sound && screens.includes(screen.id)) screen.ring(sound, level === 'now')
  })
  /** All screens that are open now. The same list for everybody, because screens come and go. */
  const all: OpenScreen[] = []
  const airs = new Map(everyScreen.map(({ id, tooWarm }) => [id, openSniffer(tooWarm)]))
  const senders = messages.apps.map(({ name, key, answer }) => ({ key, sender: webSender(name, answer) }))
  for (const name of new Set([...messages.from, ...sensors])) if (!things.connections.has(name)) log('server', `There is no connection "${name}".`)
  const keepInTurn = oneAtATime()
  const keptIn = (path: string) => {
    try {
      return secretIn(path)
    } catch {
      return null
    }
  }
  const keep = (path: string, value: unknown) => keepInTurn(() => replace(path, JSON.stringify(value), 0o600))
  secrets = () => [
    ...[...owned.things.connections].flatMap(([name, { access }]) => [access && keptIn(access), keptIn(keptFileOf(file, name))]).flatMap(keysIn),
    ...[...messages.apps, ...all].map(({ key }) => key.toString('hex')),
  ]
  const histories = openHistories(keptIn(historyFileOf(file)), (all) => keep(historyFileOf(file), all))
  setInterval(() => { histories.beat().catch(({ message }) => log('server', `What screens can look back at is not kept: ${message}`)) }, MINUTE).unref()
  const meterFor = (id: string) => {
    const meter = openMeter(histories.of(id).level())
    meter.listen(histories.of(id).battery)
    return meter
  }
  const batteries = new Map(everyScreen.map(({ id }) => [id, meterFor(id)]))
  /** Changes when a screen comes or goes while the server runs. */
  let atHome: readonly { id: string, name: string }[] = everyScreen.map(({ id, name }) => ({ id, name }))
  const signInFor = (name: string): SignIn => ({
    screens: atHome,
    kept: keptIn(keptFileOf(file, name)),
    keep: (value) => keep(keptFileOf(file, name), value),
  })
  const postFor = (name: string): Post => ({
    ...signInFor(name),
    send: (input, sender) => { desk.send({ name, ...sender }, input) },
    withdraw: (tag, phone) => desk.withdraw({ name, phone }, tag),
  })
  const startedAt = new Date()
  const speech = openSpeech(speechFolderOf(file))
  /** One that is away for a moment is not away for a home. */
  const sensed: Senses['read'] = (id) => {
    const screen = all.find((one) => one.id === id)
    if (!screen) return null
    const { isOnline, lastSeen, battery, air } = screen.state()
    const isBriefly = !isOnline && Date.now() - +(lastSeen ?? startedAt) < MINUTE
    return isBriefly ? null : { isOnline, air, percent: battery?.percent ?? null }
  }
  const screensFor = (name: string): Screens => ({
    folder: folderOf(file, name),
    ...(messages.from.includes(name) && { post: postFor(name) }),
    ...(sensors.includes(name) && { senses: { ...signInFor(name), screens: atHome.filter(({ id }) => id !== pretend?.id), read: sensed } }),
  })
  const home = openThings(things, log, screensFor)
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
  const scenes = openScenes(actions, apps)
  /** Whoever pressed the button looks at the screen, so that says it when a home does not do it. Of what is gone the app tells. */
  const startOn = (id: string) => (scene: Scene, say: (text: string) => void) => {
    scenes.start(scene).then((isStarted) => { if (isStarted) say(`Started "${scene.id}"`) }).catch((error: Error) => {
      const { message } = error
      say(`"${scene.id}" did not start: ${message}`)
      if (!(error instanceof Gone)) desk.send(ownSender, { title: `${scene.name.slice(0, 80)} did not start`, text: message.slice(0, 500), level: 'now', tag: 'scene', screens: [id] })
    }).catch(({ message }) => say(message))
  }
  const store = openStore(resolve(dirname(file), 'dashboards'))
  const grants = openGrants(`${file}.granted`, (granted) => keep(`${file}.granted`, granted))
  const nameds = () => withIds([...owned.things.connections].map(([name, one]) => ({ name, ...one })))
  const idFor = (dashboard: string, app: string) => idIn(owned.links[dashboard], app, nameds())
  /** What a page may do in apps. With something from others in it that is only what the person said yes to, and never a lock. */
  const aplatFor = async (id: string, from: Pick<Store, 'file'>, version: string | null, dashboard: Pick<Dashboard, 'uses' | 'choices'>, how: How, say: (text: string) => void = () => {}) => {
    const actions = linked(rehearsals.open(how), (app) => idFor(id, app))
    const { uses } = dashboard
    const isStranger = sharing.has(id)
    if (!isStranger && !grants.isFromOthers(id, version)) return { uses, actions }
    const chosen = idsOf(startsIn(dashboard, (await from.file(id, CHOSEN))?.bytes.toString() ?? null))
    if (isStranger) return { uses, actions: guarded(actions, chosen) }
    const [may, starts] = [grants.of(id, uses, version), grants.startsOf(id, chosen, version)]
    const waiting = [[uses, may], [chosen, starts]].flatMap(([all, given]) => Object.entries(all).flatMap(([app, names]) => names.filter((name) => !given[app]?.includes(name)).map((name) => `${name} of ${app}`)))
    if (waiting.length || grants.waits(id, version)) say(`"${id}" has something from others in it, and waits for the yes of the person${waiting.length ? ` to use: ${waiting.join(', ')}` : ''}. That is at http://127.0.0.1:${port}/shared/${id}`)
    return { uses: may, actions: guarded(actions, starts) }
  }
  /** No page of a dashboard opens before it is sure which ones have something from others in them. */
  const settled = (async () => {
    await store.ready
    await grants.settle(store.newest)
    for (const { id } of await store.list()) if (!grants.isKnown(id) && await store.hasOthers(id)) await grants.mark(id)
  })()
  settled.catch(({ message }) => log('server', `Dashboards cannot be shown: ${message}`))
  /** With a version it is what that one gets, else the newest. */
  const connected = (dashboard: string, needs: Parameters<typeof connect>[0], version: string | null = null) => {
    const all = nameds()
    const isTaken = ({ from }: { from: string }) => mayTake(owned.links[dashboard], from, all)
    return connect(grants.needsOf(dashboard, needs, version), owned.rights.get(dashboard) ?? new Map(), new Map([...owned.things.allowed].filter(([, one]) => isTaken(one))), home.found().filter(isTaken))
  }
  /** The things for its page. */
  const homeFor = (dashboard: string, needs: Parameters<typeof connect>[0], version: string | null = null) => home.only(() => connected(dashboard, needs, version).allowed, manyIn(grants.needsOf(dashboard, needs, version)))
  /** What a page may know of its screen, and of the connections that it uses. */
  const statusOf = (id: string, of: string, uses: readonly string[], allowedNow: () => Allowed) => {
    const screen = () => all.find((one) => one.id === id)
    return openStatus(
      () => { const { since = null, lastStatus = null, network = null } = screen()?.state() ?? {}; return { since, wifi: lastStatus?.wifi ?? null, network } },
      () => {
        const things = [...allowedNow()]
        return nameds().map(({ id, name, title }) => ({ id, name, title, things: things.filter(([, { from }]) => from === name).map(([thing]) => thing) }))
          .filter(({ id: own, things }) => things.length || uses.some((app) => idFor(of, app) === own))
      },
      home.stateOf, () => screen()?.clean(),
    )
  }
  const pockets = openPockets(keptIn(pocketsFileOf(file)), (all) => keep(pocketsFileOf(file), all))
  const endsOf = ({ id, dashboards }: Screen) => dashboards.flatMap((dashboard) => pockets.of(id, TIMERS).kept(dashboard) as readonly number[] | null ?? [])
  const turnedOf = ({ id, turns, dashboards }: Screen): Turned => ({
    last: () => {
      const told = v.safeParse(TURNED, pockets.of(id, SCHEDULE).kept('last'))
      return turns && told.success && dashboards.includes(told.output.shown) ? told.output : null
    },
    keep: (now) => { pockets.of(id, SCHEDULE).keep('last', now).catch(({ message }) => log(id, `When it turned is not kept: ${message}`)) },
  })
  const ringOn = (id: string, dashboard: string) => (ends: readonly number[]) => {
    const isKept = pockets.of(id, TIMERS).keep(dashboard, ends.length ? ends : null)
    all.find((one) => one.id === id)?.timers()
    return isKept
  }
  const openLive = (screen: Screen, show: (picture: Picture) => void, say: (text: string) => void, isAgain: boolean, judge?: Judge) => openPage({ ...screen, url: addressOf(screen, port), ear: () => all.find(({ id }) => id === screen.id)?.ear, did: (what) => all.find(({ id }) => id === screen.id)?.did(what) }, show, say, async () => {
    const noMail = desk.of(screen.id, () => [])
    const battery = batteries.get(screen.id)!
    const air = airs.get(screen.id)!
    if (!screen.dashboard) return screen.home ? { home, mail: noMail, battery, air, status: noStatus, aplat: null } : null
    try {
      await settled
      const shown = store.on(screen.id)
      const { needs, messages, uses, choices } = await shown.read(screen.dashboard)
      const version = await store.versionOn(screen.dashboard, screen.id)
      const now = () => connected(screen.dashboard!, needs, version)
      for (const { name, problem } of now().needs) if (problem) say(`"${name}" of "${screen.dashboard}": ${problem}`)
      const mayNow = () => messages.filter((what) => !grants.waits(screen.dashboard!, version) && owned.mail.get(screen.dashboard!)?.includes(what))
      if (mayNow().length < messages.length) say(`"${screen.dashboard}" waits for you to allow what it asks to do with messages.`)
      return { home: homeFor(screen.dashboard, needs, version), mail: desk.of(screen.id, mayNow), battery, air, status: statusOf(screen.id, screen.dashboard, Object.keys(uses), () => now().allowed), needs: Object.keys(needs).filter((name) => !needs[name].optional), aplat: { ...await aplatFor(screen.dashboard, shown, version, { uses, choices }, { way: 'live' }, say), pocket: pockets.of(screen.id, screen.dashboard), ring: ringOn(screen.id, screen.dashboard), history: () => histories.of(screen.id).read() } }
    } catch (error) {
      say((error as Error).message)
      return { home: home.only(() => new Map()), mail: noMail, battery, air, status: noStatus, aplat: null }
    }
  }, isAgain, undefined, judge)
  const open: Open = (screen, show, say, isAgain, changed) => (!screen.dashboard ? openLive(screen, show, say, isAgain)
    : openGuarded({ dashboard: screen.dashboard, screen: screen.id, versions: store, say, changed, open: (judge) => openLive(screen, show, say, isAgain, judge) }))
  const openCover: OpenCover = ({ id, panel }, message, show, say) =>
    openPage({ id, panel, dashboard: COVER, url: `http://${hostOf(COVER)}:${port}/${message}?shades=${panel.shades}` }, show, say, async () => null)
  /** With an error that the page of the screen has too, a page is still worth keeping. */
  const isInTrouble = ({ id, dashboard }: Screen) => !!dashboard && !!all.find((one) => one.id === id)?.state().troubles[dashboard]
  /** What a screen would show, where nothing that the page does has an effect. Messages and the battery would soon be wrong there. */
  const drawer = openDrawer((screen, address, changed, broke) => openPage({ ...screen, id: `${KEPT}${screen.id}`, url: new URL(address, addressOf(screen, port)).href }, changed, (text) => log(screen.id, `Page to keep: ${text}`), async () => {
    const nothing = { mail: desk.of(LOOK, () => []), battery: openMeter(), air: openSniffer(), status: noStatus }
    const still = (home: Home) => ({ ...home, act: async () => null })
    if (!screen.dashboard) return screen.home ? { ...nothing, home: still(home), aplat: null } : null
    await settled
    const shown = store.on(screen.id)
    const { needs, uses, choices } = await shown.read(screen.dashboard)
    const version = await store.versionOn(screen.dashboard, screen.id)
    return { ...nothing, home: still(homeFor(screen.dashboard, needs, version)), aplat: { ...await aplatFor(screen.dashboard, shown, version, { uses, choices }, { way: 'look' }), pocket: pockets.copy(screen.id, screen.dashboard), ring: noRing, history: noHistory } }
  }, false, undefined, screen.dashboard ? judgeOnce(() => !isInTrouble(screen), broke) : undefined))
  const aloneOf = async ({ id, dashboard }: Screen) => (dashboard ? (await store.on(id).read(dashboard)).alone : [''])
  const used = keptIn(usedFileOf(file))
  const knocker = openKnocker()
  const reach = openReach({ port, fixed: process.env.APLAT_ADDRESS, own: ownNumbers, isContainer, isApp, numbersOf, knock: knocker.knock })
  const pictures = openPictures([], log, { all: listOf(v.string(), used), keep: (all) => keep(usedFileOf(file), all) })
  /** A screen that fetches is away when it missed two pictures. */
  const stateOf = ({ id, every, state }: Opened) => {
    const seen = pictures.seen(id)
    const now = state()
    const more = { olderVersion: now.dashboard && store.keptOn(now.dashboard, id) }
    return seen ? { ...now, ...more, lastSeen: seen.at, isOnline: Date.now() - seen.at.getTime() < every * 2.5 * 60_000 } : { ...now, ...more }
  }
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
    if (!batteries.has(screen.id)) batteries.set(screen.id, meterFor(screen.id))
    if (!airs.has(screen.id)) airs.set(screen.id, openSniffer(screen.tooWarm))
    desk.meet(waitsFor(screen))
    const opened = openScreen(screen, open, desk.of(screen.id), batteries.get(screen.id)!, airs.get(screen.id)!, histories.of(screen.id), openCover, drawer, aloneOf, endsOf, speech, startOn(screen.id), turnedOf(screen))
    all.splice(at < 0 ? all.length : at, 0, { ...opened, state: () => stateOf(opened) })
    if (screen.panel.listens === 'sometimes' && screen.id !== pretend?.id) pictures.put(opened)
  }
  everyScreen.forEach(put)
  /** A home makes a device for each screen when its connection opens. */
  const tellHomes = () => {
    const next = all.map((one) => ({ id: one.id, name: one.state().name }))
    if (next.map(({ id }) => id).join() === atHome.map(({ id }) => id).join()) return
    atHome = next
    for (const name of new Set([...messages.from, ...sensors])) if (owned.things.connections.has(name)) home.become(owned.things, name)
  }
  /** For everybody who writes dashboards: what comes from others stays marked. */
  const written = markedStore(store, grants, () => sharing.strangers())
  let demos: ReadonlyMap<string, { panel: ReturnType<typeof factsOf>, state?: State, answers?: object, at?: string }> = new Map()
  /** What is at an address of ours: the newest version, an older one, that of a screen, an example, or something from someone else that nobody said yes to. */
  const sourceOf = (id: string, on: string | undefined): Pick<Store, 'read' | 'file'> => {
    if (!on) return sharing.has(id) ? sharing : store
    if (on === EXAMPLE) return examples
    return isVersion(on) ? store.at(on) : store.on(on)
  }
  /** In Demo a page gets nothing of this home and no bridge to us: all that it has is in the page itself, which an address of its own puts there. */
  const openInDemo = (slot: string, what: string, panel: Panel, { state, answers, at }: Tried, changed: () => void, hear: (error: string) => void) => {
    const start = `${DEMO}${randomBytes(6).toString('hex')}`
    demos = new Map([...demos, [start, { panel: factsOf('Demo', panel), state, answers, at }]])
    const page = openPage({ id: slot, name: 'Demo', panel, dashboard: what.split('.').at(-1)!, url: `http://${start}.${what}.localhost:${port}/` }, changed, (text) => log('look', `${what} in Demo: ${text}`), async () => null, false, hear)
    return { ...page, trial: () => null, close: () => {
      demos = new Map([...demos].filter(([one]) => one !== start))
      page.close()
    } }
  }
  /** A page that is on no screen. `what` is the start of its address. Only with `live` it can change something at home. */
  const openUnseen = (slot: string, what: string, panel: Panel, how: Tried, changed: () => void, hear: (error: string) => void = () => {}) => {
    const [id, on] = what.split('.').reverse()
    const from = sourceOf(id, on)
    if (on === EXAMPLE || (!on && sharing.has(id)) || how.way === 'made-up') return openInDemo(slot, what, panel, how, changed, hear)
    const way = how.way ?? 'look'
    let trial: Trial | null = null
    const page = openPage({ id: slot, name: 'Look', panel, dashboard: id, url: `http://${what}.localhost:${port}/` }, changed, (text) => log('look', `${what}: ${text}`), async () => {
      try {
        await settled
        const { needs, uses, choices } = await from.read(id)
        const version = isVersion(on) ? on : await store.versionOn(id, null)
        const aplat = await aplatFor(id, from, version, { uses, choices }, { way }, hear)
        trial = aplat.actions
        const seen = homeFor(id, needs, version)
        return { home: way === 'live' ? seen : { ...seen, act: async () => null }, mail: desk.of(LOOK, () => []), battery: openMeter(), air: openSniffer(), status: noStatus, aplat: { ...aplat, pocket: openTrial(), ring: noRing, history: noHistory } }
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
  const drawings = openDrawings({ look: openLook((what, panel, wish, changed, hear) => openUnseen('_draw', what, panel, wish, changed, hear)), folder: `${file}.pictures`, newest: (id) => store.versionOn(id, null) })
  const previews = openPreviews((slot, what, panel, how, changed) => openUnseen(slot, what, panel, how, changed), drawings.become)
  const work = openWork({ nameOf: { screen: (id) => all.find((one) => one.id === id)?.state().name ?? id, app: (id) => catalog.find((one) => one.id === id)?.name ?? id } })
  const newest = openNewest({ own: ownVersion(), asks: asksForVersions, isOwned: () => !door.isFree() })
  const manage = openManager({
    file, store: written, screens: all, connected, home, actions, scenes, work, previews, rehearsals, whence: (...one) => sharing.whence(...one), waits: (id, version) => grants.waits(id, version), saveCopy: (from, to, save) => (grants.isFromOthers(from) ? grants.giveWith(to, null, grants.keepFor(from, null), [], save) : save()), lookForUpdates: () => sharing.lookForUpdates(),
    put: (screen) => { put(screen); tellHomes() },
    take: (id) => {
      take(id)
      for (const known of [batteries, airs]) known.delete(id)
      tellHomes()
      for (const kept of [pockets, histories]) kept.forget(id).catch(({ message }) => log(id, `What was kept of it is not deleted: ${message}`))
    },
    installer: async () => (ownVersion() ? PUBLIC_INSTALLER : await readInstaller('/', file) ? `http://${hostOf(INSTALLER)}:${port}/` : null),
    near: () => ({ strangers: pictures.strangers() }),
    reach: reach.tell,
    newest,
    invite: pictures.invite,
    owned: () => owned,
    own: (next, changed) => {
      owned = next
      drawings.forget().catch(({ message }) => log('server', `Old pictures of dashboards stay: ${message}`))
      home.become(next.things, changed)
      rehearsals.forget((name) => name === changed || !next.things.connections.has(name))
      actions.refresh()
      desk.tell()
    },
  })
  /** `command` is like `POST dashboards`. */
  const asInApp = async (command: string, given?: object) => {
    const [method, path] = command.split(' ')
    const { code, body } = await manage(method, `/api/${path}`, given ? JSON.stringify(given) : '')
    if (code !== 200) throw new Error((body as { problem: string }).problem)
    return body
  }
  const show = (screen: string, dashboard: string) => asInApp(`POST screens/${screen}`, { dashboard })
  const glassOf = (id: string) => { const { glass, sent } = all.find((one) => one.id === id)!; return png(glass, sent()) }
  const publicHosts = new Set(catalog.flatMap(({ address }) => (URL.canParse(address) ? [new URL(address).hostname] : [])))
  const sharing: Sharing = openSharing({
    store, look, actions, grants, count: home.count, mayAsk: newest.mayAsk,
    secrets: () => [...owned.things.connections.values()].flatMap(({ access }) => secretsIn(access && keptIn(access), (host) => publicHosts.has(host))),
    shownOn: (dashboard) => all.filter((screen) => screen.state().dashboards.includes(dashboard)).map(({ id }) => id),
    given: (dashboard) => { for (const screen of all) if (screen.state().dashboards.includes(dashboard)) screen.reload(dashboard) },
    hasRights: (dashboard) => owned.rights.has(dashboard) || owned.mail.has(dashboard),
  })
  const tools = toolsFrom({ ...openTools({ store: written, screens: all, actions, rehearse: rehearsals.open, look, show, glassOf, app: asInApp }), ...shareTools(sharing, `http://127.0.0.1:${port}`, async (id) => (await store.open(id)).version) })
  const answerAgent = openMcp(work.watched(tools), INSTRUCTIONS, work.meet)
  const report = async () => reportOf({
    now: new Date(), startedAt, aplat: ownVersion(), isContainer, memory: process.memoryUsage().rss, lines: lately(),
    screens: all.map(({ state }) => { const { lastStatus, ...now } = state(); return { ...now, wifi: lastStatus?.wifi ?? null } }), dashboards: await store.list(),
    connections: [...owned.things.connections].map(([name, { source }]) => ({ kind: source.kind, state: home.stateOf(name).state })),
  })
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
      return { code: 200, body: { id: desk.send(known.sender, readIn(body)) } }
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
  /** One that is somewhere in the home and shows changes at once. */
  const isLive = ({ id, panel }: OpenScreen) => id !== pretend?.id && panel.listens === 'always'
  const ownSender = { name: 'Aplat', picture: async () => { throw new Error('There is none.') }, seen: async () => {} }
  const hideCode = () => desk.withdraw(ownSender, 'code')
  const codeScreens = () => all.filter((one) => isLive(one) && one.state().isOnline)
  const door = openDoor({
    screens: () => codeScreens().map((one) => one.state().name),
    removed: (id) => computers.remove(id),
    kept: keptIn(devicesFileOf(file)),
    keep: (all) => keep(devicesFileOf(file), all),
    // Anybody at home could be faster than who added it in Home Assistant.
    isNew: isNew && !isApp,
    begun: manage.begun,
    owned: (name) => log('server', `The first browser has this Aplat now: ${name}`),
    tell: (code) => {
      hideCode()
      if (!code) return log('server', 'A new browser can open Aplat now')
      log('server', `Somebody wants to open Aplat in a new browser. The code is ${code}`, { isKept: false })
      const live = codeScreens()
      if (!live.length) return
      desk.send(ownSender, { title: code, text: 'The code for a new device. Did you not ask? Then do nothing.', level: 'now', tag: 'code', screens: live.map(({ id }) => id) })
      setTimeout(hideCode, CODE_SHOWS).unref()
    },
  })
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 9 + 32768 })
  /** Without anything that was chosen for it, because what stands in a folder on another computer nobody here said yes to. */
  const computers = openComputers(({ needs, uses }) => ({
    home: homeFor(MAKING, needs), mail: desk.of(LOOK, () => []), battery: openMeter(), air: openSniffer(), status: { ...statusOf(MAKING, MAKING, Object.keys(uses), () => connected(MAKING, needs).allowed), clean: () => {} },
    aplat: { uses, actions: guarded(rehearsals.open({ way: 'live' }), {}, 'A page in aplat dev'), pocket: openTrial(), ring: noRing, history: noHistory },
  }))
  const computerSockets = new WebSocketServer({ noServer: true, maxPayload: MOST_FROM_COMPUTER })

  const server = createServer(async (request, response) => {
    const isIn = isThroughHome(request)
    const answer = (code: number, type: string, body: string | Buffer, more = {}) =>
      response.writeHead(code, { 'content-type': type, 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store', 'x-frame-options': isIn ? 'SAMEORIGIN' : 'DENY', ...more }).end(body)
    const { origin, host, 'sec-fetch-site': site } = request.headers
    // With https there is a proxy in front, that speaks http to us.
    const isFromOtherPage = ![undefined, `http://${host}`, `https://${host}`].includes(origin) || ![undefined, 'none', 'same-origin'].includes(site as string | undefined)
    const [, id, what] = request.url?.match(/^\/screens\/([^/]+)\/([^/]+)$/) ?? []
    const screen = all.find((one) => one.id === id)
    const route = `${request.method} ${screen ? what : request.url}`
    const name = host?.split('.localhost:')[0] ?? ''
    const demo = demos.get(name.split('.')[0])
    const [dashboard, on, ...rest] = name.split('.').slice(demo ? 1 : 0).reverse()
    try {
      if (isDashboard(dashboard) && !rest.length && isLocal(request, port, [hostOf(name)])) {
        const isRefused = isFromOtherPage || request.method !== 'GET' || request.headers['service-worker'] !== undefined
        const path = decodeURIComponent(new URL(request.url!, 'http://localhost').pathname).slice(1)
        const from = sourceOf(dashboard, on)
        const choices = async () => {
          const [{ choices }, file] = [await from.read(dashboard), await from.file(dashboard, path)]
          const chosen = choicesFor(choices, file?.bytes.toString() ?? null)
          return { type: 'application/json', bytes: Buffer.from(JSON.stringify(demo ? demoChoices(choices, chosen) : chosen)) }
        }
        const found = isRefused ? null : path === 'choices.json' ? await choices() : await readKit(path) ?? await from.file(dashboard, path === '' || path.endsWith('/') ? `${path}index.html` : path)
        if (found && demo && found.type === TYPES['.html']) {
          const about = await from.read(dashboard)
          return answer(200, found.type, withDemo(found.bytes.toString(), { dashboard: about, screen: demo.panel, state: demo.state, now: demo.at, answers: { ...await rehearsals.formsFor(about.uses), ...demo.answers } }), ONLY_ITSELF)
        }
        return found ? answer(200, found.type, found.bytes, ONLY_ITSELF) : answer(404, 'text/plain', 'Not here', ONLY_ITSELF)
      }
      if (isLocal(request, port, [hostOf(COVER)])) {
        const { code, type, body } = (isFromOtherPage ? null : await answerCover(request)) ?? { code: 404, type: 'text/plain', body: 'Not here' }
        return answer(code, type, body, { 'content-security-policy': POLICY, 'x-content-type-options': 'nosniff' })
      }
      // These files are for everybody, and hold nothing of this home.
      if (request.headers.host === `${hostOf(INSTALLER)}:${port}`) {
        const found = request.method === 'GET' ? await readInstaller(new URL(request.url!, 'http://localhost').pathname, file) : null
        return found ? answer(200, found.type, found.bytes, { 'x-content-type-options': 'nosniff' }) : answer(404, 'text/plain', 'Not here')
      }
      if (isLocal(request, port, [hostOf(HELLO)])) return answer(200, 'text/html; charset=utf-8', HELLO_PAGE, { 'content-security-policy': POLICY })
      if (knocker.hear(request.url)) return answer(204, 'text/plain', '')
      const picture = await pictures.answer(request)
      // Who only asks for a key has not proved anything.
      if (picture?.code === 200 && !request.url?.startsWith('/api/setup')) reach.heard(request.headers.host, 80)
      if (picture) return answer(picture.code, picture.type, picture.body, picture.more)
      if (request.url === '/api/messages' && !isFromOtherPage) {
        const { code, body } = await receive(request)
        return answer(code, 'application/json', JSON.stringify(body))
      }
      if (!isFromOtherPage && request.url?.startsWith('/door/computers')) {
        const isTyped = request.method === 'POST' && Number(request.headers['content-length']) <= MOST_FOR_DOOR
        const asked = door.askedBy(request.method!, request.url, request.headers, isTyped ? await textWithin(request, MOST_FOR_DOOR) : '', request.socket.remoteAddress ?? '')
        if (asked) return answer(asked.code, asked.type, asked.body)
      }
      if (!isFromOtherPage && /^\/computer(\/|$)/.test(request.url ?? '')) {
        const device = origin === undefined ? door.deviceOf(request.headers) : null
        if (device?.kind !== 'computer') return answer(401, 'application/json', JSON.stringify({ problem: 'This needs a yes in Aplat first: npx @elsmr/aplat login' }))
        if (request.url === '/computer' && request.method === 'DELETE') {
          await door.forget(device.id)
          return answer(200, 'application/json', '{}')
        }
        const told = await answerComputer({
          store: written, changesFor: sharing.changesFor, zip: sharing.zip, isFromOthers: (id) => grants.isFromOthers(id), tools,
          save: (id, base, changes, by, isTheirs) => sharing.publish(id, base, isTheirs, (keepFor) => written.save(id, base, changes, { by, keepFor })),
        }, request.method!, request.url!, async () => {
          const given = await textWithin(request, MOST_FOR_PUBLISH)
          // It can be removed while it still sends.
          if (!door.deviceOf(request.headers)) throw new Error('This computer was removed in Aplat.')
          return given
        }, device.name)
        return told ? answer(told.code, told.type, told.body, told.more) : answer(404, 'application/json', JSON.stringify({ problem: 'There is no such command.' }))
      }
      const guest = isIn || isLocal(request, port) ? null : door.who(request.headers) ?? 'stranger'
      if ((!guest || guest === 'browser') && request.method === 'GET' && request.url?.startsWith('/signed-in?')) {
        const { body } = await manage('GET', `/api${request.url}`, '')
        const { title, problem } = body as { title?: string, problem?: string }
        const page = signedInPage(problem ? 'That did not work' : `${title} is connected`, problem ?? 'You can close this page.')
        return answer(problem ? 400 : 200, 'text/html; charset=utf-8', page, { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'referrer-policy': 'no-referrer' })
      }
      if (isFromOtherPage) return answer(404, 'text/plain', 'Not here')
      if (guest === 'stranger' || guest === 'computer' || (guest === 'agent' && request.url !== '/mcp')) {
        const isTyped = request.method === 'POST' && Number(request.headers['content-length']) <= MOST_FOR_DOOR
        const { code, type, body, more } = await door.answer({ method: request.method!, path: request.url!, headers: request.headers, body: isTyped ? await text(request) : '', from: request.socket.remoteAddress ?? '' })
        return answer(code, type, body, more)
      }
      // The back button, or a second click.
      if (/^\/door(\/|$)/.test(request.url ?? '')) return answer(303, 'text/plain', '', { location: baseIn(request.headers) })
      // Looking whether it is well is not using it.
      if (request.method !== 'GET' || !request.url?.startsWith('/api/')) await door.begin()
      if (request.url === '/mcp') {
        if (request.method !== 'POST') return answer(405, 'text/plain', 'Send a message with POST.', { allow: 'POST' })
        const { code, body, more } = await answerAgent(request.headers, await text(request))
        return answer(code, 'application/json', body ? JSON.stringify(body) : '', more)
      }
      const shared = await answerShared(sharing, request.method!, request.url!, () => text(request))
      if (shared) return answer(shared.code, shared.type, shared.body, shared.more)
      if (request.url === '/api/copy' && request.method === 'GET') return await giveCopy(file, store, response)
      if (request.url === '/api/copy' && request.method === 'POST') {
        try {
          const told = await takeCopy(file, request.iterator({ destroyOnReturn: false }), { port, me: guest ? door.knownAs(request.headers) : null })
          log('server', `A copy waits for the next start, with ${told.screens.length} screens and ${told.dashboards.length} dashboards`)
          answer(200, 'application/json', JSON.stringify({ ...told, restarts: restart !== null } satisfies Answers['POST copy']))
          if (restart) response.once('close', restart)
          return
        } catch (error) {
          request.resume()
          return answer(400, 'application/json', JSON.stringify({ problem: (error as Error).message }))
        }
      }
      if (request.url === '/api/aplat' && request.method === 'GET') return answer(200, 'application/json', JSON.stringify({ startedAt: startedAt.toISOString(), isContainer, isApp, before: await listBefore(file) } satisfies Answers['GET aplat']))
      if (request.url === '/api/report' && request.method === 'GET') return answer(200, 'application/json', JSON.stringify(await report() satisfies Answers['GET report']))
      if (request.url?.startsWith('/api/')) {
        const given = request.method === 'POST' ? await text(request) : ''
        const { code, body } = await door.manage(request.method!, request.url, given, request.headers) ?? await manage(request.method!, request.url, given)
        return answer(code, 'application/json', JSON.stringify(body))
      }
      const { pathname, searchParams } = new URL(request.url!, 'http://localhost')
      const page = request.method === 'GET' ? await readApp(pathname) : null
      const whole = ({ type, bytes }: NonNullable<typeof page>) => (type === TYPES['.html'] ? bytes.toString().replace('<base href="/"', `<base href="${baseIn(request.headers)}"`) : bytes)
      if (page) return answer(200, page.type, whole(page))
      const [, drawn] = pathname.match(/^\/drawings\/([a-z0-9_-]+(\.[a-z0-9-]+)?)\.png$/) ?? []
      if (drawn && request.method === 'GET') return answer(200, 'image/png', await drawings.of(drawn, panelIn(searchParams)), { 'cache-control': 'no-store' })
      const [, watched] = pathname.match(/^\/previews\/([0-9a-f-]{36})\.png$/) ?? []
      if (watched && request.method === 'GET') {
        const next = await previews.next(watched, Number(searchParams.get('after') ?? 0))
        return next ? answer(200, 'image/png', next.bytes, { 'x-number': next.number }) : answer(204, 'image/png', '')
      }
      if (pretend && /^GET \/pretend(\?|$)/.test(route)) return answer(200, TYPES['.html'], await readFile(new URL('pretend.html', import.meta.url)))
      if (pretend && ['GET /emulator/canvas.js', 'GET /emulator/glass.js'].includes(route)) return answer(200, TYPES['.js'], await readFile(new URL(pathname.replace('/emulator/', './'), import.meta.resolve('@elsmr/eink-emulator'))))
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
        return answer(isDone ? 200 : 503, 'text/plain', isDone ? 'Done\n' : 'The screen is offline or busy. Try again in a moment.\n')
      }
      if (screen && route === 'POST touch') {
        for (const { ms, fingers } of readTouches(screen.glass, await text(request))) {
          await wait(ms)
          screen.touch(fingers)
        }
        return answer(200, 'text/plain', 'Done\n')
      }
      // Someone who typed an address gets the page that says so, with the menu on it.
      const app = request.method === 'GET' && request.headers.accept?.includes('text/html') ? await readApp('/') : null
      if (app) return answer(404, app.type, whole(app))
      answer(404, 'text/plain', 'Not here')
    } catch (error) {
      answer(503, 'text/plain', `${(error as Error).message}\n`)
    }
  })

  /** Browsers always say where they come from, a real screen never does. Each only gets its own kind. */
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => {})
    const { origin, host } = request.headers
    if (request.url === '/computer') {
      // Only the command has a key of this kind, and no page can send it.
      const device = origin === undefined ? door.deviceOf(request.headers) : null
      if (device?.kind !== 'computer') return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n')
      return computerSockets.handleUpgrade(request, socket, head, (connection) => computers.meet(connection, device.id))
    }
    const isPretend = (isLocal(request, port) || door.who(request.headers) === 'browser') && origin === `http://${host}`
    if (request.url !== '/screen' || (origin !== undefined && !isPretend)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    const allowed = all.filter((one) => (origin === undefined ? isLive(one) : one.id === pretend?.id))
    sockets.handleUpgrade(request, socket, head, (connection) => meet(connection, allowed, () => { if (origin === undefined) reach.heard(host) }))
  })

  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(port, resolve) })
  if (isContainer) newestRelease(file).catch(({ message }) => log('server', `No firmware for screens: ${message}`))
  log('server', `Ready on port ${port}${pretend ? `, pretend screen on http://127.0.0.1:${port}/pretend` : ''}`)
  return { screens: all, seen: pictures.seen }
}
