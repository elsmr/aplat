/**
 * Scrolling with one finger, the same on every page: an ordinary element with `overflow: auto` that is longer than its place follows the finger, one to one, and stops where it stops.
 * The server puts this into every page before its own scripts, so a page loads nothing. It asks here first, and a finger that scrolls is no mouse for the page: nothing gets pressed or clicked.
 */
const { ipcRenderer } = require('electron')

/** A first finger that turns out to be one of a gesture did not mean to scroll. That is told in the same moment. */
const JUST_NOW = 100
const SIDES = {
  x: { place: 'scrollLeft', all: 'scrollWidth', shown: 'clientWidth', overflow: 'overflowX', pan: 'pan-x' },
  y: { place: 'scrollTop', all: 'scrollHeight', shown: 'clientHeight', overflow: 'overflowY', pan: 'pan-y' },
}

let scrolling = null
let isHeld = false
/** Where everything with a name in `data-scroll` stands that is not at its start. */
const places = new Map()

const deepest = (x, y, root = document) => {
  const found = root.elementFromPoint(x, y)
  return found?.shadowRoot && found.shadowRoot !== root ? deepest(x, y, found.shadowRoot) ?? found : found
}
const above = (element) => element.assignedSlot ?? element.parentElement ?? element.getRootNode().host ?? null
/** The page as a whole scrolls unless it says no, any other element only when it says so. */
const mayScroll = (element, { overflow }) => (element === document.scrollingElement
  ? [document.documentElement, document.body].every((one) => !['hidden', 'clip'].includes(getComputedStyle(one)[overflow]))
  : element !== document.body && ['auto', 'scroll'].includes(getComputedStyle(element)[overflow]))
/** A slider keeps its finger, with `touch-action` as on any touch screen. */
const keepsFinger = (element, { pan }) => {
  const { touchAction } = getComputedStyle(element)
  return !(['auto', 'manipulation'].includes(touchAction) || touchAction.includes(pan)) || (pan === 'pan-x' && element.matches('input[type=range]'))
}
const scrollerAt = (element, side) => {
  if (!element || keepsFinger(element, side)) return null
  return element[side.all] > element[side.shown] + 1 && mayScroll(element, side) ? element : scrollerAt(above(element), side)
}

const nameOf = (element) => element.dataset?.scroll
const named = (name) => document.querySelector(`[data-scroll="${CSS.escape(name)}"]`)
/** Only while something is not at its start. Being watched makes Chromium draw every text anew that a page sets, also to what it was, and then such a page never comes to rest. */
const watch = () => (places.size ? redrawn.observe(document, { childList: true, subtree: true }) : redrawn.disconnect())
const remember = (element) => {
  const { scrollLeft: left, scrollTop: top } = element
  if (!nameOf(element)) return
  if (left || top) places.set(nameOf(element), { element, left, top })
  else places.delete(nameOf(element))
  watch()
}
const move = (to) => {
  const { element, name, side: { place } } = scrolling
  const now = element.isConnected || !name ? element : named(name)
  if (!now) return
  now[place] = to
  remember(now)
}

const follow = (at) => { if (scrolling) move(scrolling.before + scrolling.from - at[scrolling.axis]) }
/** Whether something there scrolls that way. If not, the finger is for the page. */
const begin = ({ from, to, isPressed }) => {
  scrolling = null
  if (isPressed && isHeld) return false
  const axis = Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? 'x' : 'y'
  const side = SIDES[axis]
  const element = scrollerAt(deepest(from.x, from.y), side)
  if (!element) return false
  scrolling = { element, name: nameOf(element), axis, side, from: from[axis], before: element[side.place], endedAt: null }
  follow(to)
  return true
}

ipcRenderer.on('scroll:begin', (_, number, drag) => ipcRenderer.send('scroll:is', number, begin(drag)))
ipcRenderer.on('scroll:to', (_, at) => follow(at))
ipcRenderer.on('scroll:end', () => { if (scrolling) scrolling.endedAt = performance.now() })
addEventListener('fingers', () => {
  if (scrolling?.endedAt && performance.now() - scrolling.endedAt < JUST_NOW) move(scrolling.before)
  scrolling = null
}, true)
addEventListener('pointerdown', () => { isHeld = false }, true)
addEventListener('hold', () => { isHeld = true }, true)

addEventListener('scroll', ({ target }) => { if (target !== document) remember(target) }, true)
/** A page that draws itself anew has new elements, which begin at the start. This comes before anyone sees them. */
const redrawn = new MutationObserver(() => {
  const here = [...document.querySelectorAll('[data-scroll]')]
  for (const name of places.keys()) if (!here.some((element) => nameOf(element) === name)) places.delete(name)
  for (const element of here) {
    const was = places.get(nameOf(element))
    if (!was || was.element === element) continue
    Object.assign(element, { scrollLeft: was.left, scrollTop: was.top })
    remember(element)
  }
  watch()
})
