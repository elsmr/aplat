/** Weather: now, the days that come, and hour by hour. */
import type { Forecast, Thing } from '/kit/aplat.d.ts'
import { column } from './energy.ts'
import { html, icon, old, on, pill, tabs, today } from './parts.ts'
import { SKIES, SNOW, clockOf, isWet, signOf } from './things.ts'
import type { App, View } from './views.ts'

/** What is read of an hour, of a day and of all. */
export type Hour = Pick<Forecast, 'datetime' | 'condition' | 'temperature' | 'precipitation' | 'wind_speed'>
export type Day = Pick<Forecast, 'datetime' | 'condition' | 'temperature' | 'templow' | 'precipitation'>
export type Weather = Pick<Thing<'weather'>, 'state'> & { hourly: readonly Hour[], daily: readonly Day[] }
type Hours = ReturnType<typeof hoursOf>
type Days = ReturnType<typeof daysOf>

const HOUR = 3_600_000
/** In mm. Less in a whole day is not worth a word. */
const RAINY_DAY = 1
const [RAIN, WARMTH] = ['Rain', 'Temperature']

const isSameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
const weekday = (at: Date, weekday: 'long' | 'short') => at.toLocaleDateString('en-GB', { weekday })
const round = (value: number | null) => (value === null ? null : Math.round(value))
const skyOf = (condition: string | null) => SKIES[condition ?? '']?.[1] ?? ''

/** From this hour on. */
export const hoursOf = ({ hourly }: Weather, now: Date) => hourly.map((hour) => ({ ...hour, at: new Date(hour.datetime) })).filter(({ at }) => at.getTime() + HOUR > now.getTime()).slice(0, 48)
/** So many show at once. */
const SEEN = 24
/** From today on. */
export const daysOf = ({ daily }: Weather, now: Date) => daily.map((day) => ({ ...day, at: new Date(day.datetime) })).filter(({ at }) => at >= now || isSameDay(at, now))
  .map(({ at, condition, temperature, templow, precipitation }) => ({ at, condition, high: round(temperature), low: round(templow), rain: precipitation }))
const isRainy = ({ rain, condition }: Days[number]) => (rain === null ? isWet({ precipitation: null, condition }) : rain >= RAINY_DAY)

const dayAfter = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)

/** What matters of the weather in a few words: `title` is when it changes, `about` what is worth knowing next to that. */
export const outlookOf = (weather: Weather, now: Date) => {
  const [hour, ...hours] = hoursOf(weather, now).slice(0, SEEN)
  const days = daysOf(weather, now)
  const tomorrow = days.find(({ at }) => isSameDay(at, dayAfter(now)))
  const isWetNow = hour !== undefined && isWet(hour)
  const change = hours.findIndex((one) => isWet(one) !== isWetNow)
  const next = hours[change]
  /** The night still belongs to today. */
  const isTomorrow = next && !isSameDay(next.at, now) && next.at.getHours() >= 6
  if (isWetNow) return { title: next ? `Dry again${isTomorrow ? ' tomorrow' : ''} at ${clockOf(next.at)}` : skyOf(hour.condition), about: next ? skyOf(hour.condition) : '' }
  if (next) {
    const dry = hours.slice(change).find((one) => !isWet(one))
    return { title: `${SNOW.includes(next.condition ?? '') ? 'Snow' : 'Rain'}${isTomorrow ? ' tomorrow' : ''} from ${clockOf(next.at)}`, about: dry ? `Dry again at ${clockOf(dry.at)}` : '' }
  }
  const rainy = days.find((day) => !isSameDay(day.at, now) && isRainy(day))
  return {
    title: rainy ? `Dry until ${rainy === tomorrow ? 'tomorrow' : weekday(rainy.at, 'long')}` : days.length > 4 ? 'Dry all week' : skyOf(weather.state),
    about: '',
  }
}

/** In km/h, by Beaufort: from 2, 4, 6 and 8. */
const WINDS: readonly (readonly [from: number, word: string])[] = [[62, 'Storm'], [39, 'Strong'], [20, 'Fresh'], [6, 'Light'], [0, 'Calm']]
export const windOf = (speed: number | null | undefined) => (speed == null ? null : WINDS.find(([from]) => speed >= from)?.[1])

