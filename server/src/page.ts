import { BrowserWindow } from 'electron'
import { HEIGHT, WIDTH, blank, pasteColours } from './areas.ts'
import type { Picture } from './areas.ts'
import type { Screen } from './settings.ts'
import type { Act } from './touch.ts'

const TOO_LONG = 30_000
const STEADY = 60_000
const KEYS = { left: 'Left', right: 'Right', green: 'Escape' }
/** A finger does not select text or carry pictures away, but the mouse that stands in for it does. */
const NO_SELECTING = 'html { user-select: none }'
const NO_DRAGGING = `addEventListener('dragstart', (event) => event.preventDefault(), true)`

/** 1, 2, 4 and so on, at most 60 seconds. */
const pauseAfter = (failures: number) => Math.min(2 ** failures, 60) * 1000

/** Keeps a page open and calls `show` with every new picture. The last picture stays when the page is gone. */
export const openPage = ({ id, url }: Screen, show: (picture: Picture) => void, say: (text: string) => void) => {
  const window = new BrowserWindow({
    show: false, frame: false, width: WIDTH, height: HEIGHT, enableLargerThanScreen: true, backgroundColor: '#fff',
    webPreferences: {
      offscreen: { deviceScaleFactor: 1 }, backgroundThrottling: false, partition: `screen-${id}`,
      sandbox: true, contextIsolation: true, nodeIntegration: false, disableDialogs: true, spellcheck: false,
    },
  })
  const { webContents: page } = window
  let state: 'loading' | 'open' | 'waiting' = 'loading'
  let picture = blank()
  let isWhole = false
  let failures = 0
  let openSince = 0
  let timer: NodeJS.Timeout | undefined

  const load = () => {
    state = 'loading'
    timer = setTimeout(() => { page.stop(); lost('The page takes too long') }, TOO_LONG)
    page.loadURL(url).catch(() => {})
  }
  const lost = (why: string) => {
    if (state === 'waiting') return
    clearTimeout(timer)
    const wasSteady = state === 'open' && performance.now() - openSince > STEADY
    const before = wasSteady ? 0 : failures
    const pause = pauseAfter(before)
    failures = before + 1
    state = 'waiting'
    timer = setTimeout(load, pause)
    say(`${why}. Trying again in ${pause / 1000} s`)
  }

  window.setContentSize(WIDTH, HEIGHT)
  page.setFrameRate(60)
  page.setAudioMuted(true)

  page.on('paint', (_, dirty, image) => {
    const size = image.getSize()
    if (state !== 'open' || size.width !== WIDTH || size.height !== HEIGHT) return
    const x = isWhole ? dirty.x & ~15 : 0
    const area = isWhole
      ? { x, y: dirty.y, width: Math.min(WIDTH, (dirty.x + dirty.width + 15) & ~15) - x, height: Math.min(HEIGHT, dirty.y + dirty.height) - dirty.y }
      : { x, y: 0, width: WIDTH, height: HEIGHT }
    if (area.width <= 0 || area.height <= 0) return
    isWhole = true
    picture = pasteColours(picture, area, image.crop(area).toBitmap())
    show(picture)
  })

  page.on('dom-ready', () => {
    page.insertCSS(NO_SELECTING).catch(() => {})
    page.executeJavaScript(NO_DRAGGING).catch(() => {})
    if (state !== 'loading') return
    clearTimeout(timer)
    state = 'open'
    isWhole = false
    openSince = performance.now()
    say('Page is open')
    page.invalidate()
  })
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
  window.on('close', (event) => event.preventDefault())
  page.on('content-bounds-updated', (event) => event.preventDefault())
  page.on('will-prevent-unload', (event) => event.preventDefault())
  page.session.setPermissionRequestHandler((_, _permission, answer) => answer(false))
  page.session.setPermissionCheckHandler(() => false)
  page.session.setDevicePermissionHandler(() => false)
  page.session.on('will-download', (event) => event.preventDefault())

  load()

  /** Touch events crash Electron 45, so a finger is a mouse here. */
  const mouse = (phase: 'down' | 'move' | 'up', x: number, y: number) => {
    const type = ({ down: 'mouseDown', move: 'mouseMove', up: 'mouseUp' } as const)[phase]
    page.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: phase === 'up' ? [] : ['leftbuttondown'] })
    if (phase === 'up') page.sendInputEvent({ type: 'mouseLeave', x, y })
  }

  return {
    page,
    act: (act: Act) => {
      if (act.kind === 'mouse') mouse(act.phase, act.x, act.y)
      // Released outside the page, so that nothing on it is clicked.
      if (act.kind === 'cancel') mouse('up', -1, -1)
      if (act.kind === 'press') for (const type of ['keyDown', 'keyUp'] as const) page.sendInputEvent({ type, keyCode: KEYS[act.which] })
    },
  }
}
