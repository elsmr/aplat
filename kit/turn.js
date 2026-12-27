/** Lists that are longer than their place. On e-ink nothing glides: they turn by whole screens, with one finger up or down, or with the button that says how many more there are. */

/** In CSS pixels. Less can be a finger that rolls. */
const SURE = 45
const STRAIGHT = 1.2

/** Which part of `count` things shows where there is place for so many. `at` is the turn that was asked for, the first is 0. `after` is how many come behind it. */
export const turnOf = (count, places, at = 0) => {
  const turn = Math.max(0, Math.min(at, Math.ceil(count / places) - 1))
  const first = turn * places
  return { turn, first, end: first + places, after: Math.max(0, count - first - places) }
}

/** What a finger that moved so far means: `line` for a control that goes sideways, 1 for the next part, -1 for the one before, null while it is not clear. */
export const meaningOf = (x, y, sure = SURE) => {
  if (Math.abs(y) >= sure && Math.abs(y) > Math.abs(x) * STRAIGHT) return y < 0 ? 1 : -1
  return Math.abs(x) >= sure / 2 && Math.abs(x) >= Math.abs(y) ? 'line' : null
}

/**
 * Calls `turn` with the name in `data-turns` of a list and 1 or -1, once for each finger. A finger that began sideways stays with what it is on.
 * Several fingers are a gesture for the whole page: the event `fingers` ends it.
 */
export const watchTurns = (turn) => {
  let start = null
  const forget = () => { start = null }
  document.addEventListener('pointerdown', ({ target, clientX: x, clientY: y }) => {
    const list = target.closest?.('[data-turns]')
    start = list && { name: list.dataset.turns, x, y }
  })
  document.addEventListener('pointermove', ({ clientX, clientY }) => {
    const meaning = start && meaningOf(clientX - start.x, clientY - start.y)
    if (!meaning) return
    const { name } = start
    forget()
    if (meaning !== 'line') turn(name, meaning)
  })
  for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, forget)
  addEventListener('fingers', forget)
}
