/** A weekday of one page, to compare when a screen connects. `node docs/11-simulation.mjs`. The day is made up, see `day`. */
const HOUR = 60
const at = (hours, minutes = 0) => hours * HOUR + minutes
const DAY = at(24)
/** Nobody knows how a fixed pause meets the full hour, so each is tried with every first minute. */
const STARTS = Array.from({ length: 30 }, (_, minute) => minute)
/** People look at the page when they are home and awake. */
const isWatched = (minute) => (minute >= at(6, 45) && minute < at(8, 30)) || (minute >= at(16, 30) && minute < at(23))

/** The same day every time. */
const random = (() => {
  let state = 7
  return () => { state = (state * 1664525 + 1013904223) % 2 ** 32; return state / 2 ** 32 }
})()
const some = (count, from, to) => Array.from({ length: count }, () => from + random() * (to - from))
const day = {
  /** The page can be drawn for these before they come: midnight, appointments that start and end, the bins at 18:00. */
  known: [0, at(8), at(9), at(10, 30), at(13), at(14), at(17, 30), at(18), at(18, 30), at(20), at(21, 30)],
  /** Weather every half hour, groceries in the evening, an appointment that someone moves. */
  slow: [...Array.from({ length: 34 }, (_, i) => at(6) + (i + random()) * 30), ...some(8, at(17), at(18, 30)), ...some(4, at(20), at(22)), at(12, 10), at(15, 40)],
  /** Lamps and doors, by someone else. */
  home: [...some(25, at(6, 45), at(8, 30)), ...some(45, at(16, 30), at(23))],
  /** The doorbell, and a message. */
  urgent: [at(7, 50), at(17, 12), at(19, 5), at(20, 47)],
}

const every = (pause) => () => pause
/** Often while someone looks, before they come, and hardly while nobody does. */
const byTheHour = (often) => (minute) => {
  if (isWatched(minute)) return often
  const next = [at(6, 45), at(16, 30), DAY].find((moment) => moment > minute)
  return Math.min(next - minute, 4 * HOUR)
}
const connectionsOf = (pause, start) => {
  const all = [start]
  while (all.at(-1) < DAY) all.push(all.at(-1) + pause(all.at(-1)))
  return all
}
const mean = (numbers) => numbers.reduce((sum, one) => sum + one, 0) / numbers.length

/** What is late, in minutes, counts only when someone could see it. `wrong` is the share of that time in which something on the page is old. */
const simulate = ({ pause, isAhead, isHeard }) => {
  const runs = STARTS.map((start) => {
    const connections = connectionsOf(pause, start)
    const shownAt = (kind, moment) => (isHeard || (kind === 'known' && isAhead) ? moment : connections.find((one) => one >= moment) ?? DAY)
    const news = Object.entries(day).flatMap(([kind, moments]) => moments.filter(isWatched).map((moment) => ({ kind, moment, shown: shownAt(kind, moment) })))
    const minutes = Array.from({ length: DAY }, (_, minute) => minute).filter(isWatched)
    const wrong = minutes.filter((minute) => news.some(({ moment, shown }) => moment <= minute && shown > minute)).length / minutes.length
    return { count: isHeard ? 1 : connections.filter((moment) => moment < DAY).length, news, wrong }
  })
  const lateOf = (kind) => {
    const all = runs.flatMap(({ news }) => news.filter((one) => one.kind === kind).map(({ moment, shown }) => shown - moment))
    return `${mean(all).toFixed(0)} / ${Math.max(...all).toFixed(0)}`
  }
  return { connections: Math.round(mean(runs.map(({ count }) => count))), ...Object.fromEntries(Object.keys(day).map((kind) => [kind, lateOf(kind)])), wrong: `${Math.round(mean(runs.map(({ wrong }) => wrong)) * 100)} %` }
}

console.table(Object.fromEntries(Object.entries({
  'every 5 min': { pause: every(5) }, 'every 15 min, today': { pause: every(15) }, 'every 30 min': { pause: every(30) },
  'server decides, 15 min': { pause: byTheHour(15), isAhead: true }, 'server decides, 30 min': { pause: byTheHour(30), isAhead: true },
  'with an ear': { pause: every(DAY), isAhead: true, isHeard: true },
}).map(([name, how]) => [name, simulate(how)])))
console.log(`Changes: ${Object.entries(day).map(([kind, { length }]) => `${kind} ${length}`).join(', ')}`)

/** mAh a day of the radio alone. A connection of 3.3 to 10 s at 120 mA is assumed, the ear is 2.45 mA from Espressif's table. */
const perConnection = [3.3, 10].map((seconds) => 120 * seconds / 3600)
const ear = 2.45 * 24
console.log(`One connection ${perConnection.map((one) => one.toFixed(2)).join(' to ')} mAh, the ear ${ear.toFixed(0)} mAh a day, as much as one connection every ${perConnection.map((one) => (DAY / (ear / one)).toFixed(1)).join(' to ')} min`)
