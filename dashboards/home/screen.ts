/** The screen itself: its messages, and how it and its apps are. */
import type { Battery, History, Message } from '/kit/aplat.d.ts'
import { clockOf, messageOf, whenOf } from './things.ts'
import { batteryMark, connectionMark, html, icon, on, opens, option, plural, rest, tabs } from './parts.ts'
import type { App, Says, View } from './views.ts'

const letter = ({ id, title, when, canOpen }: NonNullable<ReturnType<typeof messageOf>>) => {
  const text = html`${icon('bell')}<span>${title}<small>${when}</small></span>`
  return html`<div class="message">${canOpen ? html`<button data-letter="${id}">${text}${icon('chevron-right')}</button>` : html`<div>${text}</div>`}<button data-seen="${id}" aria-label="Seen"><b>Seen</b>${icon('check')}</button></div>`
}
/** The newest of several opens all of them. */
export const newestLetter = (mail: readonly Message[]) => {
  const newest = messageOf(mail, new Date())
  return newest && (mail.length === 1 ? letter(newest) : html`<div class="message"><button ${opens('Messages')}>${icon('bell')}<span>${newest.title}<small>${newest.when}</small></span>${icon('chevron-right')}</button></div>`)
}
const MORNING = 7
/** The next time that it is seven in the morning. */
export const nextMorning = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() < MORNING ? 0 : 1), MORNING).getTime()
export const QUIET = 'Quiet until 07:00'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const PERIODS: Readonly<Record<number, string>> = { 1: '24 hours', 7: '7 days', 30: '30 days' }
/** History changes seldom, and a page can stay open. */
const LOOK_EVERY = 5 * 60_000
const MOST_AWAY = 5
const [WIDTH, SCALE, TALL] = [1572, 108, 602]
const timeOf = ({ at }: { at: string }) => new Date(at).getTime()
const isPlugged = ({ power }: Battery) => power !== 'battery' && power !== 'none'

/** Since when it runs on what it runs on now. */
export const sinceOf = (battery: History['battery']) => {
  const last = battery.at(-1)
  return last ? battery[battery.findLastIndex((one) => isPlugged(one) !== isPlugged(last)) + 1].at : null
}
/** How often someone plugged it in after `from`. */
export const chargesIn = (battery: History['battery'], from: number) => battery.filter((one, i) => i > 0 && timeOf(one) >= from && isPlugged(one) && battery[i - 1].power === 'battery').length

/** `[time, percent, isPlugged]` for a line from `from` to `now`. It goes evenly from one change to the next. */
export const lineOf = (battery: History['battery'], from: number, now: number) => {
  const known = battery.filter(({ percent }) => percent !== null).map((one) => ({ at: timeOf(one), percent: one.percent ?? 0, isOn: isPlugged(one) }))
  if (!known.length) return []
  const inside = known.filter(({ at }) => at >= from)
  const before = known.findLast(({ at }) => at < from)
  const [next] = inside
  const start = before && { ...before, at: from, percent: next ? before.percent + (next.percent - before.percent) * (from - before.at) / (next.at - before.at) : before.percent }
  return [start, ...inside, { ...known[known.length - 1], at: now }].filter((one) => one !== undefined).map(({ at, percent, isOn }): [time: number, percent: number, isPlugged: boolean] => [at, percent, isOn])
}

