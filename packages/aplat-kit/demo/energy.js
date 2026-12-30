/** The meters and the weather of the home in `house.js`. The same day always gives the same numbers. In kWh for each hour. */
const MADE = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.4, 0.7, 0.8, 0.7, 0.5, 0.2, 0, 0, 0, 0, 0, 0, 0, 0]
const USED = [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.5, 1, 0.8, 0.5, 0.4, 0.5, 1.1, 0.7, 0.4, 0.4, 0.4, 0.9, 1.6, 0.6, 0.5, 0.6, 0.5, 0.3]
const DAY = 86_400_000
const HOUR = 3_600_000

/** Between 0.6 and 1.4, always the same for this day. */
const luck = (day) => 0.6 + Math.abs(Math.sin(day.getTime() / DAY * 12.9898) * 43758.5453) % 1 * 0.8
/** In December little, in June a lot. */
const season = (day) => 1 + 3 * (1 - Math.cos((day.getMonth() + 0.5) / 12 * 2 * Math.PI)) / 2
const round = (value) => Math.round(value * 1000) / 1000
const rowOf = (start, sun, used) => { const to = Math.max(0, sun - used * 0.6); return { start: start.toISOString(), from: round(used - sun + to), sun: round(sun), to: round(to), used: round(used) } }
const hourRow = (at) => rowOf(at, MADE[at.getHours()] * luck(at) * season(at), USED[at.getHours()] * luck(new Date(at.getTime() + 7 * DAY)))
const sumOf = (start, rows) => { const all = (key) => round(rows.reduce((sum, row) => sum + row[key], 0)); return { start: start.toISOString(), from: all('from'), sun: all('sun'), to: all('to'), used: all('used') } }
const NEXT = {
  hour: (at) => new Date(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours() + 1),
  day: (at) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1),
  month: (at) => new Date(at.getFullYear(), at.getMonth() + 1),
}
const startsOf = (period, from, until) => { const all = []; for (let at = from; at < until; at = NEXT[period](at)) all.push(at); return all }
const startOf = (text) => new Date(`${text}T00:00`)

/** `energy_history` of Home Assistant. */
export const energyHistory = ({ period = 'day', start, end }, now) => {
  const usual = { hour: new Date(now.getFullYear(), now.getMonth(), now.getDate()), day: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29), month: new Date(now.getFullYear(), now.getMonth() - 11) }
  const until = end && startOf(end) < now ? startOf(end) : now
  const starts = startsOf(period, start ? startOf(start) : usual[period], until).filter((at) => period !== 'hour' || NEXT.hour(at) <= now)
  const hoursOf = (at) => startsOf('hour', at, new Date(Math.min(NEXT[period](at), now))).map(hourRow)
  /** The meter jumped in May, and the one of the sun is there since March. */
  const isJump = (at) => at.getMonth() === 4 && period === 'month'
  const rowsOf = (at) => (period === 'hour' ? hourRow(at) : sumOf(at, hoursOf(at)))
  const known = (at) => ({ ...rowsOf(at), ...(at < new Date(now.getFullYear(), 2) && { sun: null, to: null, used: null }), ...(isJump(at) && { from: null, used: null }) })
  return { unit: 'kWh', rows: starts.map(known) }
}

const forecastOf = (at, condition, temperature, precipitation, wind = 14, templow = null) => (
  { datetime: at.toISOString(), condition, temperature, templow, precipitation, precipitation_probability: null, wind_speed: wind, wind_bearing: 250, humidity: null })
