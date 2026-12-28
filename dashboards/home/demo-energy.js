/** The meters and the forecast of the home in `demo.js`. The same day always gives the same numbers. */
const SUN = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.4, 0.7, 0.8, 0.7, 0.5, 0.2, 0, 0, 0, 0, 0, 0, 0, 0]
const USED = [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.5, 1, 0.8, 0.5, 0.4, 0.5, 1.1, 0.7, 0.4, 0.4, 0.4, 0.9, 1.6, 0.6, 0.5, 0.6, 0.5, 0.3]
const DAY = 86_400_000

/** Between 0.6 and 1.4, always the same for this day. */
const luck = (day) => 0.6 + Math.abs(Math.sin(day.getTime() / DAY * 12.9898) * 43758.5453) % 1 * 0.8
/** In December little, in June a lot. */
const season = (day) => 1 + 3 * (1 - Math.cos((day.getMonth() + 0.5) / 12 * 2 * Math.PI)) / 2
const round = (value) => Math.round(value * 1000) / 1000
const rowOf = (start, sun, used) => { const to = Math.max(0, sun - used * 0.6); return { start: start.toISOString(), from: round(used - sun + to), sun: round(sun), to: round(to), used: round(used) } }
const hourRow = (at) => rowOf(at, SUN[at.getHours()] * luck(at) * season(at), USED[at.getHours()] * luck(new Date(at.getTime() + 7 * DAY)))
const sumOf = (start, rows) => { const all = (key) => round(rows.reduce((sum, row) => sum + row[key], 0)); return { start: start.toISOString(), from: all('from'), sun: all('sun'), to: all('to'), used: all('used') } }
const NEXT = {
  hour: (at) => new Date(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours() + 1),
  day: (at) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1),
  month: (at) => new Date(at.getFullYear(), at.getMonth() + 1),
}
const startsOf = (period, from, until) => { const all = []; for (let at = from; at < until; at = NEXT[period](at)) all.push(at); return all }
const momentOf = (text) => new Date(`${text}T00:00`)

const history = ({ period = 'day', start, end }) => {
  const now = new Date()
  const usual = { hour: new Date(now.getFullYear(), now.getMonth(), now.getDate()), day: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29), month: new Date(now.getFullYear(), now.getMonth() - 11) }
  const until = end && momentOf(end) < now ? momentOf(end) : now
  const starts = startsOf(period, start ? momentOf(start) : usual[period], until).filter((at) => period !== 'hour' || NEXT.hour(at) <= now)
  const hoursOf = (at) => startsOf('hour', at, new Date(Math.min(NEXT[period](at), now))).map(hourRow)
  /** The meter jumped in May, and the one of the sun is there since March. */
  const isJump = (at) => at.getMonth() === 4 && period === 'month'
  const rowsOf = (at) => (period === 'hour' ? hourRow(at) : sumOf(at, hoursOf(at)))
  const known = (at) => ({ ...rowsOf(at), ...(at < new Date(now.getFullYear(), 2) && { sun: null, to: null, used: null }), ...(isJump(at) && { from: null, used: null }) })
  return { unit: 'kWh', rows: starts.map(known) }
}

export const energyActions = { energy_history: history }

const HOUR = 3_600_000
const forecastOf = (at, condition, temperature, precipitation, wind = 14, templow = null) => (
  { datetime: at.toISOString(), condition, temperature, templow, precipitation, precipitation_probability: null, wind_speed: wind, wind_bearing: 250, humidity: null })
const DAYS = [['rainy', 6, 1], ['cloudy', 5, 0, 0.1], ['sunny', 3, -2, 0], ['partlycloudy', 4, -1, 0], ['rainy', 7, 3, 6.4], ['cloudy', 6, 2, 0.3]]
/** 48 hours from now and six days. `rain` in mm by the hour falls today. */
export const forecast = (rain) => {
  const now = new Date()
  const [today, tomorrow] = [0, 1].map((later) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + later))
  const hourly = Array.from({ length: 48 }, (_, i) => new Date(Math.floor(now.getTime() / HOUR) * HOUR + i * HOUR)).map((at) => {
    const wet = at < tomorrow ? rain[at.getHours()] ?? 0 : 0
    return forecastOf(at, wet ? 'rainy' : 'partlycloudy', Math.round((3 + 3 * Math.cos((at.getHours() - 14) / 12 * Math.PI)) * 10) / 10, wet, 10 + at.getHours() / 2)
  })
  const all = Object.values(rain).reduce((sum, one) => sum + one, 0)
  return { hourly, daily: DAYS.map(([condition, high, low, wet = all], i) => forecastOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i), condition, high, wet, 14, low)) }
}