const midnight = (at: Date, later = 0) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + later)
const upTo = (start: Date, end: Date, next: (at: Date) => Date): readonly Date[] => (start < end ? [start, ...upTo(next(start), end, next)] : [])
/** Where words stand under a line of so many days. */
const marksOf = (now: Date, days: number) => {
  const from = now.getTime() - days * DAY
  const all = days === 1 ? upTo(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1), now, (at) => new Date(at.getTime() + 4 * HOUR)) : upTo(midnight(now, -days + 1), now, (at) => midnight(at, days > 7 ? 5 : 1))
  return all.filter((at) => at.getTime() >= from + days * DAY / 50).map((at): [time: number, words: string] => [at.getTime(), days === 1 ? clockOf(at) : at.toLocaleDateString('en-GB', days > 7 ? { day: 'numeric', month: 'short' } : { weekday: 'short' })])
}
/** Filled while it was plugged in, only a line while it was not. */
const levels = (battery: History['battery'], now: Date, days: number) => {
  const from = now.getTime() - days * DAY
  const [x, y] = [(at: number) => ((at - from) / (days * DAY) * WIDTH).toFixed(1), (percent: number) => (20 + TALL - percent / 100 * TALL).toFixed(1)]
  const line = lineOf(battery, from, now.getTime())
  const charged = line.flatMap(([at, percent, isOn], i) => (isOn && line[i + 1] ? [`M${x(at)} ${y(0)}V${y(percent)}L${x(line[i + 1][0])} ${y(line[i + 1][1])}V${y(0)}Z`] : [])).join('')
  return html`<div class="levels">${charged && rest(charged)}<svg width="${WIDTH + SCALE}" height="${TALL + 90}">${[50, 100].map((percent) => html`<path class="level" d="M0 ${y(percent)}H${WIDTH}"/><text class="end" x="${WIDTH + SCALE}" y="${Number(y(percent)) + 14}">${percent}</text>`)}
    <path class="line" d="${line.map(([at, percent], i) => `${i ? 'L' : 'M'}${x(at)} ${y(percent)}`).join('')}"/><path class="base" d="M0 ${y(0)}H${WIDTH}"/>${marksOf(now, days).map(([at, text]) => html`<text x="${x(at)}" y="${TALL + 78}">${text}</text>`)}</svg></div>`
}

/** Narrower than this a gap is not seen. */
const LEAST_GAP = 10
const [LONG, HIGH] = [1680, 110]
/** The last day: black while it was connected, light while it was weak, open while it was away. Lines are for the server, which is no fault of the screen. */
const strip = ({ since, away, wifi }: History, now: Date) => {
  const from = now.getTime() - DAY
  const x = (at: number) => Math.min(LONG, Math.max(0, (at - from) / DAY * LONG))
  const bar = (start: number, end: number, high: number, name: string) => { const [left, right] = [x(start), x(end)]; return right > left && html`<rect class="${name}" x="${left.toFixed(1)}" y="0" width="${(name ? Math.max(LEAST_GAP, right - left) : right - left).toFixed(1)}" height="${high}"/>` }
  const weak = wifi.map((one, i) => [timeOf(one), Math.min(wifi[i + 1] ? timeOf(wifi[i + 1]) : now.getTime(), timeOf(one) + 2 * HOUR), one.bars]).filter(([, end, bars]) => bars === 1 && end > from).map(([start, end]) => `M${x(start)} 0H${x(end)}V${HIGH}H${x(start)}Z`).join('')
  const gaps = away.map(({ from: start, to, isServer }) => bar(new Date(start).getTime(), (to ? new Date(to) : now).getTime(), HIGH, isServer ? 'server' : 'gone'))
  return html`<div class="strip"><svg width="${LONG}" height="${HIGH + 70}"><defs><pattern id="lines" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="12" height="12" fill="#fff"/><rect width="4" height="12"/></pattern></defs>
    ${bar(Math.max(from, new Date(since ?? 0).getTime()), now.getTime(), HIGH, '')}${gaps}<path class="base" d="M0 ${HIGH}H${LONG}"/>${marksOf(now, 1).map(([at, text]) => html`<text x="${x(at)}" y="${HIGH + 58}">${text}</text>`)}</svg>${weak && rest(weak)}</div>`
}
const dayAndTime = (at: Date, now: Date) => `${at >= midnight(now) ? 'Today' : at >= midnight(now, -1) ? 'Yesterday' : at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })} ${clockOf(at)}`
/** "4 min", "2 h 10 min", "3 days" */
export const lengthOf = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes} min`
  return minutes < 2 * 24 * 60 ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${Math.round(minutes / 1440)} days`
}

