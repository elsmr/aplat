/** Energy: what flows now, and what was used in a day, week, month or year. */
import { html, icon, old, on, pressed, rest, tabs } from './parts.ts'
import type { Energy } from './things.ts'
import type { App, Choices, Says, View } from './views.ts'

type Words = Intl.DateTimeFormatOptions
const HOUR = 3_600_000
const dayAt = (at: Date, later: number) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + later)
const monthAt = (at: Date, later: number) => new Date(at.getFullYear(), at.getMonth() + later)
/** Like 2026-12-27, in the time zone of the home. */
const dateOf = (at: Date) => at.toLocaleDateString('sv-SE')
const say = (at: Date, how: Words) => at.toLocaleDateString('en-GB', how).replace(',', '')
const clock = (at: Date) => `${String(at.getHours()).padStart(2, '0')}:00`
const DAY: Words = { weekday: 'long', day: 'numeric', month: 'long' }
const SHORT: Words = { day: 'numeric', month: 'short' }

/**
 * `part` is what a bar is, `most` how far one can go back. `from` is where it starts, so many times back, and `to` where the next one does.
 * `label` stands under a bar and `full` above the chart when it was tapped.
 */
type Period = {
  part: string, most: number, from(now: Date, back: number): Date, to(from: Date): Date, next(at: Date): Date
  name(from: Date, back: number, now: Date): string, label(at: Date): string, full(at: Date): string
}
const PERIODS: Readonly<Record<string, Period>> = {
  Day: {
    part: 'hour', most: 31, from: (now, back) => dayAt(now, -back), to: (from) => dayAt(from, 1), next: (at) => new Date(at.getTime() + HOUR),
    name: (from, back) => ['Today', 'Yesterday'][back] ?? say(from, { ...DAY, month: 'short' }), label: (at) => (at.getHours() % 3 ? '' : clock(at)), full: clock,
  },
  Week: {
    part: 'day', most: 12, from: (now, back) => dayAt(now, -6 - 7 * back), to: (from) => dayAt(from, 7), next: (at) => dayAt(at, 1),
    name: (from, back) => (back ? `${say(from, SHORT)} to ${say(dayAt(from, 6), SHORT)}` : 'Last 7 days'), label: (at) => say(at, { weekday: 'short', day: 'numeric' }), full: (at) => say(at, DAY),
  },
  Month: {
    part: 'day', most: 12, from: (now, back) => monthAt(now, -back), to: (from) => monthAt(from, 1), next: (at) => dayAt(at, 1),
    name: (from, back, now) => say(from, { month: 'long', ...(from.getFullYear() !== now.getFullYear() && { year: 'numeric' }) }), label: (at) => (at.getDate() % 3 === 1 ? String(at.getDate()) : ''), full: (at) => say(at, DAY),
  },
  Year: {
    part: 'month', most: 3, from: (now, back) => new Date(now.getFullYear() - back, 0), to: (from) => monthAt(from, 12), next: (at) => monthAt(at, 1),
    name: (from) => String(from.getFullYear()), label: (at) => say(at, { month: 'short' }).slice(0, 3), full: (at) => say(at, { month: 'long', year: 'numeric' }),
  },
}
const startsIn = (from: Date, to: Date, next: Period['next']): readonly Date[] => (from < to ? [from, ...startsIn(next(from), to, next)] : [])
/** What to ask for a period, and every bar that it has, also those that are still to come. The same all day. */
export const spanOf = (period: string, back: number, now: Date) => {
  const { part, most, from: startOf, to, next, name, label, full } = PERIODS[period]
  const from = startOf(now, back)
  return {
    input: { period: part, start: dateOf(from), end: dateOf(to(from)) }, name: name(from, back, now), canGoBack: back < most,
    bars: startsIn(from, to(from), next).map((at) => ({ at: at.getTime(), label: label(at), full: full(at) })),
  }
}

type Row = { start: string, from: number | null, sun: number | null, to: number | null, used: number | null }
/** Null is not known, and stays that. `own` is what the home used of its sun. A bar without a row is still to come. */
export const barsOf = (bars: ReturnType<typeof spanOf>['bars'], rows: readonly Row[]) => {
  const byStart = new Map(rows.map((row) => [new Date(row.start).getTime(), row]))
  return bars.map((bar) => {
    const { from = null, to = null, used = null }: Partial<Row> = byStart.get(bar.at) ?? {}
    return { ...bar, from, to, used, own: used === null || from === null ? null : Math.max(0, used - from), isThere: byStart.has(bar.at), isUnknown: byStart.has(bar.at) && used === null }
  })
}
type Bars = ReturnType<typeof barsOf>
/** Of what is known. Null when nothing is. */
const sumOf = (values: readonly (number | null)[]) => { const known = values.filter((value) => value !== null); return known.length ? known.reduce((sum, value) => sum + value, 0) : null }
/** `used` is that of the grid and the sun together, so that the three always fit, also when the sun is known only for a part. */
export const totalsOf = (bars: Bars) => {
  const [from, own, to] = (['from', 'own', 'to'] as const).map((key) => sumOf(bars.map((bar) => bar[key])))
  return { from, own, to, used: from === null || own === null ? null : from + own }
}
/** Which totals leave something out that nobody knows. */
export const partsMissing = (bars: Bars) => {
  const [from, own, to] = (['from', 'own', 'to'] as const).map((key) => bars.some((bar) => bar.isThere && bar[key] === null))
  return { from, own, to, used: from || own }
}

