/* global openDemo, dashboard, always, preload, look, css, measure */
/**
 * Runs before the scripts of a page, and is there what the server and its preload are for a page on a screen: Demo or the real home as `home` and
 * `aplat`, lists that turn, holding and the keyboard. `dev.ts` puts the names above in front of it.
 */
const { screen, state, isLive, now, tell, isShifted, changed, smallest } = parent.forPage
const own = (name) => `aplat ${dashboard.name} ${name}`
const store = { get: (name) => JSON.parse(localStorage.getItem(own(name))), set: (name, value) => localStorage.setItem(own(name), JSON.stringify(value)) }

const wordsOf = (error) => (error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'object' ? JSON.stringify(error) : String(error))
const placeOf = (file, line) => (file ? ` (${new URL(file, location.href).pathname.slice(1) || 'index.html'}${line ? `, line ${line}` : ''})` : '')
addEventListener('error', ({ target, message, filename, lineno }) => {
  if (target === window) tell(`Error in the page: ${message}${placeOf(filename, lineno)}`)
  else if (target.src || target.href) tell(`The page cannot load ${placeOf(target.src || target.href).slice(2, -1)}`)
}, true)
addEventListener('unhandledrejection', ({ reason }) => tell(`Error in the page: ${wordsOf(reason)}`))
addEventListener('securitypolicyviolation', ({ blockedURI }) => tell(`A page may only load what is in its own folder, not ${blockedURI}`))
const { error } = console
console.error = (...what) => {
  error(...what)
  tell(what.map(wordsOf).join(' '))
}

parent.forPage.measure = () => measure(smallest - 0.5)
new MutationObserver(changed).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })

/** Below what the page says itself, as on the server. */
const addStyle = (text) => document.head.append(Object.assign(document.createElement('style'), { textContent: `@layer aplat { ${text} }` }))
addStyle(css)
if (isShifted) {
  const get = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (...how) {
    this.style.translate ||= '0px'
    return get.apply(this, how)
  }
}

const AGAIN = 3000
/** The files of the kit that every page gets, and the preload, talk to the server of a screen. This is in its place. */
const heard = new Map()
const emit = (what, ...more) => heard.get(what)?.(null, ...more)
let isScrolling = false
const mm = screen.touch ? screen.dpi / 25.4 : null
/** What is not for the home but for the screen. The rest goes there in Live. */
const here = {
  'scroll:is': (_, is) => { isScrolling = is }, 'keys:open': () => ({ look, layout: 'QWERTY', mm, hears: false }),
  'screen:clean': () => parent.forPage.clean(), 'aplat:pages': (count, at) => { pages = { count, at, turn: (to) => emit('aplat:turn', to) } },
  'aplat:kept': (name) => ({ answer: store.get(name) }), 'aplat:keep': (name, value) => { store.set(name, value); return {} },
}
let pages = { count: 1, at: 0, turn: () => {} }

/** The way to the home of whoever makes this page, through `aplat dev`. What one says goes there in the same order. */
const openHome = () => {
  const [id, waiting] = [Promise.withResolvers(), new Map()]
  let last = id.promise
  let count = 0
  const source = new EventSource('/aplat/live')
  const again = () => {
    source.close()
    setTimeout(() => location.reload(), AGAIN)
  }
  // It would come back by itself with another connection behind it, that knows nothing of this page.
  source.onerror = again
  source.onmessage = ({ data }) => {
    const { id: mine, what, news, n, answer, ended, isOver, saved } = JSON.parse(data)
    if (saved) return parent.forPage.saved()
    if (mine) id.resolve(mine)
    if (what) emit(what, ...news)
    if (what === 'aplat' && news[1].problem) tell(news[1].problem)
    if (n) waiting.get(n)?.(answer)
    if (n) waiting.delete(n)
    if (!ended) return
    tell(ended)
    if (!isOver) return again()
    source.close()
    parent.forPage.watch()
  }
  const post = (told) => {
    last = last.then(async () => {
      const { ok } = await fetch(`/aplat/live?id=${await id.promise}`, { method: 'POST', body: JSON.stringify(told) }).catch(() => ({ ok: false }))
      if (!ok && told.n) waiting.get(told.n)?.({ problem: 'This did not get to your Aplat. Is it too much at once?' })
    })
  }
  return {
    send: (what, ...given) => post({ what, given }),
    invoke: (what, ...given) => new Promise((resolve) => {
      waiting.set(++count, resolve)
      post({ what, given, n: count })
    }),
  }
}
const home = isLive ? openHome() : null
const electron = {
  webFrame: { insertCSS: addStyle },
  contextBridge: { exposeInMainWorld: (name, value) => { window[name] = value } },
  ipcRenderer: {
    on: (what, fn) => heard.set(what, fn),
    send: (what, ...given) => (here[what] ?? ((...more) => home?.send(what, ...more)))(...given),
    invoke: async (what, ...given) => (here[what] ? here[what](...given) : home?.invoke(what, ...given)),
  },
}
/** Without the choices of the made-up home. */
if (home) {
  const { fetch: load } = window
  window.fetch = (what, ...how) => load(typeof what === 'string' && new URL(what, location.href).pathname === '/choices.json' ? '/aplat/choices.json' : what, ...how)
  preload(() => electron, { argv: [`--aplat=${encodeURIComponent(JSON.stringify(screen))}`] })
} else {
  const demo = openDemo({ dashboard, screen, state, now, store, say: tell })
  Object.assign(window, { home: demo.home, aplat: { ...demo.aplat, clean: here['screen:clean'], pages: (count, at, turn) => { pages = { count, at, turn } } } })
}
if (mm) for (const give of always) give(() => electron, { type: 'renderer', argv: [`--finger-mm=${mm}`] }, {})

/** A finger that went so far is no tap, in millimetres. */
const DRAG = 3
let press = null
const pointOf = ({ clientX: x, clientY: y }) => ({ x, y })
addEventListener('pointerdown', (event) => {
  press = { from: pointOf(event), isDrag: false }
  isScrolling = false
}, true)
addEventListener('pointermove', (event) => {
  if (!press || !mm) return
  const to = pointOf(event)
  if (press.isDrag) {
    if (isScrolling) emit('scroll:to', to)
  } else if (Math.hypot(to.x - press.from.x, to.y - press.from.y) >= DRAG * mm) {
    press.isDrag = true
    emit('scroll:begin', 1, { from: press.from, to, isPressed: true })
  }
  if (isScrolling) event.stopImmediatePropagation()
}, true)
for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => {
  if (isScrolling) emit('scroll:end')
  press = null
}, true)
addEventListener('click', (event) => {
  if (!isScrolling || !event.detail) return
  isScrolling = false
  event.preventDefault()
  event.stopImmediatePropagation()
}, true)
addEventListener('dragstart', (event) => event.preventDefault(), true)
addEventListener('wheel', (event) => event.preventDefault(), { capture: true, passive: false })

/** The left and right button turn the pages of a page first. One without gets the arrow keys itself. */
const turn = (by) => {
  const { count, at, turn: go } = pages
  if (at !== null && count > 1) return go(Math.min(count - 1, Math.max(0, at + by)))
  for (const type of ['keydown', 'keyup']) document.dispatchEvent(new KeyboardEvent(type, { key: by < 0 ? 'ArrowLeft' : 'ArrowRight', bubbles: true }))
}
parent.forPage.turn = turn
addEventListener('keydown', (event) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (!by || !event.isTrusted || event.target.matches?.('input')) return
  event.preventDefault()
  event.stopImmediatePropagation()
  turn(by)
}, true)
