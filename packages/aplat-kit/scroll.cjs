/**
 * One finger on what is longer than its place, the same on every page. An ordinary element with `overflow: auto` turns to its next whole rows, and dots beside it say where one is.
 * With `scroll-snap-type: none` it follows the finger instead, one to one, and stops where it stops. So does the page as a whole.
 * The server puts this into every page before its own scripts, so a page loads nothing. It asks here first, and a finger that moves a list is no mouse for the page: nothing gets pressed or clicked.
 */

/** A first finger that turns out to be one of a gesture did not mean to scroll. That is told in the same moment. */
const JUST_NOW = 100
const SIDES = {
  x: { place: 'scrollLeft', all: 'scrollWidth', shown: 'clientWidth', overflow: 'overflowX', pan: 'pan-x', start: 'left', size: 'width', line: 'clientLeft' },
  y: { place: 'scrollTop', all: 'scrollHeight', shown: 'clientHeight', overflow: 'overflowY', pan: 'pan-y', start: 'top', size: 'height', line: 'clientTop' },
}
/** A finger that goes over this part of the list turns it before it lifts. */
const TURNS_AFTER = 1 / 4
/** What is never cut, besides what has text of its own or `break-inside: avoid`. */
const WHOLE = 'li, button, a, label, p, figure, tr'
const HEADS = 'h1, h2, h3, h4, h5, h6'
/** In millimetres. What is pressed is much larger than the dots. */
const TARGET = 10.5
const MARGIN = 12.4
const DOT = 2
const APART = 4.6
const MOST_DOTS = 9

/** What stands beside each other is one row, and a head goes with what is under it. `boxes` are `{ from, to, isHead }`. */
const rowsOf = (boxes) => boxes.toSorted((a, b) => a.from - b.from).reduce((rows, box) => {
  const last = rows.at(-1)
  if (last && (last.isHead || box.from < last.to - 1)) rows.splice(-1, 1, { ...box, from: last.from, to: Math.max(last.to, box.to) })
  else rows.push(box)
  return rows
}, [])
/** What shows after each turn, as `{ from, to }`. Only a row that is longer than the place is cut. The last rows show with as many before them as fit. */
const pagesOf = (rows, place) => {
  // One that has no height yet, or none left.
  if (place < 1) return []
  const parts = rows.flatMap(({ from, to }) => Array.from({ length: Math.max(1, Math.ceil((to - from) / place)) }, (_, i) => ({ from: from + i * place, to: Math.min(to, from + (i + 1) * place) })))
  if (!parts.length) return []
  const end = Math.max(...parts.map(({ to }) => to))
  const last = parts.find(({ from }) => end - from <= place).from
  const pagesFrom = (from) => {
    if (from >= last) return [{ from, to: end }]
    const { to } = parts.findLast((part) => part.from >= from && part.to <= from + place)
    return [{ from, to }, ...pagesFrom(Math.min(last, parts.find((part) => part.from >= to - 1 && part.from > from).from))]
  }
  return pagesFrom(parts[0].from)
}

const LOOK = `
  :host { all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important }
  button { all: unset; position: absolute; translate: -50% -50%; box-sizing: border-box; min-width: calc(${TARGET} * var(--mm)); min-height: calc(${TARGET} * var(--mm)); display: flex; align-items: center; justify-content: center; gap: calc(${APART - DOT} * var(--mm)); pointer-events: auto; font: 600 calc(4.4 * var(--mm))/1 system-ui; font-variant-numeric: tabular-nums; white-space: nowrap }
  .y { flex-direction: column; min-height: calc(${2 * TARGET} * var(--mm)) } .x { min-width: calc(${2 * TARGET} * var(--mm)) }
  i { box-sizing: border-box; width: calc(${DOT} * var(--mm)); height: calc(${DOT} * var(--mm)); border: calc(.35 * var(--mm)) solid; border-radius: 50% } .on { background: currentColor }`

