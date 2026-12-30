/**
 * Holding, the same on every page: what has `data-hold` gets the event `hold` once when a finger stays on it for about half a second, and lifting then is no click.
 * A tap with two fingers does the same at once.
 * The server puts this into every page before its own scripts, so a page loads nothing.
 */

/** The page hears of a finger that stays 300 ms after it landed, see `HOLD` in `server/src/touch.ts`. */
const STAYS = 250
/** In CSS pixels. A finger that moves less than 3 mm never gets here as moving, so this is only for a mouse that trembles. */
const TREMBLES = 8

let press = null
let isSpent = false

const forget = () => {
  clearTimeout(press?.timer)
  press = null
}
/** A page may have drawn the same thing anew under the finger. */
const stillThere = ({ thing, what, x, y }) => [thing, document.elementFromPoint(x, y)?.closest('[data-hold]')].find((one) => one?.isConnected && one.dataset.hold === what)
/** The server hears of it too, for the sound. */
const tell = (thing, what) => {
  thing.dispatchEvent(new CustomEvent('hold', { bubbles: true, detail: what }))
  require('electron').ipcRenderer.send('hold:was')
}
const count = () => {
  const thing = stillThere(press)
  const { what } = press
  press = null
  if (!thing) return
  isSpent = true
  tell(thing, what)
}

addEventListener('pointerdown', (event) => {
  forget()
  isSpent = false
  const thing = event.composedPath().find(({ dataset }) => dataset?.hold !== undefined)
  if (thing) press = { thing, what: thing.dataset.hold, x: event.clientX, y: event.clientY, timer: setTimeout(count, STAYS) }
}, true)
addEventListener('pointermove', ({ clientX, clientY }) => { if (press && Math.hypot(clientX - press.x, clientY - press.y) >= TREMBLES) forget() }, true)
for (const end of ['pointerup', 'pointercancel', 'fingers']) addEventListener(end, forget, true)
/** A slider has the finger itself, with `touch-action` as on any touch screen, so holding it means nothing. */
const isSlider = (element) => element.closest('[role="slider"], input[type="range"]') !== null || getComputedStyle(element).touchAction === 'none'
/** A tap of two fingers is the same without waiting. The server knows it, and tells where the first of them landed. */
const holdAt = (_, { x, y }) => {
  const there = document.elementFromPoint(x, y)
  const thing = there?.closest('[data-hold]')
  if (thing && !isSlider(there)) tell(thing, thing.dataset.hold)
}
if (process.type === 'renderer') require('electron').ipcRenderer.on('hold:at', holdAt)

/** A click without a finger, like one of the page itself, has no `detail`. */
addEventListener('click', (event) => {
  if (!isSpent || !event.detail) return
  event.preventDefault()
  event.stopImmediatePropagation()
}, true)
