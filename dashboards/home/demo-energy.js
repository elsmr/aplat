/** The meters of the home in `demo.js`. The same day always gives the same numbers. */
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
  /** The meter jumped in May. */
  const isJump = (at) => at.getMonth() === 4 && period === 'month'
  return { unit: 'kWh', rows: starts.map((at) => (isJump(at) ? { start: at.toISOString(), from: null, sun: null, to: null, used: null } : period === 'hour' ? hourRow(at) : sumOf(at, hoursOf(at)))) }
}

export const energyActions = { energy_history: history }
