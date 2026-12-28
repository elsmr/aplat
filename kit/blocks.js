/**
 * The blocks for e-ink pages. Each is a function that gives `html`, so blocks go into each other and into your own.
 *
 * Every block takes `from`: the answer its data came from, or a list of them, as `page` gives them to `draw`. While there is
 * none the block keeps its place empty, a broken one says why, and an old one says since when. So write `plan.answer?.map(...)`
 * and leave the rest to the block.
 */
import { busy, clockOf, dayOf, html, icon, momentOf, screen } from './page.js'

export { call, clockOf, dateOf, dayOf, html, icon, momentOf, page, plural, screen } from './page.js'
export { strengthOf } from './picture.js'

const lost = ({ problem, source }) => html`<p class="lost" data-source="${source}">${icon('circle-alert')}<span>${problem}</span></p>`
const old = ({ age, source }) => html`<p class="old" data-source="${source}">${icon('history')}<span>${age}</span></p>`
/** `draw` runs only when all answers are there. `more` is for the element itself. */
const block = (kind, from, draw, more) => {
  const all = [from].flat().filter(Boolean)
  const missing = all.filter(({ answer }) => answer === null)
  return html`<div class="${kind}"${more && html` ${more}`}>${missing.length ? missing.filter(({ problem }) => problem).slice(0, 1).map(lost) : [draw(), all.filter(({ age }) => age).map(old)]}</div>`
}

const WIDTHS = { ':': 0.3, '.': 0.3, ',': 0.3, ' ': 0.25, '-': 0.45, '°': 0.42, W: 0.95, M: 0.85, i: 0.28, r: 0.4, t: 0.38 }
/**
 * One number or time that leads the page, or one of two or three next to each other.
 * `{ value, unit, before, after, isGiant, from }`: `value` is short text or a number, `unit` stands small behind it, `before` and `after` are lines around it.
 * Without a value it draws a dash. `isGiant` makes it as large as its place in the grid, for a clock that is read from across the room.
 */
export const number = (fields) => drawNumber(fields)
/** `live` marks the value for a screen that is without its server, and `ends` the whole. */
const drawNumber = ({ value, unit, before, after, isGiant, from }, live, ends) => block(`number ${isGiant ? 'giant' : ''}`, from, () => {
  if (value == null) return html`${before && html`<p>${before}</p>`}<div class="value">–</div>${after && html`<p>${after}</p>`}`
  const ems = [...String(value)].reduce((sum, one) => sum + (WIDTHS[one] ?? 0.62), 0)
  return html`${before && html`<p>${before}</p>`}<div class="value"><strong style="--ems:${ems.toFixed(2)}">${live ? html`<span ${live}>${value}</span>` : value}${unit && html`<small>${unit}</small>`}</strong></div>${after && html`<p>${after}</p>`}`
}, ends)

const endOf = (moment) => html`data-until="${momentOf(moment).toISOString()}"`
/** The time, as a `number`: `{ now, before, after, isGiant }`. It goes on while the server is away. */
export const clock = ({ now, ...more }) => drawNumber({ ...more, value: clockOf(now) }, html`data-live="clock"`)
/**
 * How many minutes are left until `end`, as a `number`: `{ end, now, unit, before, after, isGiant, from }`. It goes on while the server
 * is away, and then all of it goes away at the end.
 */
export const countdown = ({ end, now, ...more }) =>
  drawNumber({ ...more, value: Math.max(0, Math.ceil((momentOf(end) - now) / 60_000)) }, html`data-live="countdown" data-end="${momentOf(end).toISOString()}"`, endOf(end))
/** Words that are only right until a moment, like `until(dayOf(now, 1), dateOf(now))` for the date. While the server is away they go away then. */
export const until = (moment, words) => html`<span ${endOf(moment)}>${words}</span>`

const tick = (isDone) => html`<i class="tick">${isDone && icon('check')}</i>`
/**
 * Things below each other. Shows as many as fit, and how many more there are. Where one can touch, it scrolls instead.
 * `items`: `{ text, about, end, sign, isDone, does, value }`. `about` is a second line, `end` stands at the right, `sign` is an icon.
 * With `isDone` true or false each has a box to tick. `does` makes the row a button, only where one can touch.
 * `empty` is what it says when there are none. `isCounted` when the page itself says how many there are, then the list does not.
 */
export const list = ({ items = [], empty = 'Nothing', isCounted, from }) => block('list', from, () => (items.length
  ? html`<ul data-fit="${isCounted && 'counted'}">${items.map(({ text, about, end, sign, isDone, does, value }) => {
    const inside = html`${isDone !== undefined && tick(isDone)}${sign && icon(sign)}<span class="${isDone && 'done'}"><span class="text">${text ?? '–'}</span>${about && html`<small>${about}</small>`}</span>${end && html`<b>${end}</b>`}`
    return does && screen.touch ? html`<li><button class="row" ${pressing(does, value)} aria-pressed="${isDone === true}">${inside}</button></li>` : html`<li class="row">${inside}</li>`
  })}</ul>` : html`<p>${empty}</p>`))

