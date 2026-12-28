/** What every view draws with. Pure: a view can be tested without a page. */
import { icon as drawIcon } from './icons.js'
import { ageOf } from './things.js'

const SAFE = Symbol('safe')
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const textOf = (value) => (Array.isArray(value) ? value.map(textOf).join('') : value === false || value == null ? '' : value[SAFE] ?? String(value).replace(/[&<>"]/g, (one) => ESCAPES[one]))
/** Texts of the home come from anywhere, so everything is escaped except what this made itself. */
export const html = (parts, ...values) => ({ [SAFE]: String.raw({ raw: parts }, ...values.map(textOf)) })
export const icon = (name, size) => ({ [SAFE]: drawIcon(name, size) })

export const plural = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`
export const countdown = (end) => { const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }
/** A dish by its first word, or not at all: nothing is cut where there is little place. */
const FITS = 11
export const shortOf = (title) => { const [first] = title.split(/\s+/); return first.length <= FITS ? first : 'Dinner' }
/** Which of several timers it is: "Mushroom, step 2", or how long it was. */
export const timerName = ({ name, minutes }) => name || (minutes ? `${minutes} min` : 'Timer')
/** For next to each other: without the dish when it is the same for all, and only the step when there are many. */
export const overTexts = (timers) => {
  const names = timers.map(timerName)
  const [dish] = names[0]?.split(', ') ?? []
  const isSame = names.every((name) => name.startsWith(`${dish}, `))
  return names.map((name) => { const own = isSame ? name.slice(dish.length + 2) : name; return `${own[0].toUpperCase()}${own.slice(1)}${timers.length > 2 ? '' : ' is up'}` })
}
export const overText = (timer) => `${timerName(timer)} is up`
/** These tell a screen without its server how to go on: what counts, and what is over at the end of the day. */
export const ticking = (end, text = countdown(end)) => html`<span data-live="countdown" data-end="${new Date(end).toISOString()}">${text}</span>`
export const today = () => { const now = new Date(); return html`data-until="${new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString()}"` }
/** Since when something is old, or nothing. */
export const old = (oldSince, text = '') => { const age = ageOf(oldSince, new Date()); return age && html`<span class="old ${text && 'after'}">${icon('history', 40)}${age}</span>` }
export const aged = (text, oldSince) => html`${text}${old(oldSince, text)}`

/**
 * What a button does. They go into the tag: `<button ${on('plan', day)}>`, and are the `act` of the pieces below.
 * `on` calls `does.plan(day)` of the view. `fails` is what the page says when that fails, and the screen when there is no server: "Soup is not planned".
 */
export const on = (does, arg = '', fails = null) => html`data-do="${does}" data-arg="${arg}"${fails && html` data-fails="${fails}"`}`
const didNotOpen = (page) => `${page.split(':')[0]} did not open`
/** Both take a page, like `Recipe` or `Recipe:12`. */
export const opens = (page) => html`data-open="${page}"`
/** For a button whose words change by themselves, like a time. A screen keeps what each button says without a server, and would have to store that anew at every change. */
export const leads = (page) => html`${opens(page)} data-fails="${didNotOpen(page)}"`
export const holds = (page) => html`data-hold="${page}"`
export const TIMER_FAILS = 'The timer will not ring'
/** Asks something of a thing, and shows it at once: `actOn('living.heating', 'mode', 'eco', 'The heating did not change')`. */
export const actOn = (name, what, value, fails) => on('act', JSON.stringify([name, what, value]), fails)
/** Without what was open before, so that Back is Home. */
export const goes = (page) => on('go', page, didNotOpen(page))
export const pressed = (isOn) => html`aria-pressed="${String(Boolean(isOn))}"`

export const pill = (text, act, { sign = null, isDark = false } = {}) => html`<button class="pill ${isDark && 'dark'}" ${act}>${sign && icon(sign)}${text}</button>`
export const round = (sign, label, act) => html`<button class="round" aria-label="${label}" ${act}>${icon(sign)}</button>`
export const toggle = (isOn, label, act) => html`<button class="toggle" role="switch" aria-checked="${String(isOn)}" aria-label="${label}" ${act}><i class="switch"><i></i></i></button>`
/** A large slider that stands upright. `slide` says what it changes: `light:kitchen` or `volume:living.music`. */
export const pillar = (level, slide, label, fails) => html`<div class="pillar" data-slide="${slide}" data-fails="${fails}" role="slider" tabindex="0" aria-label="${label}" aria-valuenow="${level}" aria-valuemin="0" aria-valuemax="100"><i style="height:${Math.max(5, level)}%"></i></div>`
/** A number with less and more. */
export const stepper = (text, less, more) => html`<div class="stepper">${round('minus', 'Less', less)}<output>${text}</output>${round('plus', 'More', more)}</div>`
export const percent = (level) => `${level}\u00a0%`
export const degreesOf = (value) => `${value.toFixed(1)}°`
/** One line of a choice, with a circle, or a box for something that is done. */
export const option = (name, about, isOn, act, { isBox = false } = {}) => html`<button class="option ${isBox && 'box'}" ${act} ${pressed(isOn)}><i>${isBox && icon('check', 44)}</i><span><b>${name}</b>${about && html`<small>${about}</small>`}</span></button>`
/** Choices without a frame: the chosen one is bold and has a line under it. `actOf` gives the act for each, `wordsOf` its words when they differ. */
export const tabs = (names, chosen, actOf, wordsOf = (name) => name) => html`<div class="tabs">${names.map((name) => html`<button ${actOf(name)} ${pressed(name === chosen)}>${wordsOf(name)}</button>`)}</div>`
/** Turns a list by parts. `at` counts from 0. */
export const pager = (at, count, actOf) => count > 1 && html`<div class="pager">${at > 0 && round('chevron-left', 'Before', actOf(at - 1))}<span>${at + 1} of ${count}</span>${at < count - 1 && round('chevron-right', 'Next', actOf(at + 1))}</div>`
/** One colour all over, like a photo that is black by mistake, or nothing at all because it did not load. */
const isBare = (canvas) => { const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height); return data.every((one, i) => one === data[i % 4]) }
/** Kept, because waiting for it again would leave every photo white for a moment at each change of the page. */
let paint = null
/** Photos as dots, else every grey becomes black or white. For `drawn`: `pictures` are in the order of what `selector` finds. The kit keeps those it made. One without anything on it becomes the sign of food. */
export const paintAll = async (page, selector, pictures, shades = 2) => {
  const all = [...page.querySelectorAll(selector)]
  if (!all.length) return
  if (!paint) ({ paint } = await import('/kit/picture.js'))
  await Promise.all(all.map(async (canvas, i) => {
    canvas.dataset.picture = pictures[i]
    await paint(canvas, shades)
    if (canvas.isConnected && isBare(canvas)) canvas.outerHTML = `<i class="${canvas.className}">${drawIcon('utensils', 96)}</i>`
  }))
}

/** In letters. A longer title takes both lines. */
const MOST_IN_GLANCE = 19
/** Something small to know that opens its page. */
export const glance = (sign, title, about, act) => { const isLong = typeof title === 'string' && title.length > MOST_IN_GLANCE; return html`<button class="glance ${isLong && 'long'}" ${act}>${icon(sign, 68)}<span><b>${title}</b>${about && !isLong && html`<small>${about}</small>`}</span></button>` }
/**
 * Where someone types. Each letter comes to `typed[name](text)` of the view, the black key to `entered[name](text)`. `act` is the word on that key.
 * `isMany` empties it then and keeps the keyboard, for one thing after another. `words` are to choose from.
 */
export const field = (name, { hint, sign = null, act = 'Search', type = 'text', value = '', words = null, isMany = false }) => html`<label class="field">${sign && icon(sign, 60)}<input name="${name}" type="${type}" placeholder="${hint}" value="${value}" enterkeyhint="${act}" autocomplete="off"${isMany && html` data-many`}${words && html` list="words-${name}"`}>${words && html`<datalist id="words-${name}">${words.map((word) => html`<option value="${word}">`)}</datalist>`}</label>`
