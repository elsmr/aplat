import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { BrowserWindow, app, session } from 'electron'
import type { Session, WebContents, WebFrameMain } from 'electron'
import { openVisit } from './actions/visit.ts'
import type { Grant } from './actions/visit.ts'
import type { Sniffer, Told } from './air.ts'
import { blank, pasteColours } from './areas.ts'
import type { Picture } from './areas.ts'
import type { Battery, Meter } from './battery.ts'
import type { Pocket } from './dashboards/pockets.ts'
import type { History } from './history.ts'
import type { Mail } from './messages/desk.ts'
import type { Line } from './messages/messages.ts'
import type { Panel, Size } from './panels/panel.ts'
import { EMPTY, inShades, isEmpty } from './screens/picture.ts'
import { ONE_PAGE } from './screens/round.ts'
import type { Pages } from './screens/round.ts'
import type { Screen } from './settings.ts'
import type { State, Status } from './status.ts'
import type { View } from './things/allowed.ts'
import type { Home } from './things/things.ts'
import type { Act, Gesture } from './touch.ts'
import type { Ear } from './voice/ear.ts'
import type { News } from './voice/stream.ts'

const TOO_LONG = 30_000
const STEADY = 60_000
/** For the things of a page to arrive and be drawn. */
const MOST_FOR_DRAWING = 1000
/** What is still empty then stays empty, unless it waits for an app. */
const MOST_FOR_FIRST = 10_000
const LOOK_AGAIN = 250
/** From a turn to its picture. */
const MOST_FOR_TURN = 200
const LOOK_AGAIN_LATE = 5000
const MOST_REMEMBERED = 10
/** Dots for more would not fit. */
const MOST_PAGES = 12
const KEYS = { left: 'Left', right: 'Right' }
/** For a page to say that it does a gesture itself. */
const MOST_FOR_SAYING = 300
/** A finger does not select text or carry pictures away, but the mouse that stands in for it does. A cancelled finger ends left of the page and would still click there. */
const NO_SELECTING = 'html { user-select: none }'
/** Only for a page that says nothing about it itself. A cursor that blinks would be two changes a second. */
const TYPED_IN = 'input { caret-animation: manual } input:focus { outline: 4px solid }'
/** Else the places of digits depend on those beside them, as in 11, and a screen that draws them would get new places again and again. */
const COUNTS = '[data-live] { font-kerning: none; font-variant-numeric: tabular-nums }'
const LIKE_A_FINGER = `
  addEventListener('dragstart', (event) => event.preventDefault(), true)
  addEventListener('click', (event) => { if (event.clientX < 0) event.stopImmediatePropagation() }, true)
  0`

/** What a page gets from us. `aplat` is only for dashboards. `needs` are the names of things that it cannot do without. */
export type Gets = { home: Home, mail: Mail, battery: Meter, air: Sniffer, status: Status, aplat: Grant & { pocket: Pocket, ring: (ends: readonly number[]) => Promise<void>, history: () => History } | null, needs?: readonly string[] }
/** Hears how a dashboard does. Nothing of a page goes to the screen before it `works`. */
export type Judge = {
  /** Comes before each opening. */
  begin: () => Promise<void>
  /** Whether an error before the first drawing is enough to not show it. */
  isStrict: () => boolean
  /** It has drawn something, with an error or without. */
  works: (error: string | null) => void
  /** It throws or stays empty. True when there is another version to open now. */
  broke: (problem: string) => boolean
  /** It is empty, but maybe only until an app answers. */
  waits: (reason: string) => void
  /** It worked, and then an error left it empty. It opens again by itself. */
  fell: (problem: string) => void
}
type Press = { kind: 'press', which: keyof typeof KEYS }

const isEmptyNow = async (panel: Panel, page: WebContents) => isEmpty(inShades(panel, 0, (await page.capturePage()).toBitmap()).pixels)
/** An error that nobody caught, or a script that is not there. */
const isThrown = (message: string, file: string) => message.startsWith('Uncaught ') || (message.startsWith('Failed to load') && /\.m?js$/.test(file))

setFlagsFromString('--expose-gc')
const collect: (how: { type: 'minor' }) => void = runInNewContext('gc')
/** Each new picture is a copy of the whole page, 10 MB, that stays until V8 happens to clean up. This takes about 1 ms, once the picture is on its way. */
const forgetPictures = () => { setImmediate(collect, { type: 'minor' }) }

