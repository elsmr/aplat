/**
 * Holding, the same on every page: what has `data-hold` gets the event `hold` once when a finger stays on it for about half a second, and lifting then is no click.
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
const count = () => {
  const thing = stillThere(press)
  const { what } = press
  press = null
  if (!thing) return
  isSpent = true
  thing.dispatchEvent(new CustomEvent('hold', { bubbles: true, detail: what }))
}

addEventListener('pointerdown', (event) => {
  forget()
  isSpent = false
  const thing = event.composedPath().find(({ dataset }) => dataset?.hold !== undefined)
  if (thing) press = { thing, what: thing.dataset.hold, x: event.clientX, y: event.clientY, timer: setTimeout(count, STAYS) }
}, true)
addEventListener('pointermove', ({ clientX, clientY }) => { if (press && Math.hypot(clientX - press.x, clientY - press.y) >= TREMBLES) forget() }, true)
for (const end of ['pointerup', 'pointercancel', 'fingers']) addEventListener(end, forget, true)
/** A click without a finger, like one of the page itself, has no `detail`. */
addEventListener('click', (event) => {
  if (!isSpent || !event.detail) return
  event.preventDefault()
  event.stopImmediatePropagation()
}, true)