const RANGE = 160
const row = (scale: (degrees: number) => number, now: Date, hours: Hours) => ({ at, condition, high, low, rain }: Days[number]) => {
  const first = hours.findIndex((hour) => isSameDay(hour.at, at))
  const inside = html`<b>${isSameDay(at, now) ? 'Today' : weekday(at, 'short')}</b><i>${signOf(condition) && icon(signOf(condition) ?? '', 68)}</i><small>${rain !== null && rain >= 0.5 && `${Math.round(rain)} mm`}</small><span>${low !== null && `${low}°`}</span>
    <svg class="range" width="${RANGE}" height="20"><path d="M0 10H${RANGE}"/>${low !== null && high !== null && html`<rect x="${Math.min(RANGE - 20, scale(low))}" width="${Math.max(20, scale(high) - scale(low))}" height="20" rx="10"/>`}</svg><b>${high !== null && `${high}°`}</b>`
  return first >= 0 ? html`<button ${on('hour', first)}>${inside}</button>` : html`<div>${inside}</div>`
}
const week = (days: Days, now: Date, hours: Hours) => {
  const all = days.flatMap(({ low, high }) => [low, high]).filter((one) => one !== null)
  const [least, most] = [Math.min(...all), Math.max(...all)]
  return days.map(row((degrees) => (degrees - least) / Math.max(1, most - least) * RANGE, now, hours))
}

const [STEP, TOP, TALL] = [1680 / SEEN, 90, 190]
const middle = (i: number) => (i + 0.5) * STEP
const isNamed = ({ at }: { at: Date }) => at.getHours() % 4 === 0
const times = (hours: Hours) => hours.map((hour, i) => isNamed(hour) && html`<text class="${hour.at.getHours() === 0 && 'day'}" x="${middle(i)}" y="${TOP + TALL + 62}">${hour.at.getHours() ? clockOf(hour.at) : weekday(hour.at, 'short')}</text>`)

/** From one evening to the next morning, behind the hours. The sun is up as long tomorrow as today, for so short a time. */
const nights = (hours: Hours, rise: Date | null, set: Date | null) => {
  if (!rise || !set || !hours.length) return ''
  const [start, day] = [hours[0].at.getTime(), 24 * HOUR]
  const sunset = [set.getTime()].map((at) => at - Math.ceil((at - start) / day + 1) * day)[0]
  const long = ((rise.getTime() - set.getTime()) % day + day) % day
  const x = (at: number) => Math.min(hours.length * STEP, Math.max(0, (at - start) / HOUR * STEP))
  return [0, 1, 2, 3, 4].map((i) => [x(sunset + i * day), x(sunset + i * day + long)]).filter(([from, to]) => to > from).map(([from, to]) => html`<i class="rest night" style="left:calc(var(--edge) + ${from}px);width:${to - from}px"></i>`)
}