const watt = (value: number | null) => (value === null ? '–' : value >= 1000 ? `${(value / 1000).toFixed(1)} kW` : `${value} W`)
const kwh = (value: number | null) => (value === null ? '–' : value >= 100 ? String(Math.round(value)) : value.toFixed(1))

/** For a line on Home: what is used, and what the sun gives. */
export const nowOf = ({ sun, use }: Pick<Energy, 'sun' | 'use' | 'grid'>) => {
  if (use === null) return sun ? { title: watt(sun), about: 'Sun' } : null
  return { title: watt(use), about: sun ? `Sun ${watt(sun)}` : 'In use' }
}

/** Where the circles stand, and how large. */
const [SUN, HOME, GRID] = [121, 840, 1559]
const [R, MIDDLE] = [118, 124]
/** The thicker, the more. Dots when nothing flows, or nobody knows. */
const wire = (from: number, to: number, value: number | null) => {
  const way = Math.sign(to - from)
  const [start, end] = [from + way * (R + 24), to - way * (R + 24)]
  return value ? html`<path class="wire" d="M${start} ${MIDDLE}H${end - way * 34}" stroke-width="${Math.min(26, 8 + value / 110)}"/><path d="M${end} ${MIDDLE}l${-way * 48} -36v72z"/>`
    : html`<path class="wire none" d="M${start} ${MIDDLE}H${end}"/>`
}
const circle = (x: number, sign: string, name: string, value: number | null, isDark = false) => html`<circle class="${isDark && 'dark'}" cx="${x}" cy="${MIDDLE}" r="${R}"/><g class="${isDark && 'dark'}" transform="translate(${x - 56} ${MIDDLE - 56})">${icon(sign, 112)}</g><text class="much" x="${x}" y="312">${watt(value)}</text><text class="name" x="${x}" y="364">${name}</text>`
const flow = ({ sun, use, grid, hasSun }: Energy) => html`<svg class="flow" width="1680" height="380">
  ${hasSun && wire(SUN, HOME, sun)}${grid !== null && grid < 0 ? wire(HOME, GRID, -grid) : wire(GRID, HOME, grid)}
  ${hasSun && circle(SUN, 'sun', 'Sun', sun)}${circle(HOME, 'house', 'Home', use, true)}${circle(GRID, 'utility-pole', grid !== null && grid < 0 ? 'To the grid' : 'Grid', grid === null ? null : Math.abs(grid))}</svg>`

/** The form of a bar: round at the top, straight where it stands. */
export const column = (x: number, y: number, width: number, height: number) => { const r = Math.min(10, height); return `M${x} ${y + height}V${y + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${y + height}z` }

const [WIDTH, SCALE, TALL, TOP] = [1550, 130, 330, 20]
const STEPS = [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]
/** From the grid is black, own sun is open and stands on it, what was sent goes down from the line. */
const chart = (bars: Bars, chosen: number | null) => {
  const most = Math.max(0.2, ...bars.map(({ from, own }) => (from ?? 0) + (own ?? 0)))
  const sent = Math.max(0, ...bars.map(({ to }) => to ?? 0))
  const size = STEPS.find((one) => most / one <= 3) ?? 2000
  const top = Math.ceil(most / size) * size
  const scale = TALL / (top + sent)
  const [base, step, gap] = [TOP + top * scale, WIDTH / bars.length, bars.length > 20 ? 10 : 28]
  const isTight = bars.length > 12
  const bar = ({ from, own, label, isUnknown }: Bars[number], i: number) => {
    const [x, width, middle] = [i * step + gap / 2, step - gap, (i + 0.5) * step]
    const [grid, sun] = [(from ?? 0) * scale, (own ?? 0) * scale]
    const end = base - grid - sun
    return html`${grid > 1 && (sun > 6 ? html`<rect x="${x}" y="${base - grid}" width="${width}" height="${grid}"/>` : html`<path d="${column(x, base - grid, width, grid)}"/>`)}${sun > 6 && html`<path class="sun" d="${column(x + 2, end + 2, width - 4, sun - 2)}"/>`}
      ${isUnknown && html`<text x="${middle}" y="${end - 20}">?</text>`}${label && html`<text class="${isTight && 'start'} ${chosen === i && 'chosen'}" x="${isTight ? x : middle}" y="${TOP + TALL + 60}">${label}</text>`}
      ${chosen === i && html`<path d="M${middle - 20} ${end - (isUnknown ? 90 : 40)}h40l-20 26z"/>`}`
  }
  const out = bars.map(({ to }, i) => ((to ?? 0) * scale > 6 ? `M${i * step + gap / 2} ${base + 6}h${step - gap}v${(to ?? 0) * scale - 4}h${gap - step}z` : '')).join('')
  return html`${out && rest(out)}<svg width="${WIDTH + SCALE}" height="430">
    ${Array.from({ length: Math.round(top / size) }, (_, i) => (i + 1) * size).map((value) => html`<path class="level" d="M0 ${base - value * scale}H${WIDTH}"/><text class="end" x="${WIDTH + SCALE}" y="${base - value * scale + 14}">${value}</text>`)}<text class="end" x="${WIDTH + SCALE}" y="${base + 14}">kWh</text>
    ${bars.map(bar)}<path class="base" d="M0 ${base + 2}H${WIDTH}"/></svg>
    <div class="columns">${bars.map(({ full, isThere }, i) => html`<button aria-label="${full}" ${on('bar', i)} ${pressed(chosen === i)} ${!isThere && 'disabled'}></button>`)}</div>`
}