/** Warmest in the early afternoon. */
const warmthAt = (hour) => Math.round((3 + 3 * Math.cos((hour - 14) / 12 * Math.PI)) * 10) / 10
const DAYS = [['rainy', 6, 1], ['cloudy', 5, 0, 0.1], ['sunny', 3, -2, 0], ['partlycloudy', 4, -1, 0], ['rainy', 7, 3, 6.4], ['cloudy', 6, 2, 0.3]]
/** What falls today, in mm by the hour. */
const RAIN = { 17: 1.2, 18: 2.6, 19: 4.1, 20: 2.8, 21: 0.9 }
/** 48 hours from now and six days. */
export const forecast = (now) => {
  const [today, tomorrow] = [0, 1].map((later) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + later))
  const hourly = Array.from({ length: 48 }, (_, i) => new Date(Math.floor(now.getTime() / HOUR) * HOUR + i * HOUR)).map((at) => {
    const wet = at < tomorrow ? RAIN[at.getHours()] ?? 0 : 0
    return forecastOf(at, wet ? 'rainy' : 'partlycloudy', warmthAt(at.getHours()), wet, 10 + at.getHours() / 2)
  })
  const all = Object.values(RAIN).reduce((sum, one) => sum + one, 0)
  return { hourly, daily: DAYS.map(([condition, high, low, wet = all], i) => forecastOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i), condition, high, wet, 14, low)) }
}
const isDay = (now) => now.getHours() * 60 + now.getMinutes() > 525 && now.getHours() * 60 + now.getMinutes() < 998
export const weatherNow = (now) => ({ state: RAIN[now.getHours()] ? 'rainy' : isDay(now) ? 'partlycloudy' : 'clear-night', temperature: 4, unit: '°C', ...forecast(now) })

/** In watts at each hour, with a straight line between. */
const SUN = [0, 0, 0, 0, 0, 0, 0, 0, 0, 40, 220, 480, 760, 830, 700, 540, 160, 0, 0, 0, 0, 0, 0, 0, 0]
const USE = [290, 270, 260, 260, 270, 300, 420, 980, 860, 520, 430, 480, 1150, 690, 410, 390, 420, 940, 1080, 620, 540, 610, 480, 330, 300]
const watts = (values) => (at) => { const h = at.getHours(); return Math.round(values[h] + (values[h + 1] - values[h]) * at.getMinutes() / 60) }
export const [sunAt, useAt] = [SUN, USE].map(watts)

/** Open-Meteo, as asked for by the hour. Any other field that a page wants is 0. */
export const openMeteo = ({ query }, now) => {
  const days = Number(Object(query).forecast_days ?? 7)
  const times = Array.from({ length: days * 24 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), i))
  const wetAt = (at) => (at.getDate() === now.getDate() ? RAIN[at.getHours()] ?? 0 : 0)
  const known = {
    temperature_2m: (at) => warmthAt(at.getHours()), precipitation: wetAt, rain: wetAt, precipitation_probability: (at) => (wetAt(at) ? 90 : 10), weather_code: (at) => (wetAt(at) ? 61 : 2),
    is_day: (at) => Number(isDay(at)), wind_speed_10m: (at) => 10 + at.getHours() / 2, wind_direction_10m: () => 250, relative_humidity_2m: (at) => (wetAt(at) ? 92 : 78), cloud_cover: (at) => (wetAt(at) ? 100 : 40),
  }
  const fields = String(Object(query).hourly ?? 'temperature_2m,precipitation').split(',')
  return {
    latitude: 52.5, longitude: 13.4, timezone: 'Europe/Berlin', hourly_units: { temperature_2m: '°C', precipitation: 'mm' },
    current: { time: times[0].toLocaleString('sv').slice(0, 16).replace(' ', 'T'), temperature_2m: warmthAt(now.getHours()), weather_code: 2, is_day: isDay(now) ? 1 : 0 },
    hourly: { time: times.map((at) => at.toLocaleString('sv').slice(0, 16).replace(' ', 'T')), ...Object.fromEntries(fields.map((field) => [field, times.map(known[field] ?? (() => 0))])) },
  }
}
/** What electricity costs, by the hour, in euro for each MWh. */
const PRICES = [92, 88, 85, 84, 86, 95, 118, 140, 132, 101, 78, 55, 41, 38, 44, 62, 95, 138, 162, 158, 131, 112, 99, 90]
export const prices = ({ query }, now) => {
  const { start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), end = Number(start) + DAY } = Object(query)
  const hours = Array.from({ length: Math.min(72, Math.ceil((end - start) / HOUR)) }, (_, i) => new Date(Number(start) + i * HOUR))
  return { object: 'list', data: hours.map((at) => ({ start_timestamp: at.getTime(), end_timestamp: at.getTime() + HOUR, marketprice: PRICES[at.getHours()], unit: 'Eur/MWh' })) }
}