/** Runs at once. The function of the same name on `webContents` waits until everything on the page has loaded. */
const runIn = (page: WebContents, code: string) => page.mainFrame.executeJavaScript(code).catch(() => {})

/** Our windows never have the focus, and without it a page does not show where someone types: no cursor, and nothing for `:focus`. */
const focus = (page: WebContents, isTypedOn: boolean) => {
  if (isTypedOn === page.debugger.isAttached()) return
  if (!isTypedOn) return page.debugger.detach()
  page.debugger.attach()
  page.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
}

/** Types what may still change, as a keyboard for Chinese does it: with a thin line under it. */
const typeMaybe = async (page: WebContents, text: string) => {
  if (page.isDestroyed() || !page.debugger.isAttached()) return
  await page.debugger.sendCommand('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
}

/** Ends when what the page has now is also in its pictures, with the right letters. */
const drawn = async (page: WebContents) => {
  await runIn(page, '(async () => { const next = () => new Promise(requestAnimationFrame); await next(); await document.fonts.ready; await next(); await next() })()')
  await page.capturePage()
}

/** 1, 2, 4 and so on, at most 60 seconds. */
const pauseAfter = (failures: number) => Math.min(2 ** failures, 60) * 1000

// Every open page listens until the app stops, and a message is a page too.
app.setMaxListeners(0)

const PRELOAD = fileURLToPath(new URL('preload.cjs', import.meta.url))
/** What every page gets, also one that may do nothing. */
const FOR_ALL = ['hold.cjs', 'keyboard.cjs', 'scroll.cjs'].map((name) => fileURLToPath(new URL(`../../kit/${name}`, import.meta.url)))
const LOOK_OF_KEYS = readFileSync(new URL('../../kit/keyboard.css', import.meta.url), 'utf8')
/** The keyboard never begins higher than this part of the screen, so there is always room for gestures. */
const HIGHEST_KEYS = 0.35

/** What a page knows of its screen from the start. */
export const factsOf = (name: string, { width, height, dpi, shades, touch, listens }: Panel) => ({ name, width, height, dpi, shades, touch: touch !== 'none', isLive: listens === 'always' })

const openWindow = (partition: string, { width, height }: Size, isSealed: boolean, preload?: string, facts: readonly string[] = []) => {
  const window = new BrowserWindow({
    show: false, frame: false, width, height, enableLargerThanScreen: true, backgroundColor: '#fff',
    webPreferences: {
      offscreen: { deviceScaleFactor: 1 }, backgroundThrottling: false, partition, preload,
      sandbox: true, contextIsolation: true, nodeIntegration: false, disableDialogs: true, spellcheck: false,
      additionalArguments: [...(isSealed ? ['--blink-settings=dnsPrefetchingEnabled=false'] : []), ...facts],
    },
  })
  if (isSealed) window.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  window.setContentSize(width, height)
  window.webContents.setFrameRate(60)
  window.webContents.setAudioMuted(true)
  return window
}

const giveToAll = (own: Session) => {
  const known = own.getPreloadScripts().map(({ filePath }) => filePath)
  for (const filePath of FOR_ALL) if (!known.includes(filePath)) own.registerPreloadScript({ type: 'frame', filePath })
}

const refuseEverything = (own: Session) => {
  own.setPermissionRequestHandler((_, _permission, answer) => answer(false))
  own.setPermissionCheckHandler(() => false)
  own.setDevicePermissionHandler(() => false)
  own.removeAllListeners('will-download')
  own.on('will-download', (event) => event.preventDefault())
}

/**
 * A dashboard reaches only its own address. The policy that comes with its files does not cover WebRTC and connections made
 * ahead, so all else goes to a proxy that is not there. Names looked up ahead pass by a proxy, `openWindow` switches those off.
 */
const seal = (own: Session, url: string) => own.setProxy({ mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:1', proxyBypassRules: `<-loopback>;${new URL(url).host}` })

/** Keeps a page open and calls `show` with every new picture. The last picture stays when the page is gone. `keyboard` says which letters are on the keys, `ear` is the microphone of the screen, and `did` hears when a finger did something that only the page knows. `getsOf` is asked at every start what the page gets. When it `isAgain`, the first picture waits until its things are in it, and with a `judge` until it is not empty. `hear` gets the errors of the page. */
export const openPage = ({ id, name = id, url, panel, dashboard, keyboard = () => 'QWERTY', ear = () => undefined, did = () => {} }: Pick<Screen, 'id' | 'panel' | 'dashboard'> & { name?: string, url: string, keyboard?: () => string, ear?: () => Ear | undefined, did?: (what: 'hold' | 'turn') => void }, show: (picture: Picture) => void, say: (text: string) => void, getsOf: () => Promise<Gets | null>, isAgain = false, hear: (error: string) => void = () => {}, judge?: Judge) => {
  const partition = dashboard ? `screen-${id}:${dashboard}` : `screen-${id}`
  const own = session.fromPartition(partition)
  const sealed = dashboard ? seal(own, url) : Promise.resolve()
  let window: BrowserWindow | undefined
  let state: 'loading' | 'open' | 'waiting' = 'waiting'
  let isClosed = false
  let picture = blank(panel)
  let isWhole = false
  let isLeaving = false
  let failures = 0
  let openSince = 0
  let leftAt = 0
  let timer: NodeJS.Timeout | undefined
  let isHeld = isAgain
  let heldFor: NodeJS.Timeout | undefined
  let isWaiting = () => false
  let isJudging = false
  /** Since this window opened. */
  let hasDrawn = false
  let isTold = false
  /** The first one since the last good picture. */
  let error: string | null = null
  /** All errors, also missing files and the like. */
  let notes: readonly string[] = []
  /** Why apps did not do or answer something. A page that fails because of that is not broken. */
  let refusals: readonly string[] = []
  let lacking: readonly string[] = []
  let showsStatus = false
  let pages = ONE_PAGE
  let keysFrom: number | null = null
  /** What a finger does while the page has not said yet whether it scrolls there. */
  let waiting: readonly (Act | Press)[] | null = null
  let isScrolling = false
  /** Until then a list that turned goes to the glass in one piece, also when the finger is gone. */
  let turnsUntil = 0
  let drags = 0

  const forgetFinger = () => {
    waiting = null
    isScrolling = false
  }
  const release = () => {
    isHeld = false
    error = null
    notes = []
    if (isWhole) show(picture)
  }
  /** Whether another version opens now. */
  const isReplaced = (problem: string) => {
    if (!judge || isTold) return false
    isTold = true
    if (!judge.broke(problem)) return false
    clearTimeout(timer)
    state = 'waiting'
    timer = setTimeout(load)
    return true
  }
  const letGo = async () => {
    clearTimeout(heldFor)
    if (!isHeld || isClosed) return
    if (!judge) return release()
    const page = contents()
    if (!page || isJudging) return
    isJudging = true
    const isNothing = !isWhole || await isEmptyNow(panel, page).catch(() => true)
    isJudging = false
    if (!isHeld || page !== contents()) return
    if (hasDrawn && isNothing && error) {
      judge.fell(error)
      return lost(error)
    }
    if (!hasDrawn && error && (isNothing || judge.isStrict()) && isReplaced(error)) return
    if (hasDrawn || !isNothing) {
      if (!hasDrawn) judge.works(error)
      hasDrawn = true
      return release()
    }
    const isLate = performance.now() - openSince > MOST_FOR_FIRST
    const reasons = [...lacking.map((name) => `"${name}" is not there.`), ...refusals, ...(isWaiting() ? ['No answer yet.'] : [])]
    if (isLate && !error && reasons.length) judge.waits(reasons[0])
    else if (isLate && isReplaced([EMPTY, ...notes].join(' '))) return
    heldFor = setTimeout(letGo, isLate ? LOOK_AGAIN_LATE : LOOK_AGAIN)
  }
  const lost = (why: string) => {
    if (state === 'waiting' || (!hasDrawn && isReplaced(why))) return
    clearTimeout(timer)
    const wasSteady = state === 'open' && performance.now() - openSince > STEADY
    const before = wasSteady ? 0 : failures
    const pause = pauseAfter(before)
    failures = before + 1
    state = 'waiting'
    timer = setTimeout(load, pause)
    say(`${why}. Trying again in ${pause / 1000} s`)
  }

  /** Always in a new window, so that nothing a page did to the old one stays. */
  const load = async () => {
    window?.destroy()
    clearTimeout(heldFor)
    hasDrawn = isTold = isJudging = false
    error = null
    notes = refusals = lacking = []
    if (judge) isHeld = true
    showsStatus = false
    pages = ONE_PAGE
    keysFrom = null
    forgetFinger()
    await sealed
    await judge?.begin()
    const gets = await getsOf()
    if (isClosed) return
    if (!gets && !judge) isHeld = false
    window = openWindow(partition, panel, dashboard !== null, gets ? PRELOAD : undefined, [...(panel.touch === 'none' ? [] : [`--finger-mm=${panel.dpi / 25.4}`]), ...(gets?.aplat ? [`--aplat=${encodeURIComponent(JSON.stringify(factsOf(name, panel)))}`] : [])])
    window.on('closed', () => lost('The page closed itself'))
    listen(window.webContents)
    if (gets) offer(gets, window.webContents)
    state = 'loading'
    timer = setTimeout(() => lost('The page takes too long'), TOO_LONG)
    window.loadURL(url).catch(() => {})
  }

  const listen = (page: WebContents) => {
    const drawAgain = () => {
      isWhole = false
      isLeaving = false
      page.invalidate()
    }
    page.on('paint', (_, dirty, image) => {
      forgetPictures()
      const size = image.getSize()
      if (state !== 'open' || isLeaving || size.width !== panel.width || size.height !== panel.height) return
      const x = isWhole ? dirty.x & ~15 : 0
      const area = isWhole
        ? { x, y: dirty.y, width: Math.min(panel.width, (dirty.x + dirty.width + 15) & ~15) - x, height: Math.min(panel.height, dirty.y + dirty.height) - dirty.y }
        : { x, y: 0, width: panel.width, height: panel.height }
      if (area.width <= 0 || area.height <= 0) return
      const before = isWhole ? picture : null
      isWhole = true
      picture = pasteColours(panel, picture, area, image.crop(area).toBitmap())
      if (isHeld) return
      if (judge && error && isEmpty(picture)) {
        isHeld = true
        heldFor = setTimeout(letGo, LOOK_AGAIN)
        return
      }
      error = null
      if (!before?.equals(picture)) show(picture)
    })
    page.on('console-message', ({ level, message, sourceId, lineNumber }) => {
      if (level !== 'error') return
      const file = sourceId.replace(/^https?:\/\/[^/]*\//, '') || 'index.html'
      const where = `(${file}, line ${lineNumber})`
      hear(`${message} ${where}`)
      const problem = `${message.replace(/^Uncaught (\(in promise\) )?/, '')} ${where}`
      const isNew = notes.length < MOST_REMEMBERED && !notes.includes(problem)
      if (isNew) notes = [...notes, problem]
      if (!isThrown(message, file) || refusals.some((why) => message.includes(why))) return
      error ??= problem
      if (isNew && (!judge || hasDrawn)) say(`Error in the page: ${problem}`)
    })
    page.on('dom-ready', () => {
      forgetFinger()
      page.insertCSS(NO_SELECTING).catch(() => {})
      page.insertCSS(TYPED_IN + COUNTS, { cssOrigin: 'user' }).catch(() => {})
      void runIn(page, LIKE_A_FINGER)
      if (state === 'loading') {
        clearTimeout(timer)
        state = 'open'
        openSince = performance.now()
        say('Page is open')
      }
      clearTimeout(heldFor)
      if (isHeld) heldFor = setTimeout(letGo, MOST_FOR_DRAWING)
      drawAgain()
    })
    // Between two pages there is nothing worth showing, and maybe the next one never comes.
    page.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (!isMainFrame || isSameDocument) return
      isLeaving = true
      if (keysFrom !== null) ear()?.enough(false)
      keysFrom = null
      leftAt = performance.now()
    })
    page.on('did-stop-loading', () => { if (isLeaving) drawAgain() })
    page.on('did-navigate', (_, _url, code) => { if (code >= 400) lost(`The page answered ${code}`) })
    page.on('did-fail-load', (_, code, reason, _url, isMainFrame) => { if (isMainFrame && code !== -3) lost(`The page did not load: ${reason}`) })
    page.on('render-process-gone', (_, { reason }) => lost(`The page crashed: ${reason}`))
    page.on('unresponsive', () => page.forcefullyCrashRenderer())

    const isElsewhere = (target: string) => new URL(target).origin !== new URL(url).origin
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.on('will-navigate', (event) => { if (isElsewhere(event.url)) event.preventDefault() })
    page.on('will-redirect', (event) => {
      if (!event.isMainFrame || !isElsewhere(event.url)) return
      event.preventDefault()
      if (state === 'loading') lost('The page wants to go to another address')
    })
    page.on('content-bounds-updated', (event) => event.preventDefault())
    page.on('will-prevent-unload', (event) => event.preventDefault())

    page.ipc.handle('keys:open', () => ({ look: LOOK_OF_KEYS, layout: keyboard(), mm: panel.dpi / 25.4, hears: ear()?.isReady() ?? false }))
    page.ipc.on('voice:listen', async (_, number: number, words: string[]) => {
      const answer = (what: 'news' | 'over' | 'end', more?: News | string | null) => { if (!page.isDestroyed()) page.send(`voice:${what}`, number, more) }
      answer('end', await ear()?.listen(words, (news) => answer('news', news), () => answer('over')) ?? (ear() ? null : 'No microphone'))
    })
    page.ipc.handle('voice:maybe', (_, text: string) => typeMaybe(page, text))
    page.ipc.on('voice:enough', () => ear()?.enough(true))
    page.ipc.on('keys:at', (_, top: number | null) => {
      keysFrom = top !== null && top >= panel.height * HIGHEST_KEYS ? top : null
      focus(page, top !== null)
      if (top === null) ear()?.enough(false)
    })
    page.ipc.on('scroll:turned', (_, isSwipe: boolean) => {
      turnsUntil = performance.now() + MOST_FOR_TURN
      if (isSwipe) did('turn')
    })
    page.ipc.on('hold:was', () => did('hold'))
    page.ipc.on('scroll:is', (_, number: number, is: boolean) => {
      if (number !== drags || !waiting) return
      const [drag, ...later] = waiting
      waiting = null
      isScrolling = is
      if (drag.kind === 'drag') startDrag(drag)
      later.forEach(act)
    })
  }

  const stop = () => {
    isClosed = true
    state = 'waiting'
    clearTimeout(timer)
    clearTimeout(heldFor)
  }
  app.on('before-quit', stop)
  /** Answers only the page itself, at the address in the settings, and nothing that it embeds. */
  const offer = ({ home, mail, battery, air, status, aplat, needs = [] }: Gets, page: WebContents) => {
    const isOurs = (frame: WebFrameMain | null) => {
      try {
        return frame !== null && frame === page.mainFrame && frame.origin === new URL(url).origin
      } catch {
        return false // A frame that just died throws at every question.
      }
    }
    const tell = (what: 'home' | 'messages' | 'battery' | 'air' | 'status', news: View | Line[] | Battery | Told | State) => { if (!page.isDestroyed() && !page.isCrashed() && isOurs(page.mainFrame)) page.send(what, news) }
    const refused = 'This page may not do that.'
    const noted = <T>(answer: T): T => {
      const why = typeof answer === 'string' ? answer : Object(answer).problem
      if (why) refusals = [...refusals.filter((one) => one !== why), why].slice(-MOST_REMEMBERED)
      return answer
    }
    const visit = home.visit()
    let stop = () => {}
    page.ipc.on('home:listen', ({ senderFrame }) => {
      if (!isOurs(senderFrame)) return
      stop()
      stop = visit.listen((view) => {
        lacking = needs.filter((name) => view.things[name]?.oldSince ?? !view.things[name])
        tell('home', view)
        if (isHeld) drawn(page).then(letGo, () => {})
      })
    })
    page.ipc.handle('home:act', ({ senderFrame }, name, what, value) => (isOurs(senderFrame) ? home.act(name, what, value).then(noted) : refused))
    page.ipc.handle('home:ask', ({ senderFrame }, name, question, value) => (isOurs(senderFrame) ? visit.ask(name, question, value).then(noted) : { problem: refused }))
    page.ipc.handle('home:picture', ({ senderFrame }, name, id) => (isOurs(senderFrame) ? visit.picture(name, id).then(noted) : { problem: refused }))
    page.ipc.on('home:fresh', ({ senderFrame }, name) => { if (isOurs(senderFrame)) visit.fresh(name) })
    let stopMail = () => {}
    page.ipc.on('messages:listen', ({ senderFrame }) => {
      if (!isOurs(senderFrame)) return
      stopMail()
      let last = ''
      stopMail = mail.listen(() => {
        const lines = mail.lines()
        if (JSON.stringify(lines) === last) return
        last = JSON.stringify(lines)
        tell('messages', lines)
      })
    })
    page.ipc.on('messages:seen', ({ senderFrame }, id) => { if (isOurs(senderFrame)) mail.seen(id) })
    page.ipc.on('messages:open', ({ senderFrame }, id) => { if (isOurs(senderFrame)) mail.open(id) })
    let stopBattery = () => {}
    page.ipc.on('battery:listen', ({ senderFrame }) => {
      if (!isOurs(senderFrame)) return
      stopBattery()
      stopBattery = battery.listen((newest) => tell('battery', newest))
    })
    let stopAir = () => {}
    page.ipc.on('air:listen', ({ senderFrame }) => {
      if (!isOurs(senderFrame)) return
      stopAir()
      stopAir = air.listen((newest) => tell('air', newest))
    })
    let stopStatus = () => {}
    page.ipc.on('status:listen', ({ senderFrame }) => {
      if (!isOurs(senderFrame)) return
      stopStatus()
      showsStatus = true
      stopStatus = status.listen((newest) => tell('status', newest))
    })
    page.ipc.on('screen:clean', ({ senderFrame }) => { if (isOurs(senderFrame)) status.clean() })
    const apps = aplat && openVisit(aplat, (number, told) => {
      if (told.problem) hear(noted(told).problem!)
      if (!page.isDestroyed() && !page.isCrashed() && isOurs(page.mainFrame)) page.send('aplat', number, told)
      if (isHeld && apps?.isWhole()) drawn(page).then(letGo, () => {})
    })
    isWaiting = () => apps?.isWhole() === false
    /** The dots go with the picture of that page, because a small change on its way holds up a large one. */
    const has = (next: Pages) => {
      if (next.count === pages.count && next.at === pages.at) return
      pages = next
      drawn(page).then(() => { if (isWhole && !isHeld && !isClosed) show(picture) }, () => {})
    }
    page.ipc.on('aplat:start', ({ senderFrame }) => {
      if (!isOurs(senderFrame)) return
      apps?.close()
      has(ONE_PAGE)
    })
    page.ipc.on('aplat:pages', ({ senderFrame }, count, at) => { if (isOurs(senderFrame) && count >= 1 && count <= MOST_PAGES && (at === null || (at >= 0 && at < count))) has({ count, at }) })
    page.ipc.on('aplat:follow', ({ senderFrame }, number, connection, action, input, every) => { if (isOurs(senderFrame)) apps?.follow(number, connection, action, input, every) })
    page.ipc.on('aplat:end', ({ senderFrame }, number) => { if (isOurs(senderFrame)) apps?.end(number) })
    page.ipc.handle('aplat:call', ({ senderFrame }, connection, action, input) => (isOurs(senderFrame) && apps
      ? apps.call(connection, action, input).then((answer) => ({ answer }), ({ message }) => { hear(message); return noted({ problem: message }) }) : { problem: refused }))
    page.ipc.handle('aplat:kept', ({ senderFrame }, name) => (isOurs(senderFrame) && aplat ? { answer: aplat.pocket.kept(name) } : { problem: refused }))
    page.ipc.handle('aplat:keep', ({ senderFrame }, name, value) => (isOurs(senderFrame) && aplat
      ? aplat.pocket.keep(name, value).then(() => ({}), ({ message }) => { hear(message); return { problem: message } }) : { problem: refused }))
    page.ipc.handle('aplat:ring', ({ senderFrame }, ends) => (isOurs(senderFrame) && aplat
      ? aplat.ring(ends).then(() => ({}), ({ message }) => { hear(message); return { problem: message } }) : { problem: refused }))
    page.ipc.handle('aplat:history', ({ senderFrame }) => (isOurs(senderFrame) && aplat ? { answer: aplat.history() } : { problem: refused }))
    page.on('destroyed', () => { stop(); stopMail(); stopBattery(); stopAir(); stopStatus(); apps?.close() })
  }

  refuseEverything(own)
  giveToAll(own)
  void load()

  /** Null while there is no page. */
  const contents = () => (state !== 'open' || !window || window.isDestroyed() ? null : window.webContents)

  /** A finger is a mouse here: when one finger lifts as a touch event, Electron 45 crashes as a whole. */
  const mouse = (phase: 'down' | 'move' | 'up', x: number, y: number) => {
    const type = ({ down: 'mouseDown', move: 'mouseMove', up: 'mouseUp' } as const)[phase]
    contents()?.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: phase === 'up' ? [] : ['leftbuttondown'] })
    if (phase === 'up') contents()?.sendInputEvent({ type: 'mouseLeave', x, y })
  }

  const tell = (event: string, detail: object) => {
    const page = contents()
    if (page) void runIn(page, `dispatchEvent(new CustomEvent('${event}', { detail: ${JSON.stringify(detail)} })); 0`)
  }

  /** A finger that scrolls lets go of what it pressed. */
  const startDrag = ({ from, to, isPressed }: Extract<Act, { kind: 'drag' }>) => {
    if (isScrolling) return isPressed && letGoOfMouse()
    if (!isPressed) mouse('down', from.x, from.y)
    mouse('move', to.x, to.y)
  }
  /** Released outside the page, so that nothing on it is clicked. */
  const letGoOfMouse = () => mouse('up', -1, -1)
  const endScroll = () => {
    isScrolling = false
    contents()?.send('scroll:end')
  }
  const act = (one: Act | Press): void => {
    if (!contents()) return
    if (waiting) {
      waiting = [...waiting, one]
      return
    }
    if (one.kind === 'drag') {
      waiting = [one]
      contents()?.send('scroll:begin', ++drags, one)
    }
    if (one.kind === 'mouse' && isScrolling) contents()?.send('scroll:to', one)
    if (one.kind === 'mouse' && !isScrolling) mouse(one.phase, one.x, one.y)
    if (one.kind === 'cancel') (isScrolling ? endScroll : letGoOfMouse)()
    if (one.kind === 'hold') contents()?.send('hold:at', { x: one.x, y: one.y })
    if (one.kind === 'fingers') tell('fingers', { phase: one.phase })
    if (one.kind === 'gesture') tell('gesture', { direction: one.direction, edge: one.edge, fingers: one.fingers })
    if (one.kind === 'press') for (const type of ['keyDown', 'keyUp'] as const) contents()?.sendInputEvent({ type, keyCode: KEYS[one.which] })
  }

  const turnTo = (to: number) => contents()?.send('aplat:turn', to)
  /** Whether the page does it itself: then it said `preventDefault`. One that does not answer does not. */
  const isOwn = async ({ direction, edge, fingers }: Gesture): Promise<boolean> => {
    const page = contents()
    const detail = JSON.stringify({ direction, edge, fingers })
    return page ? await Promise.race([runIn(page, `!dispatchEvent(new CustomEvent('gesture', { cancelable: true, detail: ${detail} }))`), wait(MOST_FOR_SAYING, false)]) === true : false
  }

  return {
    contents,
    pages: () => pages,
    /** Shows another page of its own. */
    turnTo,
    isOwn,
    /** The keyboard goes, and with it what someone was typing. */
    leaveKeys: () => { const page = contents(); if (page && keysFrom !== null) void runIn(page, 'document.activeElement?.blur(); 0') },
    /** The same for a page that nobody sees yet. Its next picture comes when that is drawn. */
    startAt: (to: number) => {
      const page = contents()
      if (!page) return
      isHeld = true
      clearTimeout(heldFor)
      heldFor = setTimeout(letGo, MOST_FOR_DRAWING)
      turnTo(to)
      drawn(page).then(letGo, () => {})
    },
    /** For the first answers of apps. */
    isWaiting: () => isWaiting(),
    /** It says itself how the battery is. */
    showsStatus: () => showsStatus,
    /** From here down is the keyboard, null while there is none. */
    keysFrom: () => keysFrom,
    /** It may still miss pictures or things. */
    isFresh: () => performance.now() - leftAt < TOO_LONG,
    close: () => {
      stop()
      app.off('before-quit', stop)
      window?.destroy()
    },
    act,
    /** A finger moves something on it now. */
    isScrolling: () => isScrolling || performance.now() < turnsUntil,
  }
}
