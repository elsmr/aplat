/** Weather: now, the days that come, and hour by hour. */
import { html, icon, old, on, tabs, today } from './parts.js'
import { SKIES, SNOW, clockOf, isWet, signOf } from './things.js'

const HOUR = 3_600_000
/** In mm. Less in a whole day is not worth a word. */
const RAINY_DAY = 1
const [NEXT, LATER] = ['Next 24 hours', 'After that']

const isSameDay = (a, b) => a.toDateString() === b.toDateString()
const weekday = (at, weekday) => at.toLocaleDateString('en-GB', { weekday })
const round = (value) => (value === null ? null : Math.round(value))
const skyOf = (condition) => SKIES[condition]?.[1] ?? ''

/** From this hour on, 24 for each of the two parts. */
export const hoursOf = ({ hourly }, now) => {
  const hours = hourly.map((hour) => ({ ...hour, at: new Date(hour.datetime) })).filter(({ at }) => at.getTime() + HOUR > now)
  return [hours.slice(0, 24), hours.slice(24, 48)]
}
/** From today on. */
export const daysOf = ({ daily }, now) => daily.map((day) => ({ ...day, at: new Date(day.datetime) })).filter(({ at }) => at >= now || isSameDay(at, now))
  .map(({ at, condition, temperature, templow, precipitation }) => ({ at, condition, high: round(temperature), low: round(templow), rain: precipitation }))
const isRainy = ({ rain, condition }) => (rain === null ? isWet({ precipitation: null, condition }) : rain >= RAINY_DAY)

const rangeOf = ({ low, high }) => [low, high].filter((one) => one !== null).map((one) => `${one}°`).join(' to ')
const dayAfter = (now) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)

/** What matters of the weather in a few words: `title` is when it changes, `about` what is worth knowing next to that. */
export const outlookOf = (weather, now) => {
  const [[hour, ...hours]] = hoursOf(weather, now)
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
    return { title: `${SNOW.includes(next.condition) ? 'Snow' : 'Rain'}${isTomorrow ? ' tomorrow' : ''} from ${clockOf(next.at)}`, about: dry ? `Dry again at ${clockOf(dry.at)}` : '' }
  }
  const rainy = days.find((day) => !isSameDay(day.at, now) && isRainy(day))
  return {
    title: rainy ? `Dry until ${rainy === tomorrow ? 'tomorrow' : weekday(rainy.at, 'long')}` : days.length > 4 ? 'Dry all week' : skyOf(weather.state),
    about: tomorrow ? [`Tomorrow ${skyOf(tomorrow.condition).toLowerCase()}`.trim(), rangeOf(tomorrow)].filter(Boolean).join(', ') : '',
  }
}

/** For a line on Home: how cold it gets tonight, and in the evening what comes tomorrow. */
export const glanceOf = (weather, now) => {
  const { title, about } = outlookOf(weather, now)
  if (/^(Rain|Snow) |^Dry again/.test(title)) return { title, about }
  const night = hoursOf(weather, now)[0].filter(({ at, temperature }) => temperature !== null && (at.getHours() >= 21 || at.getHours() < 7)).map(({ temperature }) => Math.round(temperature))
  const tomorrow = daysOf(weather, now).find(({ at }) => isSameDay(at, dayAfter(now)))
  const range = tomorrow && rangeOf(tomorrow)
  return { title, about: now.getHours() < 18 && night.length ? `${Math.min(...night)}° tonight` : range ? `Tomorrow ${range}` : '' }
}

const FROM = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
export const windOf = ({ wind_speed: speed, wind_bearing: bearing } = {}) => (speed == null ? '' : speed < 2 ? 'No wind' : `Wind ${Math.round(speed)} km/h${bearing == null ? '' : ` from the ${FROM[Math.round(bearing / 45) % 8]}`}`)

const RANGE = 230
const row = (scale, now, hasLater) => ({ at, condition, high, low, rain }) => {
  const isToday = isSameDay(at, now)
  const inside = html`<b>${isToday ? 'Today' : weekday(at, 'short')}</b><i>${signOf(condition) && icon(signOf(condition), 68)}</i><small>${rain >= 0.5 && `${Math.round(rain)} mm`}</small><span>${low !== null && `${low}°`}</span>
    <svg class="range" width="${RANGE}" height="20"><path d="M0 10H${RANGE}"/>${low !== null && high !== null && html`<rect x="${Math.min(RANGE - 20, scale(low))}" width="${Math.max(20, scale(high) - scale(low))}" height="20" rx="10"/>`}</svg><b>${high !== null && `${high}°`}</b>`
  return isToday || hasLater(at) ? html`<button ${on('part', isToday ? NEXT : LATER)}>${inside}</button>` : html`<div>${inside}</div>`
}
const week = (days, now, later) => {
  const all = days.flatMap(({ low, high }) => [low, high]).filter((one) => one !== null)
  const [least, most] = [Math.min(...all), Math.max(...all)]
  return days.map(row((degrees) => (degrees - least) / Math.max(1, most - least) * RANGE, now, (day) => later.some(({ at }) => isSameDay(at, day))))
}