const total = (key: string, name: string, value: number | null, isPart: boolean, unit = '') => html`<p>${key && html`<i class="key ${key}"></i>`}${name}<b>${kwh(value)}${value !== null && unit}${value !== null && isPart && ' ?'}</b></p>`
const arrow = (sign: string, label: string, by: number, isThere: boolean) => html`<button class="arrow" aria-label="${label}" ${on('shift', by)} ${!isThere && 'disabled'}>${icon(sign, 64)}</button>`

const CHOICES = { from: 'energyFrom', sun: 'energySun', to: 'energyTo' } as const
/** The usual choice of these: the meters of the energy dashboard in Home Assistant. */
const USUAL = 'sensor.energy_dashboard'
/** The meters that someone chose, or nothing. Then those that stay usual are not counted at all: Home Assistant takes all three from one place. */
export const metersOf = (choices: Choices = {}) => {
  const chosen = Object.entries(CHOICES).map(([key, name]) => [key, (choices[name] ?? []).map(({ id }) => id).filter((id) => id !== USUAL)]).filter(([, ids]) => ids.length)
  return chosen.length ? { meters: Object.fromEntries(chosen) } : {}
}

type State = { period: string, back: number, bar: number | null }
/** What a view gives and gets is in `views.ts`. */
export const energy = (app: App<State>): View<State, Says['energy']> => {
  const span = () => spanOf(app.my.period, app.my.back, new Date())
  return {
    state: { period: 'Day', back: 0, bar: null },
    apps: () => (app.home.energy ? [['Energy', 'zap']] : []),
    asks: () => ({ history: app.page.name === 'Energy' && ['ha', 'energy_history', { ...span().input, ...metersOf(app.choices) }, 600] }),
    says: () => { const now = app.home.energy && nowOf(app.home.energy); return now && { sign: 'zap', ...now } },
    pages: {
      Energy: {
        isThere: () => app.home.energy !== null,
        opened: () => app.set({ back: 0, bar: null }),
        aside: () => { const { answer, problem, at } = app.answer('history'); return old(app.home.energy?.oldSince ?? (answer && problem ? at : null)) },
        draw: () => {
          const [{ energy: now }, { period, back, bar }, { name, canGoBack, bars: places }, { answer, problem }] = [app.home, app.my, span(), app.answer('history')]
          if (!now) return null
          const bars = barsOf(places, answer?.rows ?? [])
          const shown = bar === null ? bars : [bars[bar]]
          const [{ from, own, to, used }, isPart] = [totalsOf(shown), partsMissing(shown)]
          const isLost = problem && !answer
          return html`${flow(now)}
            <div class="when">${arrow('chevron-left', 'Before', 1, canGoBack)}<h2>${bars[bar ?? -1]?.full ?? name}</h2>${arrow('chevron-right', 'Next', -1, back > 0)}</div>${tabs(Object.keys(PERIODS), period, (one) => on('period', one))}
            <div class="chart">${isLost ? html`<p class="lost">${icon('circle-alert')}${problem}</p>` : chart(bars, bar)}</div>
            ${!isLost && html`<div class="totals">${total('', 'Used', used, isPart.used, ' kWh')}${total('full', 'Grid', from, isPart.from)}${now.hasSun && html`${total('open', 'Sun', own, isPart.own)}${total('rest', 'Sent', to, isPart.to)}`}</div>`}`
        },
      },
    },
    does: {
      period: (period) => app.set({ period, back: 0, bar: null }),
      shift: (by) => app.set({ back: Math.max(0, app.my.back + Number(by)), bar: null }),
      bar: (i) => app.set({ bar: app.my.bar === Number(i) ? null : Number(i) }),
    },
  }
}