/** `mm` is a millimetre in pixels on a screen that one can touch, else null. */
const start = ({ ipcRenderer, webFrame }, mm) => {
  webFrame.insertCSS('::-webkit-scrollbar { display: none }', { cssOrigin: 'user' })
  if (mm) webFrame.insertCSS('* { scroll-snap-type: both mandatory }', { cssOrigin: 'user' })

  let scrolling = null
  let isHeld = false
  /** Where everything with a name in `data-scroll` stands that is not at its start. */
  const places = new Map()
  /** What turns now, as `turnsOf` gives it. */
  let turning = []
  let marks = ''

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
  const isLong = (element, side) => element[side.all] > element[side.shown] + 1 && mayScroll(element, side)
  const scrollerAt = (element, side) => {
    if (!element || keepsFinger(element, side)) return null
    return isLong(element, side) ? element : scrollerAt(above(element), side)
  }

  const nameOf = (element) => element.dataset?.scroll
  const named = (name) => document.querySelector(`[data-scroll="${CSS.escape(name)}"]`)
  const remember = (element) => {
    const { scrollLeft: left, scrollTop: top } = element
    if (!nameOf(element)) return
    if (left || top) places.set(nameOf(element), { element, left, top })
    else places.delete(nameOf(element))
  }

  /** Sideways only when it is not too high as well. */
  const sideOf = (element) => ['y', 'x'].find((axis) => isLong(element, SIDES[axis]) && ['both', axis].includes(getComputedStyle(element).scrollSnapType.split(' ')[0]))
  const boxesIn = (element, { start: from, size }, zero, place) => [...element.children].flatMap((child) => {
    const box = child.getBoundingClientRect()
    const isLeaf = !child.children.length || child.matches('svg')
    const { breakInside, breakAfter } = getComputedStyle(child)
    const isWhole = child.matches(`${WHOLE}, ${HEADS}`) || breakInside.startsWith('avoid') || [...child.childNodes].some((one) => one.nodeType === 3 && one.data.trim())
    if (!isLeaf && !(isWhole && box[size] <= place)) return boxesIn(child, { start: from, size }, zero, place)
    return box[size] ? [{ from: Math.round(box[from] - zero), to: Math.round(box[from] + box[size] - zero), isHead: child.matches(HEADS) || breakAfter.startsWith('avoid') }] : []
  })
  const shiftOf = ({ style: { translate } }) => Math.abs(translate.split(' ').map(parseFloat).findLast(Boolean) ?? 0)
  /** Beside a list only where the page has nothing. */
  const isFree = (element, x, y) => x < innerWidth && y < innerHeight && [-1, 0, 1].every((by) => { const there = document.elementFromPoint(x, y + by * mm * TARGET / 2); return there === host || there?.contains(element) })
  const spotOf = (element, axis) => {
    const { left, right, top, bottom } = element.getBoundingClientRect()
    const by = axis === 'y' ? [0, shiftOf(element)] : [shiftOf(element), 0]
    const [middleX, middleY] = [(left + right) / 2 + by[0], (top + bottom) / 2 + by[1]]
    const beside = axis === 'y' ? { x: right + Math.min(innerWidth - right, MARGIN * mm) / 2, y: middleY } : { x: middleX, y: bottom + Math.min(innerHeight - bottom, MARGIN * mm) / 2 }
    const room = axis === 'y' ? innerWidth - right : innerHeight - bottom
    return room >= TARGET * mm && isFree(element, beside.x, beside.y) ? { ...beside, isBeside: true } : { x: middleX, y: bottom + by[1] - TARGET * mm / 2, isBeside: false }
  }
  /** How it turns, null when it follows the finger or has no more than one page. */
  const turnsOf = (element) => {
    const axis = sideOf(element)
    if (!axis) return null
    const side = SIDES[axis]
    const spot = spotOf(element, axis)
    const place = element[side.shown] - (axis === 'y' && !spot.isBeside ? Math.round(TARGET * mm) : 0)
    const rows = rowsOf(boxesIn(element, side, element.getBoundingClientRect()[side.start] + element[side.line] - element[side.place], place))
    const pages = pagesOf(rows.map((row, i) => (i ? row : { ...row, from: 0 })), place)
    const far = pages.map(({ from }) => Math.abs(Math.min(from, element[side.all] - element[side.shown]) - element[side.place]))
    return pages.length > 1 ? { element, axis, side, spot, pages, at: far.indexOf(Math.min(...far)) } : null
  }
  /** Rows that would be cut are not seen. At its end a list cannot go as far as its last page begins, so it moves up for the rest. */
  const show = ({ element, axis, side, pages, at }) => {
    const { from, to } = pages[at]
    if (element[side.place] !== from) element[side.place] = from
    const over = from - element[side.place]
    const behind = element[side.shown] - over - (to - from)
    element.style.clipPath = axis === 'y' ? `inset(${over}px 0 ${behind}px)` : `inset(0 ${behind}px 0 ${over}px)`
    element.style.translate = !over ? '' : axis === 'y' ? `0 ${-over}px` : `${-over}px`
    remember(element)
  }
  const host = document.createElement('div')
  const root = host.attachShadow({ mode: 'open' })
  const drawMarks = () => {
    const { left, top } = host.getBoundingClientRect()
    const next = turning.map(({ element, axis, spot, pages, at }) => `<button class="${axis === 'y' && spot.isBeside ? 'y' : 'x'}" style="left:${Math.round(spot.x - left)}px;top:${Math.round(spot.y - top)}px;color:${getComputedStyle(element).color}">${
      pages.length > MOST_DOTS ? `${at + 1}/${pages.length}` : pages.map((_, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('')}</button>`).join('')
    if (next === marks) return
    marks = next
    root.innerHTML = `<style>${LOOK}</style>${next}`
  }
  /** Turns what is longer than its place to the page that is nearest. It comes before anyone sees what was drawn. */
  const settle = () => {
    if (!mm) return
    const before = turning
    turning = [...document.querySelectorAll('body *')].map(turnsOf).filter(Boolean)
    for (const { element } of before) if (!turning.some((one) => one.element === element)) Object.assign(element.style, { clipPath: '', translate: '' })
    if (turning.length && !host.isConnected) document.documentElement.append(host)
    turning.forEach(show)
    drawMarks()
  }
  /** `isSwipe` when a finger went over the list, and did not tap its dots. */
  const turn = (element, by, isSwipe = false) => {
    const one = turning.find((other) => other.element === element)
    if (!one?.pages[one.at + by]) return
    ipcRenderer.send('scroll:turned', isSwipe)
    turning = turning.map((other) => (other === one ? { ...one, at: one.at + by } : other))
    show({ ...one, at: one.at + by })
    drawMarks()
  }

  /** A finger on its dots, or where a row was left out, is on the list too. */
  const turningAt = ({ x, y }, way) => {
    const there = deepest(x, y)
    return turning.find(({ element, axis, spot }) => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      const reach = mm * TARGET / 2
      return axis === way && (host.contains(there) || root.contains(there) || there?.contains(element)) && x >= Math.min(left, spot.x - reach) && x <= Math.max(right, spot.x + reach) && y >= Math.min(top, spot.y - reach) && y <= Math.max(bottom, spot.y + reach)
    })?.element
  }
  const here = ({ element, name }) => (element.isConnected || !name ? element : named(name))
  const move = (to) => {
    const now = here(scrolling)
    if (!now) return
    now[scrolling.side.place] = to
    remember(now)
  }
  const turnOnce = () => {
    if (scrolling.hasTurned) return
    scrolling.hasTurned = true
    turn(here(scrolling), Math.sign(scrolling.moved), true)
  }
  const follow = (at) => {
    if (!scrolling) return
    scrolling.moved = scrolling.from - at[scrolling.axis]
    if (!scrolling.turns) move(scrolling.before + scrolling.moved)
    else if (Math.abs(scrolling.moved) >= here(scrolling)?.[scrolling.side.shown] * TURNS_AFTER) turnOnce()
  }
  /** Whether something there scrolls that way. If not, the finger is for the page. */
  const begin = ({ from, to, isPressed }) => {
    scrolling = null
    if (isPressed && isHeld) return false
    const axis = Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? 'x' : 'y'
    const side = SIDES[axis]
    const element = scrollerAt(deepest(from.x, from.y), side) ?? turningAt(from, axis)
    if (!element) return false
    scrolling = { element, name: nameOf(element), axis, side, from: from[axis], before: element[side.place], first: from[axis] - to[axis], turns: turning.some((one) => one.element === element && one.axis === axis), hasTurned: false, endedAt: null }
    follow(to)
    return true
  }
  /** One that came back changed its mind. */
  const end = () => {
    if (!scrolling) return
    scrolling.endedAt = performance.now()
    if (scrolling.turns && scrolling.moved / scrolling.first > 1 / 2) turnOnce()
  }

  ipcRenderer.on('scroll:begin', (_, number, drag) => ipcRenderer.send('scroll:is', number, begin(drag)))
  ipcRenderer.on('scroll:to', (_, at) => follow(at))
  ipcRenderer.on('scroll:end', end)
  addEventListener('fingers', () => {
    if (scrolling?.endedAt && performance.now() - scrolling.endedAt < JUST_NOW) {
      move(scrolling.before)
      settle()
    }
    scrolling = null
  }, true)
  addEventListener('pointerdown', () => { isHeld = false }, true)
  addEventListener('hold', () => { isHeld = true }, true)

  root.addEventListener('mousedown', (event) => event.preventDefault())
  /** The half that was pressed says which way, and at an end there is only one. */
  root.addEventListener('click', ({ target, clientX, clientY }) => {
    const button = target.closest('button')
    const { element, pages, at } = turning[[...root.querySelectorAll('button')].indexOf(button)]
    const { left, top, width, height } = button.getBoundingClientRect()
    const isBack = button.className === 'y' ? clientY < top + height / 2 : clientX < left + width / 2
    turn(element, at === 0 ? 1 : at === pages.length - 1 || isBack ? -1 : 1)
  })
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'click']) host.addEventListener(type, (event) => event.stopPropagation())

  addEventListener('scroll', ({ target }) => {
    if (target === document) return
    remember(target)
    if (turning.some(({ element }) => element === target)) settle()
  }, true)
  /** A page that draws itself anew has new elements, which begin at the start. This comes before anyone sees them. */
  const redrawn = new MutationObserver(() => {
    const now = [...document.querySelectorAll('[data-scroll]')]
    for (const name of places.keys()) if (!now.some((element) => nameOf(element) === name)) places.delete(name)
    for (const element of now) {
      const was = places.get(nameOf(element))
      if (!was || was.element === element) continue
      Object.assign(element, { scrollLeft: was.left, scrollTop: was.top })
      remember(element)
    }
    settle()
  })
  /** Being watched makes Chromium draw every text anew that a page sets, also to what it was. `page.ts` tells nobody of a picture that is the same. */
  redrawn.observe(document, { childList: true, subtree: true })
  if (!mm) return
  host.style.setProperty('--mm', `${mm}px`)
  /** Styles, photos and letters can come later. */
  addEventListener('load', settle, true)
  document.fonts.addEventListener('loadingdone', settle)
}

module.exports = { pagesOf, rowsOf }
if (process.type === 'renderer') start(require('electron'), Number(process.argv.find((one) => one.startsWith('--finger-mm='))?.split('=')[1]) || null)
