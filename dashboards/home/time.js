/** The clock with its timers, and the calendar. */
import { clockOf, dateOf } from './things.js'
import { html, icon, old, on, opens, pill, plural, round, stepper, today } from './parts.js'

const MINUTES = [5, 10, 20, 45]
const MOST_EVENTS = 5
const dayStart = (at, later = 0) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + later)
const isSameDay = (a, b) => dayStart(a).getTime() === dayStart(b).getTime()
/** Like 2026-12-28, here. */
const keyOf = (at) => at.toLocaleDateString('sv')
const dayOf = (key) => new Date(`${key}T00:00`)

/** The days of a month from Monday on, with null before the first. */
export const monthOf = (at) => {
  const first = new Date(at.getFullYear(), at.getMonth(), 1)
  const count = new Date(at.getFullYear(), at.getMonth() + 1, 0).getDate()
  return [...Array.from({ length: (first.getDay() + 6) % 7 }, () => null), ...Array.from({ length: count }, (_, i) => new Date(at.getFullYear(), at.getMonth(), i + 1))]
}
/** A day has what begins on it or still goes on. */
export const eventsOn = (events, day) => events.filter(({ start, end }) => start < dayStart(day, 1) && (start >= dayStart(day) || end > dayStart(day)))
/** Home Assistant is asked for eight days, see `follow.ts`. */
const KNOWN_DAYS = 7
const whenOn = ({ isWhole, start }, day) => (isWhole || start < dayStart(day) ? 'All day' : clockOf(start))

export const time = (app) => {
  const chosen = () => (app.my.day ? dayOf(app.my.day) : dayStart(new Date()))
  const month = () => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth() + app.my.month, 1) }
  return {
    state: { minutes: 15, month: 0, day: null },
    apps: () => [app.home.calendar && ['Calendar', 'calendar-days'], ['Clock', 'clock']].filter(Boolean),
    does: {
      minutes: (by) => app.set({ minutes: Math.min(180, Math.max(1, app.my.minutes + Number(by))) }),
      day: (day) => app.set({ day }),
      month: (by) => app.set({ month: app.my.month + Number(by) }),
    },
    pages: {
      Clock: {
        hasTimers: true,
        draw: () => {
          const now = new Date()
          const { sunTimes: { rise, set } } = app.home
          return html`<p class="large" data-live="clock">${clockOf(now)}</p>${app.home.calendar ? html`<button class="date" ${opens('Calendar')} ${today()}>${dateOf(now)}</button>` : html`<p class="date" ${today()}>${dateOf(now)}</p>`}
            <div class="sun">${[['sunrise', rise], ['sunset', set]].map(([sign, at]) => at && html`<p>${icon(sign, 72)}${clockOf(at)}</p>`)}</div>
            <div class="usual"><h2>Timer</h2><div class="pills">${MINUTES.map((minutes) => pill(`${minutes} min`, on('addTimer', minutes)))}</div></div>
            <div class="own-timer">${stepper(`${app.my.minutes} min`, on('minutes', -1), on('minutes', 1))}${pill('Start', on('addTimer', app.my.minutes), { sign: 'timer', isDark: true })}</div>
            <div class="running">${app.timerChips()}</div>`
        },
      },
      Calendar: {
        isThere: () => app.home.calendar !== null,
        opened: () => app.set({ month: 0, day: null }),
        draw: () => {
          const now = new Date()
          const [day, shown] = [chosen(), month()]
          const { events, calendar } = app.home
          const isKnown = day >= dayStart(now) && day <= dayStart(now, KNOWN_DAYS)
          const own = eventsOn(events, day)
          const coming = events.filter(({ start }) => start >= dayStart(now, 1) && !isSameDay(start, day)).slice(0, Math.max(1, MOST_EVENTS - Math.min(own.length, MOST_EVENTS - 1)))
          return html`<div class="month"><h2>${shown.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h2>${round('chevron-left', 'The month before', on('month', -1))}${round('chevron-right', 'The next month', on('month', 1))}</div>
            <div class="days">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((name) => html`<b>${name}</b>`)}${monthOf(shown).map((one) => (one ? html`<button class="${isSameDay(one, now) && 'now'}" ${on('day', keyOf(one))} aria-pressed="${String(isSameDay(one, day))}">${one.getDate()}${eventsOn(events, one).length > 0 && html`<i></i>`}</button>` : html`<span></span>`))}</div>
            <div class="agenda" ${today()}><h2>${isSameDay(day, now) ? 'Today' : day.toLocaleDateString('en-GB', { weekday: 'long' })}</h2><p>${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</p>${old(calendar.oldSince)}
              <ol>${own.slice(0, MOST_EVENTS).map((one) => html`<li><b>${whenOn(one, day)}</b><span>${one.title}</span></li>`)}</ol>${own.length > MOST_EVENTS && html`<p>${own.length - MOST_EVENTS} more</p>`}
              ${own.length === 0 && html`<p>${isKnown ? 'Nothing planned' : `Only the next ${plural(KNOWN_DAYS, 'day')} are known`}</p>`}
              ${coming.length > 0 && html`<h2>Coming up</h2><ol>${coming.map((one) => html`<li><b>${one.start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}${!one.isWhole && html` ${clockOf(one.start)}`}</b><span>${one.title}</span></li>`)}</ol>`}</div>`
        },
      },
    },
  }
}