/**
 * What happens when, the first on top. Shows as many as fit, or scrolls where one can touch.
 * `items`: `{ at, text, about }`, with `at` a moment, or text like `All day`. What is before `now` gets a full dot.
 */
export const timeline = ({ items = [], now, empty = 'Nothing planned', from }) => block('timeline', from, () => (items.length
  ? html`<ol data-fit>${items.map(({ at, text, about }) => {
    const moment = momentOf(at)
    const isTime = !Number.isNaN(moment.getTime())
    return html`<li class="${isTime && now && moment <= now && 'past'}"><time class="${!isTime && 'small'}">${isTime ? clockOf(moment) : at}</time><i></i><span><span class="text">${text ?? '–'}</span>${about && html`<small>${about}</small>`}</span></li>`
  })}</ol>` : html`<p>${empty}</p>`))

/** In millimetres: what a word needs, and what goes to names and edges. */
const DAY = 23
const AROUND = 34
const FEWEST = 5
/** Below each other, one full day must not take the place of all others. */
const MOST_IN_A_DAY = 4
/**
 * The days next to each other with a row for each person or thing. Where fewer than five days fit it puts the days below each other. Needs the whole width.
 * `rows`: `{ name, items: [{ day: '2026-12-26', text, about }] }`. `first` is the first day, `most` how many at most.
 */
export const days = ({ rows = [], first, now = first, most = 7, from }) => block('days', from, () => {
  const count = Math.min(most, Math.floor((screen.across - AROUND) / DAY))
  const isTable = count >= Math.min(most, FEWEST)
  const all = Array.from({ length: isTable ? count : most }, (_, later) => dayOf(first, later))
  const name = (day) => momentOf(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })
  const today = (day) => day === dayOf(now) && 'today'
  const on = ({ items }, day) => items.filter((one) => one.day === day)
  if (isTable) {
    return html`<div class="table" style="--days:${count};--rows:${rows.length}"><span></span>${all.map((day) => html`<b class="day ${today(day)}">${name(day)}</b>`)}
      ${rows.map((row, i) => html`<b>${row.name}</b>${all.map((day) => html`<ul class="${today(day)} ${i === rows.length - 1 && 'last'}" data-fit>${on(row, day).map(({ text, about }) => html`<li><span class="text">${text ?? '–'}</span>${about && html`<small>${about}</small>`}</li>`)}</ul>`)}`)}</div>`
  }
  return html`<ol data-fit>${all.map((day) => {
    const what = rows.flatMap((row) => on(row, day).map(({ text, about }) => html`<b>${row.name}</b> <span>${text}</span>${about && ` ${about}`}`))
    return html`<li><b class="day ${today(day)}">${name(day)}</b><div>${what.length ? what.slice(0, what.length > MOST_IN_A_DAY ? MOST_IN_A_DAY - 1 : MOST_IN_A_DAY).map((one) => html`<p>${one}</p>`) : 'Nothing'}${what.length > MOST_IN_A_DAY && html`<p class="more">${what.length - MOST_IN_A_DAY + 1} more</p>`}</div></li>`
  })}</ol>`
})

/** The number of a week, by the Thursday in it. */
const weekOf = (thursday) => Math.ceil(((thursday - new Date(thursday.getFullYear(), 0, 1)) / 86_400_000 + 1) / 7)
/**
 * The month of `now` as large as its place, with today in black. Give it a height, and no other black next to it.
 * `startsOn` is `Monday` or `Sunday`. `hasWeeks` puts the number of each week before it.
 */
export const month = ({ now, startsOn = 'Monday', hasWeeks }) => {
  const [year, which] = [now.getFullYear(), now.getMonth()]
  const before = (new Date(year, which, 1).getDay() + (startsOn === 'Sunday' ? 0 : 6)) % 7
  const count = new Date(year, which + 1, 0).getDate()
  const weeks = Array.from({ length: Math.ceil((before + count) / 7) }, (_, week) => Array.from({ length: 7 }, (_, day) => new Date(year, which, week * 7 + day + 1 - before)))
  const numberOf = (week) => weekOf(week.find((day) => day.getDay() === 4))
  const drawDay = (day) => (day.getMonth() !== which ? html`<span></span>` : day.getDate() === now.getDate() ? html`<b class="today" ${endOf(dayOf(now, 1))}>${day.getDate()}</b>` : html`<span>${day.getDate()}</span>`)
  return html`<div class="month"><div style="--rows:${weeks.length + 1};--columns:${hasWeeks ? 8 : 7}">
    ${hasWeeks && html`<i></i>`}${weeks[0].map((day) => html`<b>${day.toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 2)}</b>`)}
    ${weeks.map((week) => html`${hasWeeks && html`<i>${numberOf(week)}</i>`}${week.map(drawDay)}`)}</div></div>`
}

const HOUR = 3_600_000
/** Two points further apart than this have a hole between them. */
const HOLE = 1.5 * HOUR
/**
 * What happened over some hours, and what comes.
 * `start` and `end` are the moments at the edges, `now` gets a line. `area` is one full black shape and `line` a line over it: `{ name, points: [{ at, value }] }`, on the same scale.
 * `bars` have a scale of their own, for something else that is still to come: `{ name, items: [{ at, value, isOn }] }`, one for each hour, black when `isOn`.
 */
