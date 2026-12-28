/** What every page needs: asking for data, drawing it when it changes, and buttons. `blocks.js` gives all of this too. */
import { icon as drawIcon } from './icons.js'
import { paint } from './picture.js'
import { watchTurns } from './turn.js'

const aplat = globalThis.aplat ?? (await import('./example.js')).aplat

const AT_FIRST = 900
const FAILED_STAYS = 10_000
/** Upright, low like a 7.5 inch screen, or wide with room for two parts next to each other. In millimetres, because a pixel says nothing. */
const shapeOf = ({ width, height, dpi }) => (height > width ? 'tall' : height / dpi * 25.4 < 120 ? 'low' : 'wide')

/**
 * `aplat.screen` with its `shape` and its size in millimetres: { name, width, height, dpi, shades, touch, isLive, shape, across, down }.
 * One that is not `isLive` fetches a picture every 15 minutes or so, and then a clock is wrong.
 */
export const screen = { ...aplat.screen, isLive: aplat.screen.isLive ?? aplat.screen.touch, shape: shapeOf(aplat.screen), across: aplat.screen.width / aplat.screen.dpi * 25.4, down: aplat.screen.height / aplat.screen.dpi * 25.4 }
/** Does something once: `await call('ha', 'call_service', { ... })`. Fails with the reason in words. */
export const call = (...what) => aplat.call(...what)