const [WIDTH, TOP, TALL] = [1648, 90, 190]
const STEP = WIDTH / 24
const middle = (i) => (i + 0.5) * STEP
const times = (hours) => hours.map(({ at }, i) => i % 4 === 1 && html`<text x="${middle(i)}" y="${TOP + TALL + 62}">${clockOf(at)}</text>`)
const rainBars = (hours) => {
  const most = Math.max(...hours.map(({ precipitation }) => precipitation))
  const first = hours.findIndex(({ precipitation }) => precipitation === most)
  const tall = (rain) => rain / Math.max(2, most) * TALL
  return html`${hours.map((hour, i) => hour.precipitation !== null && isWet(hour) && html`<rect x="${i * STEP + 5}" y="${TOP + TALL - tall(hour.precipitation)}" width="${STEP - 10}" height="${tall(hour.precipitation)}" rx="8"/>`)}<text class="most" x="${middle(first)}" y="${TOP + TALL - tall(most) - 24}">${most} mm</text>`
}
/** A line through the hours that are known. */
const warmth = (hours) => {
  const known = hours.flatMap(({ temperature }, i) => (temperature === null ? [] : [{ i, degrees: Math.round(temperature) }]))
  if (!known.length) return ''
  const all = known.map(({ degrees }) => degrees)
  const [least, most] = [Math.min(...all) - 1, Math.max(...all)]
  const y = (degrees) => TOP + (most - degrees) / (most - least) * (TALL - 40)
  const points = known.map(({ i, degrees }) => [middle(i), y(degrees)])
  const curve = points.map(([x, to], i) => { const [before, from] = points[i - 1] ?? []; return i === 0 ? `M${x} ${to}` : `C${(before + x) / 2} ${from} ${(before + x) / 2} ${to} ${x} ${to}` }).join('')
  return html`<path class="curve" d="${curve}"/>${known.map(({ i, degrees }) => i % 4 === 1 && html`<text class="degrees" x="${middle(i)}" y="${y(degrees) - 34}">${degrees}°</text>`)}`
}
const hasRain = (hours) => hours.some((hour) => hour.precipitation !== null && isWet(hour))

/** What a view gives and gets is in `views.js`. */
export const weather = (app) => ({
  state: { part: NEXT },
  apps: () => (app.home.outside ? [['Weather', 'cloud-sun']] : []),
  says: () => (app.home.outside ? { sign: app.home.outside.sign ?? 'cloud', ...glanceOf(app.home.weather, new Date()) } : null),
  pages: {
    Weather: {
      isThere: () => app.home.outside !== null,
      opened: () => app.set({ part: NEXT }),
      draw: () => {
        const [{ outside: { sign, degrees, oldSince }, weather: all, sunTimes: { rise, set } }, now] = [app.home, new Date()]
        const [next, later] = hoursOf(all, now)
        const [days, { title, about }, isLater] = [daysOf(all, now), outlookOf(all, now), app.my.part === LATER && later.length > 0]
        const hours = isLater ? later : next
        return html`<section class="now"><p>${sign && icon(sign, 200)}${degrees !== null && html`<b>${degrees}°</b>`}</p><h2>${title}</h2><p>${about}</p>
            <p>${windOf(next[0])}</p><p>${rise && set && `Sun from ${clockOf(rise)} to ${clockOf(set)}`}</p>${old(oldSince)}</section>
          <section class="week" ${today()}>${week(days, now, later)}</section>
          ${hours.length > 0 && html`<h2 class="what">${hasRain(hours) ? 'Rain per hour' : 'Hour by hour'}</h2>${later.length > 0 && tabs([NEXT, LATER], isLater ? LATER : NEXT, (one) => on('part', one))}
            <svg class="hours" width="${WIDTH}" height="360">${hasRain(hours) ? rainBars(hours) : warmth(hours)}${times(hours)}<path d="M0 ${TOP + TALL + 2}H${WIDTH}"/></svg>`}`
      },
    },
  },
  does: { part: (part) => app.set({ part }) },
})
