/** The clock with its timers, and the calendar. */
import { clockOf, dateOf } from './things.ts'
import type { CalendarEvent } from './things.ts'
import { TIMER_FAILS, html, icon, old, on, opens, pill, pressed, round, stepper, today } from './parts.ts'
import type { App, Says, View } from './views.ts'

/** Each is a font in `clock.css`. The first is the usual one. */
export const DIGITS = ['plain', 'slab', 'round', 'stencil', 'tall', 'thin']
/** Nobody chooses for longer, and a page of clocks that stays would be stored on the screen every minute. */
const CHOOSING = 120_000
const MINUTES = [5, 10, 20, 45]
const dayStart = (at: Date, later = 0) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + later)
const isSameDay = (a: Date, b: Date) => dayStart(a).getTime() === dayStart(b).getTime()
/** Like 2026-12-28, here. */
const keyOf = (at: Date) => at.toLocaleDateString('sv')
const dayOf = (key: string) => new Date(`${key}T00:00`)

/** The days of a month from Monday on, with null before the first. */
export const monthOf = (at: Date) => {
  const first = new Date(at.getFullYear(), at.getMonth(), 1)
  const count = new Date(at.getFullYear(), at.getMonth() + 1, 0).getDate()
  return [...Array.from({ length: (first.getDay() + 6) % 7 }, () => null), ...Array.from({ length: count }, (_, i) => new Date(at.getFullYear(), at.getMonth(), i + 1))]
}
/** A day has what begins on it or still goes on. */
export const eventsOn = (events: readonly CalendarEvent[], day: Date) => events.filter(({ start, end }) => start < dayStart(day, 1) && (start >= dayStart(day) || end > dayStart(day)))
/** Home Assistant is asked for eight days, see `follow.ts`. */
const KNOWN_DAYS = 7
const fontOf = (digits: string) => html`style="font-family:clock-${digits}"`
const whenOn = ({ isWhole, start }: CalendarEvent, day: Date) => (isWhole || start < dayStart(day) ? 'All day' : clockOf(start))

type State = { minutes: number, month: number, day: string | null, digits: string, chooseUntil: number | null }
export const time = (app: App<State>): View<State, Says['time']> => {
  const chosen = () => (app.my.day ? dayOf(app.my.day) : dayStart(new Date()))
  const month = () => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth() + app.my.month, 1) }
  return {
    state: { minutes: 15, month: 0, day: null, digits: app.kept?.('digits', (name) => DIGITS.includes(name)) ?? DIGITS[0], chooseUntil: null },
    says: () => ({ font: fontOf(app.my.digits) }),
    everySecond: () => { if (app.page.name === 'Digits' && Date.now() > (app.my.chooseUntil ?? 0)) app.back() },
    apps: () => [...(app.home.calendar ? [['Calendar', 'calendar-days'] as const] : []), ['Clock', 'clock']],
    does: {
      minutes: (by) => app.set({ minutes: Math.min(180, Math.max(1, app.my.minutes + Number(by))) }),
      day: (day) => app.set({ day }),
      month: (by) => app.set({ month: app.my.month + Number(by) }),
      digits: (digits) => { void app.keep('digits', digits); app.set({ digits }); app.back() },
    },
    pages: {
      Clock: {
        hasTimers: true,
        draw: () => {
          const now = new Date()
          const { sunTimes: { rise, set } } = app.home
          return html`<button class="time" ${opens('Digits')} data-fails="The clock did not change" ${fontOf(app.my.digits)} data-live="clock">${clockOf(now)}</button>${app.home.calendar ? html`<button class="date" ${opens('Calendar')} ${today()}>${dateOf(now)}</button>` : html`<p class="date" ${today()}>${dateOf(now)}</p>`}
            <div class="sun">${([['sunrise', rise], ['sunset', set]] as const).map(([sign, at]) => at && html`<p>${icon(sign, 72)}${clockOf(at)}</p>`)}</div>
            <div class="usual"><h2>Timer</h2><div class="pills">${MINUTES.map((minutes) => pill(`${minutes} min`, on('addTimer', minutes, TIMER_FAILS)))}</div></div>
            <div class="own-timer">${stepper(`${app.my.minutes} min`, on('minutes', -1), on('minutes', 1))}${pill('Start', on('addTimer', app.my.minutes, TIMER_FAILS), { sign: 'timer', isDark: true })}</div>
            <div class="running">${app.timerChips()}</div>`
        },
      },
      Digits: {
        title: () => 'Clock',
        opened: () => app.set({ chooseUntil: Date.now() + CHOOSING }),
        draw: () => {
          const now = new Date()
          return html`<ol data-until="${new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes() + 1).toISOString()}">${DIGITS.map((name) => html`<li><button class="time" ${on('digits', name, 'The clock did not change')} ${fontOf(name)} ${pressed(name === app.my.digits)}>${clockOf(now)}</button></li>`)}</ol>`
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
          const coming = events.filter(({ start }) => start >= dayStart(now, 1) && !isSameDay(start, day))
          return html`<div class="month"><h2>${shown.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h2>${round('chevron-left', 'The month before', on('month', -1))}${round('chevron-right', 'The next month', on('month', 1))}</div>
            <div class="days">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((name) => html`<b>${name}</b>`)}${monthOf(shown).map((one) => (one ? html`<button class="${isSameDay(one, now) && 'now'}" ${on('day', keyOf(one))} aria-pressed="${String(isSameDay(one, day))}">${one.getDate()}${eventsOn(events, one).length > 0 && html`<i></i>`}</button>` : html`<span></span>`))}</div>
            <div class="agenda" data-scroll="agenda ${keyOf(day)}" ${today()}><h2>${isSameDay(day, now) ? 'Today' : day.toLocaleDateString('en-GB', { weekday: 'long' })}</h2><p>${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</p>${old(calendar?.oldSince)}
              <ol>${own.map((one) => html`<li><b>${whenOn(one, day)}</b><span>${one.title}</span></li>`)}</ol>
              ${own.length === 0 && html`<p>${isKnown ? 'Nothing planned' : 'Not known yet'}</p>`}
              ${coming.length > 0 && html`<h2>Coming up</h2><ol>${coming.map((one) => html`<li><b>${one.start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}${!one.isWhole && html` ${clockOf(one.start)}`}</b><span>${one.title}</span></li>`)}</ol>`}</div>`
        },
      },
    },
  }
}