type State = { quietUntil: number | null, history: History | null, lookedAt: number, days: number | null }
export const screen = (app: App<State>): View<State, Says['screen']> => {
  const look = () => {
    app.set({ lookedAt: Date.now() })
    app.aplat?.history?.().then((history) => app.set({ history }), console.error)
  }
  return {
    state: { quietUntil: app.kept?.('quiet', Number.isFinite) ?? null, history: null, lookedAt: 0, days: null },
    everySecond: () => { if (['Battery', 'Connection'].includes(app.page.name) && Date.now() - app.my.lookedAt > LOOK_EVERY) look() },
    says: () => ({ isQuiet: (app.my.quietUntil ?? 0) > Date.now() }),
    does: {
      days: (days) => app.set({ days: Number(days) }),
      quiet: (word) => {
        const quietUntil = word === 'on' ? nextMorning(new Date()) : null
        void app.keep('quiet', quietUntil)
        app.set({ quietUntil })
      },
    },
    pages: {
      Quiet: {
        title: () => 'Messages',
        draw: () => {
          const { isQuiet } = app.says('screen')
          return html`<div class="rows alone">${option('Shown', '', !isQuiet, on('quiet', 'off'))}${option(QUIET, '', isQuiet, on('quiet', 'on'))}
            ${app.mail.length > 0 && html`<button class="name" ${opens('Messages')}><span><b>${plural(app.mail.length, 'message')}</b></span>${icon('chevron-right')}</button>`}</div>`
        },
      },
      Messages: {
        isThere: () => app.mail.length > 0,
        draw: () => html`<ul class="rows letters" data-scroll="messages">${app.mail.map((one) => html`<li>${newestLetter([one])}</li>`)}</ul>`,
      },
      Battery: {
        isThere: () => app.condition.battery !== null,
        opened: look,
        draw: () => {
          const { battery } = app.condition
          if (!battery) return null
          const { history } = app.my
          const now = new Date()
          /** The first days a week would be nearly empty. */
          const days = app.my.days ?? (now.getTime() - new Date(history?.since ?? now).getTime() > 2 * DAY ? 7 : 1)
          const since = sinceOf(history?.battery ?? [])
          const count = chargesIn(history?.battery ?? [], now.getTime() - days * DAY)
          return html`<div class="state">${batteryMark(battery, 196)}<div><h1>${battery.words}</h1><p>${since && `Since ${whenOf(since, now)}`}</p></div></div>
            ${history && history.battery.length > 0 && html`${tabs(Object.keys(PERIODS).map(Number), days, (one) => on('days', one), (one) => PERIODS[one])}<p class="count"><i class="rest"></i>${count === 0 ? 'Not charged' : count === 1 ? 'Charged once' : `Charged ${count} times`}</p>${levels(history.battery, now, days)}`}`
        },
      },
      Connection: {
        isThere: () => app.condition.connection !== null,
        opened: look,
        draw: () => {
          if (!app.condition.connection) return null
          const { state, words, apps, since } = app.condition.connection
          const { history } = app.my
          const now = new Date()
          const away = (history?.away ?? []).filter(({ isServer }) => !isServer).toReversed()
          const from = away[0]?.to ?? history?.since ?? since
          return html`<div class="state">${connectionMark(state, 240)}<div><h1>${words}</h1><p>${state === 'good' && from && `Since ${whenOf(from, now)}`}</p></div></div>
            ${history?.since && strip(history, now)}
            <div class="apps">${apps.map(({ name, isAway, since: awaySince }) => html`<p>${icon(isAway ? 'x' : 'check', 60)}<b>${name}</b>${isAway && html`<span>${awaySince ? `Since ${awaySince}` : 'No answer'}</span>`}</p>`)}</div>
            ${away.length > 0 && html`<div class="away"><h2>Offline</h2>${away.slice(0, MOST_AWAY).map(({ from: start, to }) => html`<p><span>${dayAndTime(new Date(start), now)}</span><b>${lengthOf((to ? new Date(to) : now).getTime() - new Date(start).getTime())}</b></p>`)}</div>`}`
        },
      },
    },
  }
}
