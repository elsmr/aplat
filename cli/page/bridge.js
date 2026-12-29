/* global openDemo, dashboard, always, look, css, measure */
/**
 * Runs before the scripts of a page, and is there what the server and its preload are for a page on a screen: Demo as `home` and `aplat`,
 * lists that turn, holding and the keyboard. `dev.ts` puts the names above in front of it.
 */
const { screen, state, now, tell, isShifted, changed, smallest } = parent.forPage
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

const demo = openDemo({ dashboard, screen, state, now, store, say: tell })
Object.assign(window, { home: demo.home, aplat: { ...demo.aplat, clean: () => parent.forPage.clean() } })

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

/** The files of the kit that every page gets talk to the server of a screen. Here this answers them. */
const heard = new Map()
const emit = (what, ...more) => heard.get(what)?.(null, ...more)
let isScrolling = false
const mm = screen.touch ? screen.dpi / 25.4 : null
const electron = {
  webFrame: { insertCSS: addStyle },
  ipcRenderer: {
    on: (what, fn) => heard.set(what, fn),
    send: (what, _, answer) => { if (what === 'scroll:is') isScrolling = answer },
    invoke: async (what) => (what === 'keys:open' ? { look, layout: 'QWERTY', mm, hears: false } : undefined),
  },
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
  const { count, at, turn: go } = demo.pages()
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