const isRain = (hour: Hour) => hour.precipitation !== null && isWet(hour)
/** The hours that say how much falls: the most of each shower, and never two so near that their numbers touch. */
export const peaksOf = (hours: Hours) => {
  const rainAt = (i: number) => hours[i]?.precipitation ?? 0
  return hours.flatMap((hour, i) => (isRain(hour) && rainAt(i) >= rainAt(i - 1) && rainAt(i) >= rainAt(i + 1) ? [i] : []))
    .toSorted((a, b) => rainAt(b) - rainAt(a)).reduce<number[]>((kept, i) => (kept.some((one) => Math.abs(one - i) < 3) ? kept : [...kept, i]), [])
}
const nothing = (text: string) => html`<text x="${SEEN / 2 * STEP}" y="${TOP + TALL / 2}">${text}</text>`
const rainBars = (hours: Hours) => {
  const most = Math.max(2, ...hours.map(({ precipitation }) => precipitation ?? 0))
  const tall = (i: number) => (hours[i].precipitation ?? 0) / most * TALL
  return html`${hours.map((hour, i) => isRain(hour) && html`<path class="column" d="${column(i * STEP + 5, TOP + TALL - tall(i), STEP - 10, tall(i))}"/>`)}
    ${peaksOf(hours).map((i) => html`<text class="most" x="${middle(i)}" y="${TOP + TALL - tall(i) - 24}">${hours[i].precipitation} mm</text>`)}
    ${!hours.some(isRain) && nothing(hours.some(({ precipitation }) => precipitation !== null) ? 'No rain' : 'Not known')}`
}
/** A line through the hours that are known. */
const warmth = (hours: Hours) => {
  const known = hours.flatMap(({ temperature }, i) => (temperature === null ? [] : [{ i, degrees: temperature }]))
  if (!known.length) return nothing('Not known')
  const all = known.map(({ degrees }) => degrees)
  const [least, most] = [Math.min(...all) - 1, Math.max(...all)]
  const y = (degrees: number) => TOP + (most - degrees) / (most - least) * (TALL - 40)
  const points = known.map(({ i, degrees }) => [middle(i), y(degrees)])
  const curve = points.map(([x, y], i) => { const [nextX, nextY] = points[i + 1] ?? [x, y]; return i === 0 ? `M${x} ${y}` : `Q${x} ${y} ${(x + nextX) / 2} ${(y + nextY) / 2}` }).join('')
  return html`<path class="curve" d="${curve}"/>${known.map(({ i, degrees }) => isNamed(hours[i]) && html`<text class="degrees" x="${middle(i)}" y="${y(degrees) - 34}">${Math.round(degrees)}°</text>`)}`
}

const sign = (name: string, text: string | null | undefined) => text && html`<span>${icon(name, 52)}${text}</span>`

type State = { shows: string | null }
/** What a view gives and gets is in `views.ts`. */
export const weather = (app: App<State>): View<State> => {
  /** How far the hours were moved. Not in `my`: that would draw the page anew under the finger. */
  let left = 0
  const moveTo = (to: number) => { const strip = document.querySelector('.on-weather .hours'); if (strip) strip.scrollLeft = to }
  return {
    state: { shows: null },
    apps: () => (app.home.outside ? [['Weather', 'cloud-sun']] : []),
    pages: {
      Weather: {
        isThere: () => app.home.outside !== null,
        opened: () => { left = 0; app.set({ shows: null }) },
        draw: () => {
          const [{ outside, weather: all, sunTimes: { rise, set } }, now] = [app.home, new Date()]
          if (!outside || !all) return null
          const [hours, days, { title, about }] = [hoursOf(all, now), daysOf(all, now), outlookOf(all, now)]
          const shows = app.my.shows ?? (hours.slice(0, SEEN).some(isRain) ? RAIN : WARMTH)
          return html`<section class="now"><p>${outside.sign && icon(outside.sign, 200)}${outside.degrees !== null && html`<b>${outside.degrees}°</b>`}</p><h2>${title}</h2><p>${about}</p>
              <p class="signs">${sign('wind', windOf(hours[0]?.wind_speed))}${sign('sunrise', rise && clockOf(rise))}${sign('sunset', set && clockOf(set))}</p>${old(outside.oldSince)}</section>
            <section class="week" ${today()}>${week(days, now, hours)}</section>
            ${hours.length > 0 && html`${tabs([RAIN, WARMTH], shows, (one) => on('show', one))}<div class="reset" hidden>${pill('Now', on('hour', 0))}</div>
              <div class="hours" data-scroll="hours">${nights(hours, rise, set)}<svg width="${hours.length * STEP}" height="360">${shows === RAIN ? rainBars(hours) : warmth(hours)}${times(hours)}<path d="M0 ${TOP + TALL + 2}H${hours.length * STEP}"/></svg></div>`}`
        },
        drawn: (page) => {
          const [strip, reset] = ['.hours', '.reset'].map((one) => page.querySelector<HTMLElement>(one))
          if (!strip || !reset) return
          const mark = () => { reset.hidden = left < STEP / 2 }
          mark()
          strip.addEventListener('scroll', () => { left = strip.scrollLeft; mark() })
        },
      },
    },
    does: { show: (shows) => app.set({ shows }), hour: (i) => moveTo(Number(i) * STEP) },
  }
}
