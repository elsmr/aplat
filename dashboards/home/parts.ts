/** What every view draws with. Pure: a view can be tested without a page. */
import { icon as drawIcon } from './icons.ts'
import { ageOf } from './things.ts'

const SAFE = Symbol('safe')
export type Html = { readonly [SAFE]: string }
/** What can stand in `html`. Nothing is drawn of false, null and undefined. */
export type Part = Html | string | number | boolean | null | undefined | readonly Part[]
const isHtml = (value: Part): value is Html => typeof value === 'object' && value !== null && SAFE in value
const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
export const textOf = (value: Part): string => (isHtml(value) ? value[SAFE] : Array.isArray(value) ? value.map(textOf).join('') : value === false || value == null ? '' : String(value).replace(/[&<>"]/g, (one) => ESCAPES[one]))
/** Texts of the home come from anywhere, so everything is escaped except what this made itself. */
export const html = (parts: TemplateStringsArray, ...values: readonly Part[]): Html => ({ [SAFE]: String.raw({ raw: parts }, ...values.map(textOf)) })
export const icon = (name: string, size?: number): Html => ({ [SAFE]: drawIcon(name, size) })

const BOLT = 'M10 0 0 17h7L5 30 16 12H9z'
const clip = (name: string, from: number, to: number) => html`<clipPath id="${name}"><rect x="${from}" width="${to - from}" height="56"/></clipPath>`
/** How wide a digit is in the mark of the battery. */
const DIGIT = 26
/** Where the charge ends: never through a digit or the sign beside them. The number says exactly how much it is. */
const edgeOf = (percent: number, digits: number, middle: number, hasSign: boolean) => {
  const width = percent * 1.08
  const between = Array.from({ length: digits - 1 }, (_, i) => middle + (i + 1 - digits / 2) * DIGIT)
  const [first, last] = [middle - digits / 2 * DIGIT - 3, middle + digits / 2 * DIGIT + 3]
  if (width <= first || width >= (hasSign ? 95 : last)) return width
  return [first, ...between, last, ...(hasSign ? [95] : [])].reduce((best, one) => (Math.abs(one - width) < Math.abs(best - width) ? one : best))
}
/** The light part of something that has a level, in the form of `path`, behind what is black. In pixels of the element around it. */
export const rest = (path: string) => html`<i class="rest" style="clip-path:path('${path}')"></i>`
/** A battery with its number inside, black as far as it is charged. */
export const batteryMark = ({ percent, isLow = false, isCharging = false }: { percent: number, isLow?: boolean, isCharging?: boolean }, height: number) => {
  const [text, middle] = [String(percent), isLow || isCharging ? 42 : 54]
  const edge = percent >= 100 ? 108 : edgeOf(percent, text.length, middle, isLow || isCharging)
  const id = `charge-${percent}-${height}-${Boolean(isCharging)}`
  const inside = (colour: string) => html`<g fill="${colour}"><text class="${text.length > 2 && isCharging && 'tight'}" x="${middle}" y="42" fill="${colour}">${text}</text>${isCharging && html`<path d="${BOLT}" transform="translate(77 13)"/>`}${isLow && html`<path d="M81 13h9l-1.500 18h-6zM81.500 36h8v7h-8z"/>`}</g>`
  return html`<svg class="battery" width="${Math.round(height * 120 / 56)}" height="${height}" viewBox="0 0 120 56" role="img" aria-label="Battery ${text}"><defs>${clip(`${id}-in`, 0, edge)}${clip(`${id}-out`, edge, 120)}</defs>
    <rect x="3" y="3" width="102" height="50" rx="14" fill="#fff" stroke="#000" stroke-width="${isLow ? 6 : 4}"/><g clip-path="url(#${id}-in)"><rect x="1" y="1" width="106" height="54" rx="16"/>${inside('#fff')}</g><g clip-path="url(#${id}-out)">${inside('#000')}</g><path d="M113 20v16" stroke="#000" stroke-width="7" stroke-linecap="round"/></svg>`
}
const FAN = 'M12 20.500 1.180 9.890A15.150 15.150 0 0 1 22.820 9.890z'
/** The connection as a fan: full when it is good, half when it is weak, with a cross when something does not answer. */
export const connectionMark = (state: string, size: number) => html`<svg class="connection" width="${size}" height="${Math.round(size * 0.7125)}" viewBox="0 4.4 24 17.1" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Connection"><path d="${FAN}" fill="${state === 'good' ? 'currentColor' : 'none'}"/>${state === 'weak' && html`<path d="M12 20.500 6.400 15A7.850 7.850 0 0 1 17.600 15z" fill="currentColor"/>`}${state === 'off' && html`<path d="m9.700 8.800 4.600 4.600m0-4.600-4.600 4.600" stroke-width="2.200"/>`}</svg>`

export const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`
export const countdown = (end: number) => { const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }
/** A dish by its first word, or not at all: nothing is cut where there is little place. */
const FITS = 11
export const shortOf = (title: string) => { const [first] = title.split(/\s+/); return first.length <= FITS ? first : 'Dinner' }
export type Timer = { end: number, minutes?: number, name?: string }
/** Which of several timers it is: "Mushroom, step 2", or how long it was. */
export const timerName = ({ name, minutes }: Omit<Timer, 'end'>) => name || (minutes ? `${minutes} min` : 'Timer')
/** For next to each other: without the dish when it is the same for all, and only the step when there are many. */
export const overTexts = (timers: readonly Omit<Timer, 'end'>[]) => {
  const names = timers.map(timerName)
  const [dish] = names[0]?.split(', ') ?? []
  const isSame = names.every((name) => name.startsWith(`${dish}, `))
  return names.map((name) => { const own = isSame ? name.slice(dish.length + 2) : name; return `${own[0].toUpperCase()}${own.slice(1)}${timers.length > 2 ? '' : ' is up'}` })
}
export const overText = (timer: Omit<Timer, 'end'>) => `${timerName(timer)} is up`
/** These tell a screen without its server how to go on: what counts, and what is over at the end of the day. */
export const ticking = (end: number, text = countdown(end)) => html`<span data-live="countdown" data-end="${new Date(end).toISOString()}">${text}</span>`
export const today = () => { const now = new Date(); return html`data-until="${new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString()}"` }
/** Since when something is old, or nothing. */
type Moment = string | null | undefined
export const old = (oldSince: Moment, text: Part = '') => { const age = ageOf(oldSince, new Date()); return age && html`<span class="old ${text && 'after'}">${icon('history', 40)}${age}</span>` }
export const aged = (text: Part, oldSince: Moment) => html`${text}${old(oldSince, text)}`

/**
 * What a button does. They go into the tag: `<button ${on('plan', day)}>`, and are the `act` of the pieces below.
 * `on` calls `does.plan(day)` of the view. `fails` is what the page says when that fails, and the screen when there is no server: "Soup is not planned".
 */
export const on = (does: string, arg: string | number = '', fails: string | null = null) => html`data-do="${does}" data-arg="${arg}"${fails && html` data-fails="${fails}"`}`
const didNotOpen = (page: string) => `${page.split(':')[0]} did not open`
/** Both take a page, like `Recipe` or `Recipe:12`. */
export const opens = (page: string) => html`data-open="${page}"`
/** For a button whose words change by themselves, like a time. A screen keeps what each button says without a server, and would have to store that anew at every change. */
export const leads = (page: string) => html`${opens(page)} data-fails="${didNotOpen(page)}"`
export const holds = (page: string) => html`data-hold="${page}"`
export const TIMER_FAILS = 'The timer will not ring'
/** Asks something of a thing, and shows it at once: `actOn('living.heating', 'mode', 'eco', 'The heating did not change')`. */
export const actOn = (name: string, what: string, value: unknown, fails: string) => on('act', JSON.stringify([name, what, value]), fails)
/** Without what was open before, so that Back is Home. */
export const goes = (page: string) => on('go', page, didNotOpen(page))
export const pressed = (isOn: unknown) => html`aria-pressed="${String(Boolean(isOn))}"`

export const pill = (text: Part, act: Html, { sign = null, isDark = false }: { sign?: string | null, isDark?: boolean } = {}) => html`<button class="pill ${isDark && 'dark'}" ${act}>${sign && icon(sign)}${text}</button>`
export const round = (sign: string, label: string, act: Html) => html`<button class="round" aria-label="${label}" ${act}>${icon(sign)}</button>`
export const toggle = (isOn: boolean, label: string, act: Html) => html`<button class="toggle" role="switch" aria-checked="${String(isOn)}" aria-label="${label}" ${act}><i class="switch"><i></i></i></button>`
/** A large slider that stands upright. `slide` says what it changes: `light:kitchen` or `volume:living.music`. */
export const pillar = (level: number, slide: string, label: string, fails: string) => html`<div class="pillar" data-slide="${slide}" data-fails="${fails}" role="slider" tabindex="0" aria-label="${label}" aria-valuenow="${level}" aria-valuemin="0" aria-valuemax="100"><i style="height:${Math.max(5, level)}%"></i></div>`
/** A number with less and more. */
export const stepper = (text: Part, less: Html, more: Html) => html`<div class="stepper">${round('minus', 'Less', less)}<output>${text}</output>${round('plus', 'More', more)}</div>`
export const percent = (level: number) => `${level}\u00a0%`
export const degreesOf = (value: number) => `${value.toFixed(1)}°`
/** One line of a choice, with a circle, or a box for something that is done. */
export const option = (name: Part, about: Part, isOn: boolean, act: Part, { isBox = false } = {}) => html`<button class="option ${isBox && 'box'}" ${act} ${pressed(isOn)}><i>${isBox && icon('check', 44)}</i><span><b>${name}</b>${about && html`<small>${about}</small>`}</span></button>`
/** Choices without a frame: the chosen one is bold and has a line under it. `actOf` gives the act for each, `wordsOf` its words when they differ. */
export const tabs = <Name extends string | number | object>(names: readonly Name[], chosen: Name | null | undefined, actOf: (name: Name) => Html, wordsOf: (name: Name) => string = String) => html`<div class="tabs">${names.map((name) => html`<button ${actOf(name)} ${pressed(name === chosen)}>${wordsOf(name)}</button>`)}</div>`
/** One colour all over, like a photo that is black by mistake, or nothing at all because it did not load. */
const isBare = (canvas: HTMLCanvasElement) => { const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height); return data.every((one, i) => one === data[i % 4]) }
/** Kept, because waiting for it again would leave every photo white for a moment at each change of the page. */
let paint: ((canvas: HTMLCanvasElement, shades: number) => Promise<unknown>) | null = null
/** Photos as dots, else every grey becomes black or white. For `drawn`: `pictures` are in the order of what `selector` finds. The kit keeps those it made. One without anything on it becomes the sign of food. */
export const paintAll = async (page: ParentNode, selector: string, pictures: readonly (string | null | undefined)[], shades = 2) => {
  const all = [...page.querySelectorAll<HTMLCanvasElement>(selector)]
  if (!all.length) return
  const draw = paint ??= (await import('/kit/picture.js')).paint
  await Promise.all(all.map(async (canvas, i) => {
    canvas.dataset.picture = pictures[i] ?? ''
    await draw(canvas, shades)
    if (canvas.isConnected && isBare(canvas)) canvas.outerHTML = `<i class="${canvas.className}">${drawIcon('utensils', 96)}</i>`
  }))
}

/** In letters. A longer title takes both lines. */
const MOST_IN_GLANCE = 19
/** Something small to know that opens its page. */
export const glance = (sign: string, title: Part, about: Part, act: Html) => { const isLong = typeof title === 'string' && title.length > MOST_IN_GLANCE; return html`<button class="glance ${isLong && 'long'}" ${act}>${icon(sign, 68)}<span><b>${title}</b>${about && !isLong && html`<small>${about}</small>`}</span></button>` }
/**
 * Where someone types. Each letter comes to `typed[name](text)` of the view, the black key to `entered[name](text)`. `act` is the word on that key.
 * `isMany` empties it then and keeps the keyboard, for one thing after another. `words` are to choose from.
 */
type Field = { hint: string, sign?: string | null, act?: string, type?: string, value?: string, words?: readonly string[] | null, isMany?: boolean }
export const field = (name: string, { hint, sign = null, act = 'Search', type = 'text', value = '', words = null, isMany = false }: Field) => html`<label class="field">${sign && icon(sign, 60)}<input name="${name}" type="${type}" placeholder="${hint}" value="${value}" enterkeyhint="${act}" autocomplete="off"${isMany && html` data-many`}${words && html` list="words-${name}"`}>${words && html`<datalist id="words-${name}">${words.map((word) => html`<option value="${word}">`)}</datalist>`}</label>`