export const chart = ({ start, end, now, area, line, bars, from }) => block('chart', from, () => {
  const [first, last] = [momentOf(start).getTime(), momentOf(end).getTime()]
  const x = (at) => ((momentOf(at).getTime() - first) / (last - first) * 1000)
  const known = (points = []) => points.map(({ at, value }) => ({ at: momentOf(at).getTime(), value: Number(value ?? NaN) })).filter(({ at, value }) => Number.isFinite(value) && at >= first && at <= last)
  const runs = (points) => points.reduce((made, one) => (made.length && one.at - made.at(-1).at(-1).at <= HOLE ? [...made.slice(0, -1), [...made.at(-1), one]] : [...made, [one]]), [])
  const [shape, stroke] = [known(area?.points), known(line?.points)]
  const most = Math.max(...[...shape, ...stroke].map(({ value }) => value), 0) || 1
  const y = (value) => 400 - Math.max(0, value) / most * 390
  const path = (points) => points.map(({ at, value }, i) => `${i ? 'L' : 'M'}${x(at).toFixed(1)} ${y(value).toFixed(1)}`).join('')
  const coming = (bars?.items ?? []).filter(({ value }) => Number.isFinite(value))
  const dearest = Math.max(...coming.map(({ value }) => value), 0) || 1
  const hours = Array.from({ length: Math.round((last - first) / HOUR) + 1 }, (_, i) => new Date(first + i * HOUR)).filter((at) => at.getHours() % 6 === 0)
  const isEmpty = !shape.length && !stroke.length && !coming.length
  return html`<p class="keys">${area && html`<span><i class="area"></i>${area.name}</span>`}${line && html`<span><i class="line"></i>${line.name}</span>`}${bars && html`<span><i class="bar"></i>${bars.name}</span>`}</p>
    <div class="plot">${isEmpty && html`<p>Nothing measured yet</p>`}<svg viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden="true">
      ${coming.map(({ at, value, isOn }) => { const tall = Math.max(8, Math.max(0, value) / dearest * 300); return html`<rect class="${isOn ? 'on' : ''}" x="${(x(at) + 3).toFixed(1)}" y="${(400 - tall).toFixed(1)}" width="${(HOUR / (last - first) * 1000 - 6).toFixed(1)}" height="${tall.toFixed(1)}"/>` })}
      ${runs(shape).map((run) => html`<path class="area" d="${path(run)}L${x(run.at(-1).at).toFixed(1)} 400L${x(run[0].at).toFixed(1)} 400Z"/>`)}
      ${runs(stroke).map((run) => html`<path class="line" d="${path(run)}"/>`)}
    </svg>${now && !isEmpty && html`<i class="now" style="left:${(x(now) / 10).toFixed(2)}%"></i>`}</div>
    <p class="hours">${hours.map((at) => html`<span style="left:${(x(at) / 10).toFixed(2)}%">${at.getHours()}</span>`)}</p>`
})

/**
 * A photo or drawing that fills its place, made ready for the ink. `src` is a file of the page or a `data:` address from an answer, null while there is none.
 * `alt` says what is on it, and stands there when it does not load. With `isWhole` nothing is cut off, and there is white around it.
 */
export const picture = ({ src, alt = 'No picture', isWhole, from }) => block('picture', from, () => html`<figure class="${!src && 'gone'}"><p>${alt}</p>${src && html`<canvas data-picture="${src}" data-whole="${isWhole && 'yes'}" role="img" aria-label="${alt}"></canvas>`}</figure>`)

const pressing = (does, value) => html`data-does="${does}" ${value !== undefined && html`data-value="${value}"`} aria-busy="${busy.includes(`${does} ${value ?? ''}`)}"`
/**
 * Something to touch. Draws nothing on a screen without touch, so the page has to make sense without it.
 * `does` is a name in `does` of `page`, `value` goes along as text. `isMain` is black, `isOn` is for one that stays on.
 */
export const button = ({ text, sign, does, value, isMain, isOn }) => screen.touch && html`<button class="${isMain && 'main'}" ${pressing(does, value)} ${isOn !== undefined && html`aria-pressed="${isOn}"`}>${sign && icon(sign)}${text}</button>`

/**
 * What needs someone, in the one black area of the page, so never inside another one. Give it the whole width. `isQuiet` is for a remark: one line without the black.
 * `{ title, text, sign, button, isQuiet, from }`. Without a `title` it draws nothing, so nothing is said when nothing is wrong.
 */
export const notice = ({ title, text, sign, button: touch, isQuiet, from }) => {
  const isLost = [from].flat().some((one) => one?.answer === null)
  return (title || isLost) && block(`notice ${isQuiet || isLost ? 'quiet' : 'black'}`, from, () => html`${sign && icon(sign)}<div><strong>${title}</strong>${text && html`<p>${text}</p>`}</div>${touch}`)
}
