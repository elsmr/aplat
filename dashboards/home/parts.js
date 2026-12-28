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
/** Both take a page, like `Recipe` or `Recipe:12`. */
export const opens = (page) => html`data-open="${page}"`
export const holds = (page) => html`data-hold="${page}"`
export const pressed = (isOn) => html`aria-pressed="${String(Boolean(isOn))}"`

export const pill = (text, act, { sign = null, isDark = false } = {}) => html`<button class="pill ${isDark && 'dark'}" ${act}>${sign && icon(sign)}${text}</button>`
export const round = (sign, label, act) => html`<button class="round" aria-label="${label}" ${act}>${icon(sign)}</button>`
/** One line of a choice, with a circle, or a box for something that is done. */
export const option = (name, about, isOn, act, { isBox = false } = {}) => html`<button class="option ${isBox && 'box'}" ${act} ${pressed(isOn)}><i>${isBox && icon('check', 44)}</i><span><b>${name}</b>${about && html`<small>${about}</small>`}</span></button>`
/** Choices without a frame: the chosen one is bold and has a line under it. `actOf` gives the act for each. */
export const tabs = (names, chosen, actOf) => html`<div class="tabs">${names.map((name) => html`<button ${actOf(name)} ${pressed(name === chosen)}>${name}</button>`)}</div>`
/** Turns a list by parts. `at` counts from 0. */
export const pager = (at, count, actOf) => count > 1 && html`<div class="pager">${at > 0 && round('chevron-left', 'Before', actOf(at - 1))}<span>${at + 1} of ${count}</span>${at < count - 1 && round('chevron-right', 'Next', actOf(at + 1))}</div>`
/** Something small to know that opens its page. */
export const glance = (sign, title, about, act) => html`<button class="glance" ${act}>${icon(sign, 76)}<span><b>${title}</b>${about && html`<small>${about}</small>`}</span></button>`
/**
 * Where someone types. Each letter comes to `typed[name](text)` of the view, the black key to `entered[name](text)`. `act` is the word on that key.
 * `isMany` empties it then and keeps the keyboard, for one thing after another. `words` are to choose from.
 */
export const field = (name, { hint, sign = null, act = 'Search', type = 'text', value = '', words = null, isMany = false }) => html`<label class="field">${sign && icon(sign, 60)}<input name="${name}" type="${type}" placeholder="${hint}" value="${value}" enterkeyhint="${act}" autocomplete="off"${isMany && html` data-many`}${words && html` list="words-${name}"`}>${words && html`<datalist id="words-${name}">${words.map((word) => html`<option value="${word}">`)}</datalist>`}</label>`