const SAFE = Symbol('safe')
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const textOf = (value) => (Array.isArray(value) ? value.map(textOf).join('') : value === false || value == null ? '' : value[SAFE] ?? String(value).replace(/[&<>"]/g, (one) => ESCAPES[one]))
/** Texts come from anywhere, so all is escaped except what `html` made itself. `false`, `null` and `undefined` draw nothing, a list draws each. */
export const html = (parts, ...values) => ({ [SAFE]: String.raw({ raw: parts }, ...values.map(textOf)) })
export const icon = (name) => ({ [SAFE]: drawIcon(name) })

const midnight = (at, later = 0) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + later)
/** A date without a time is midnight here, not in Greenwich. */
export const momentOf = (at) => (at instanceof Date ? at : new Date(typeof at === 'string' && at.length === 10 ? `${at}T00:00` : at))
export const clockOf = (at) => momentOf(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export const dateOf = (at) => momentOf(at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')
/** Like 2026-12-25, here. `later` is in days. */
export const dayOf = (at, later = 0) => midnight(momentOf(at), later).toLocaleDateString('sv')
export const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const ageOf = (at, now) => {
  if (!at) return 'old'
  const then = momentOf(at)
  if (then >= midnight(now)) return `from ${clockOf(then)}`
  return then >= midnight(now, -1) ? 'from yesterday' : `from ${then.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`
}

/** Example answers belong to a moment of their own, else a page of examples would be empty tomorrow. */
const nowOf = (answers) => {
  const all = Object.values(answers)
  const [first] = all
  return aplat.now ?? (first?.at && all.every(({ isSample }) => isSample) ? momentOf(first.at) : new Date())
}

/** Of a question that has no answer yet, or that nobody asked. */
const NONE = { answer: null, problem: null, at: null, isSample: false, age: null, source: null }

/** What someone chose for this page. The server fills in what is usual. */
const choicesHere = () => fetch('choices.json').then((response) => (response.ok ? response.json() : {})).catch(() => ({}))

/** What is being done now, as "name value". A button stays black meanwhile. */
export let busy = []
const busyKey = (name, value) => `${name} ${value ?? ''}`

/**
 * Runs the page. Call it once.
 * - `asks` says what to follow, each with a name of your own: `{ plan: ['norish', 'get_planned_recipes', { from, to }, 300] }`, the last is every how many seconds at least.
 *   It is a function that gets `now` and the answers so far, so that a day changes at midnight and one question can use the answer of another. Leave out with `false`.
 * - `draw` gets the same names, each `{ answer, problem, at, isSample, age, source }`, and `now`. Both also get `choices`: what someone chose, by the names in `choices` of dashboard.json. It gives `html` for `<main>`. `answer` is null until there is one. `age` says since when it is old, null when it is right.
 *   It runs when an answer changes and at every new minute, so it can not count seconds.
 * - `does` has what the buttons do, by name: `{ play: async (id, answers) => call(...) }`. When it fails, the reason stands at the bottom for ten seconds.
 *
 * Gives `{ again }`, to ask and draw again after something that only your page knows of.
 */
export const page = async ({ asks = () => ({}), draw, does = {} }) => {
  const main = document.querySelector('main')
  const root = document.documentElement
  root.style.setProperty('--mm', `${screen.dpi / 25.4}px`)
  root.dataset.shape = screen.shape
  const started = performance.now()
  let answers = {}
  let following = {}
  let shown = ''
  let failed = ''
  let isPressed = false
  let soon
  /** For each list that was turned, by its number on the page: where every part up to this one began. */
  let turned = {}
  const choices = await choicesHere()

  const wanted = () => {
    try {
      return asks(given())
    } catch (error) {
      console.error(error)
      failed = `This page has a mistake: ${error.message}`
      return {}
    }
  }
  const follow = () => {
    const all = wanted()
    for (const [name, { key, stop }] of Object.entries(following)) {
      if (JSON.stringify(all[name]) === key) continue
      stop()
      following = Object.fromEntries(Object.entries(following).filter(([other]) => other !== name))
      if (!all[name]) answers = Object.fromEntries(Object.entries(answers).filter(([other]) => other !== name))
    }
    for (const [name, ask] of Object.entries(all)) {
      if (!ask || following[name]) continue
      const [connection, action, input, every = 300] = ask
      const one = { key: JSON.stringify(ask), stop: () => {} }
      following = { ...following, [name]: one }
      one.stop = aplat.follow(connection, action, input, (news) => {
        answers = { ...answers, [name]: { ...news, source: connection } }
        clearTimeout(soon)
        soon = setTimeout(again)
      }, { every })
    }
  }
  const given = () => {
    const now = nowOf(answers)
    const known = Object.entries(answers).map(([name, one]) => [name, { ...NONE, ...one, answer: one.answer ?? null, age: one.problem && one.answer != null ? ageOf(one.at, now) : null }])
    return new Proxy({ ...Object.fromEntries(known), choices, now }, { get: (all, name) => all[name] ?? NONE })
  }

  /** Draws only what differs, all at once at the start, and never while a finger is on a button: a button that is replaced is not clicked. An `input` with a `name` stays the same one, with what was typed. */
  const show = () => {
    const isWaiting = Object.keys(following).some((name) => !(name in answers))
    if (isPressed || (!shown && isWaiting && performance.now() - started < AT_FIRST)) return
    const next = drawn()
    if (next === shown) return
    const typed = [...main.querySelectorAll('input[name]')]
    const focused = document.activeElement
    main.innerHTML = next
    shown = next
    typed.forEach((field) => main.querySelector(`input[name="${CSS.escape(field.name)}"]`)?.replaceWith(field))
    if (typed.includes(focused)) focused.focus()
    for (const kind of ['.old', '.lost']) sayOnce([...main.querySelectorAll(kind)])
    main.querySelectorAll(TEXTS).forEach((element) => shorten(element))
    main.querySelectorAll('[data-fit]').forEach((list) => { if (!canTurn(list)) fit(list) })
    turning().forEach((list, i) => {
      list.dataset.turns = i
      fit(list, turned[i]?.at(-1) ?? 0)
    })
    main.querySelectorAll('canvas[data-picture]').forEach((canvas) => paint(canvas, screen.shades))
  }
  const turning = () => [...main.querySelectorAll('[data-fit]')].filter(canTurn)
  /** The first part again after the last one with the button, but not with a finger that goes up. */
  const turn = (name, by) => {
    const next = Number(turning()[name]?.dataset.next)
    const before = turned[name] ?? [0]
    const starts = by === 0 ? [0] : by < 0 ? before.slice(0, Math.max(1, before.length - 1)) : next ? [...before, next] : before
    if (starts.length === before.length) return
    turned = { ...turned, [name]: starts }
    isPressed = false
    shown = ' '
    show()
  }
  watchTurns(turn)
  const again = () => {
    follow()
    show()
  }
  const drawn = () => {
    try {
      return textOf(html`${draw(given())}${failed && html`<p class="failed">${icon('circle-alert')}<span>${failed}</span></p>`}`)
    } catch (error) {
      console.error(error)
      return shown || textOf(html`<p class="lost">${icon('circle-alert')}<span>This page has a mistake: ${error.message}</span></p>`)
    }
  }

  const act = async (name, value) => {
    const key = busyKey(name, value)
    if (busy.includes(key)) return
    busy = [...busy, key]
    failed = ''
    show()
    try {
      await does[name](value, given())
    } catch (error) {
      failed = error.message
      setTimeout(() => { failed = ''; show() }, FAILED_STAYS)
    }
    busy = busy.filter((other) => other !== key)
    again()
  }
  document.addEventListener('pointerdown', () => { isPressed = true })
  for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, () => { isPressed = false; setTimeout(show) })
  document.addEventListener('hold', () => { isPressed = false })
  document.addEventListener('click', ({ target }) => {
    const more = target.closest('[data-more]')
    if (more) turn(more.closest('[data-turns]').dataset.turns, Number(more.dataset.more))
    const button = target.closest('[data-does]')
    if (button) act(button.dataset.does, button.dataset.value)
  })

  const everyMinute = () => {
    again()
    setTimeout(everyMinute, 60_000 - Date.now() % 60_000)
  }
  await Promise.all([500, 650].map((weight) => document.fonts.load(`${weight} 20px Inter`)))
  everyMinute()
  setTimeout(show, AT_FIRST)
  return { again }
}

/** One app that is away is one thing to know, also when five blocks use it. */
const sayOnce = (marks) => marks.filter(({ dataset }, i) => marks.findIndex((other) => other.dataset.source === dataset.source) < i).forEach((mark) => mark.remove())

const TEXTS = 'h1, h2, p, small, strong, b, .text'
const linesOf = (element) => {
  const range = document.createRange()
  range.selectNodeContents(element)
  return Math.round(range.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight))
}
/** The first letters of a text, up to the end of a word. */
const startOf = (text, count) => `${text.slice(0, count).replace(/(?<=\S)\s+\S*$/, '').replace(/[\s,.;:–-]+$/, '')}…`
/** Ends a text with … when it has more lines than `--lines` of its style. Its longest parts give way, so a time next to a name stays. */
const shorten = (element, most = Number(getComputedStyle(element).getPropertyValue('--lines'))) => {
  if (linesOf(element) <= most) return
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const parts = []
  while (walker.nextNode()) parts.push({ node: walker.currentNode, text: walker.currentNode.data })
  const cutTo = (count) => parts.forEach(({ node, text }) => { node.data = text.length > count ? startOf(text, count) : text })
  let [fits, over] = [1, Math.max(...parts.map(({ text }) => text.length))]
  while (over - fits > 1) {
    const half = Math.floor((fits + over) / 2)
    cutTo(half)
    if (linesOf(element) > most) over = half
    else fits = half
  }
  cutTo(fits)
}

/** On a screen that one can touch, a long list turns. A cell of a table is too small for that. */
const canTurn = (list) => screen.touch && list.dataset.fit !== 'counted' && list.closest('.list, .timeline') !== null

/** Begins with item `from`, takes away from the end what does not fit, and says how many those were. The last one that stays gets shorter instead. */
const fit = (list, from = 0) => {
  const isOver = () => list.scrollHeight > list.clientHeight + 1
  const items = [...list.children]
  const start = from < items.length ? from : 0
  items.slice(0, start).forEach((item) => item.remove())
  if (!start && !isOver()) return
  const more = document.createElement('li')
  more.className = 'more'
  const say = canTurn(list) ? more.appendChild(Object.assign(document.createElement('button'), { className: 'row' })) : more
  const tell = (left) => {
    say.textContent = left ? `${left} more` : 'Back to the first'
    if (say !== more) say.dataset.more = left ? 1 : 0
  }
  tell(0)
  if (list.dataset.fit !== 'counted') list.append(more)
  for (let left = items.length - 1; left > start && isOver(); left--) {
    items[left].remove()
    list.dataset.next = left
    tell(items.length - left)
  }
  if (!start && !list.dataset.next) more.remove()
  for (let lines = 2; lines > 0 && isOver(); lines--) items[start].querySelectorAll(TEXTS).forEach((element) => shorten(element, lines))
  if (isOver()) items[start].querySelector('small')?.remove()
}
