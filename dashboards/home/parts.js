/** What every view draws with. Pure: a view can be tested without a page. */
import { icon as drawIcon } from './icons.js'
import { ageOf } from './things.js'

const SAFE = Symbol('safe')
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const textOf = (value) => (Array.isArray(value) ? value.map(textOf).join('') : value === false || value == null ? '' : value[SAFE] ?? String(value).replace(/[&<>"]/g, (one) => ESCAPES[one]))
/** Texts of the home come from anywhere, so everything is escaped except what this made itself. */
export const html = (parts, ...values) => ({ [SAFE]: String.raw({ raw: parts }, ...values.map(textOf)) })
export const icon = (name, size) => ({ [SAFE]: drawIcon(name, size) })

const BOLT = 'M10 0 0 17h7L5 30 16 12H9z'
const clip = (name, from, to) => html`<clipPath id="${name}"><rect x="${from}" width="${to - from}" height="56"/></clipPath>`
/** How wide a digit is in the mark of the battery. */
const DIGIT = 26
/** Where the charge ends: never through a digit or the sign beside them. The number says exactly how much it is. */
const edgeOf = (percent, digits, middle, hasSign) => {
  const width = percent * 1.08
  const between = Array.from({ length: digits - 1 }, (_, i) => middle + (i + 1 - digits / 2) * DIGIT)
  const [first, last] = [middle - digits / 2 * DIGIT - 3, middle + digits / 2 * DIGIT + 3]
  if (width <= first || width >= (hasSign ? 95 : last)) return width
  return [first, ...between, last, ...(hasSign ? [95] : [])].reduce((best, one) => (Math.abs(one - width) < Math.abs(best - width) ? one : best))
}
/** The light part of something that has a level, in the form of `path`, behind what is black. In pixels of the element around it. */
export const rest = (path) => html`<i class="rest" style="clip-path:path('${path}')"></i>`
/** A path with every number, but no flag of an arc, `by` times as large. */
const scaled = (parts, by) => parts.map(([letter, ...numbers]) => `${letter}${numbers.map((one) => (typeof one === 'string' ? one : (one * by).toFixed(2))).join(' ')}`).join('')
const box = (left, top, right, bottom, r) => [['M', left + r, top], ['H', right - r], ['A', r, r, '0', '0', '1', right, top + r], ['V', bottom - r], ['A', r, r, '0', '0', '1', right - r, bottom], ['H', left + r], ['A', r, r, '0', '0', '1', left, bottom - r], ['V', top + r], ['A', r, r, '0', '0', '1', left + r, top], ['Z']]
/** A battery with its number inside, black as far as it is charged. */
export const batteryMark = ({ percent, isLow, isCharging }, height) => {
  const [text, middle] = [String(percent), isLow || isCharging ? 42 : 54]
  const edge = percent >= 100 ? 120 : edgeOf(percent, text.length, middle, isLow || isCharging)
  const id = `charge-${percent}-${height}-${Boolean(isCharging)}`
  const [width, body, knob] = [Math.round(height * 120 / 56), box(1, 1, 107, 55, 16), box(110, 18, 117, 38, 3.5)]
  const inside = (colour) => html`<g fill="${colour}"><text class="${text.length > 2 && isCharging && 'tight'}" x="${middle}" y="42" fill="${colour}">${text}</text>${isCharging && html`<path d="${BOLT}" transform="translate(77 13)"/>`}${isLow && html`<path d="M81 13h9l-1.500 18h-6zM81.500 36h8v7h-8z"/>`}</g>`
  return html`<span class="battery" style="width:${width}px;height:${height}px" role="img" aria-label="Battery ${text}">${percent < 100 && rest(scaled([...body, ...knob], height / 56))}<svg width="${width}" height="${height}" viewBox="0 0 120 56"><defs>${clip(`${id}-in`, 0, edge)}${clip(`${id}-out`, edge, 120)}</defs>
    <g clip-path="url(#${id}-in)"><path d="${scaled([...body, ...knob], 1)}"/>${inside('#fff')}</g><g clip-path="url(#${id}-out)">${inside('#000')}</g></svg></span>`
}
const fan = (radius, top) => { const [x, y] = [radius * 0.7282, radius * 0.6853]; return [['M', 12, 21.3 - top], ['L', 12 - x, 21.3 - y - top], ['A', radius, radius, '0', '0', '1', 12 + x, 21.3 - y - top], ['Z']] }
/** The connection as a fan: full when it is good, half when it is weak, with a cross when something does not answer. */
export const connectionMark = (state, size) => {
  const [height, whole] = [Math.round(size * 0.7125), fan(16, 4.4)]
  return html`<span class="connection" style="width:${size}px;height:${height}px" role="img" aria-label="Connection">${state !== 'good' && rest(scaled(whole, size / 24))}<svg width="${size}" height="${height}" viewBox="0 0 24 17.1">
    ${state === 'off' ? html`<path d="m9.700 4.400 4.600 4.600m0-4.600-4.600 4.600" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>` : html`<path d="${scaled(state === 'good' ? whole : fan(8.8, 4.4), 1)}"/>`}</svg></span>`
}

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
