/**
 * Turns the things of a home into what the page draws. Pure: the same things at the same moment always give the same.
 * What is not connected is null or missing here, and then the page does not show it.
 */
import { arrange } from './groups.js'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** Brightness per lamp. A lamp that is not named here is left alone, and so is every lamp on another floor than the ground floor. Only the way to bed goes further. */
export const MOODS = {
  Cooking: { icon: 'cooking-pot', levels: { 'kitchen.ceiling': 100, 'kitchen.counter': 100, 'dining.table': 40, 'dining.wall': 0, 'living.ceiling': 0, 'living.sofa': 0, 'living.shelf': 0, 'hallway.ceiling': 30 } },
  Dining: { icon: 'utensils', levels: { 'kitchen.ceiling': 0, 'kitchen.counter': 30, 'dining.table': 60, 'dining.wall': 30, 'living.ceiling': 0, 'living.sofa': 0, 'living.shelf': 20, 'hallway.ceiling': 20 } },
  TV: { icon: 'tv', levels: { 'kitchen.ceiling': 0, 'kitchen.counter': 0, 'dining.table': 0, 'dining.wall': 0, 'living.ceiling': 0, 'living.sofa': 15, 'living.shelf': 10, 'hallway.ceiling': 0 } },
  /** The way to bed. The bathroom stays as it is: someone may be brushing their teeth. */
  Bed: { icon: 'bed', levels: { 'stairs.ceiling': 30, 'bedroom.ceiling': 40, 'bedroom.bedside': 40, 'kitchen.ceiling': 0, 'kitchen.counter': 0, 'dining.table': 0, 'dining.wall': 0, 'living.ceiling': 0, 'living.sofa': 0, 'living.shelf': 0, 'hallway.ceiling': 0 } },
}
/** A lamp rounds its brightness, so it is seldom exactly what was asked. */
const CLOSE = 3
const FULL = 98
export const isClose = (a, b) => Math.abs(a - b) <= CLOSE
const SCENE_STAYS = 6 * HOUR

const SKIES = {
  sunny: ['sun', 'Sunny'], 'clear-night': ['moon-star', 'Clear'], partlycloudy: ['cloud-sun', 'Partly cloudy'], cloudy: ['cloud', 'Cloudy'], fog: ['cloud-fog', 'Fog'],
  windy: ['wind', 'Windy'], 'windy-variant': ['wind', 'Windy'], rainy: ['cloud-rain', 'Rain'], pouring: ['cloud-rain', 'Heavy rain'], snowy: ['cloud-snow', 'Snow'],
  'snowy-rainy': ['cloud-snow', 'Wet snow'], hail: ['cloud-snow', 'Hail'], lightning: ['cloud-lightning', 'Thunder'], 'lightning-rainy': ['cloud-lightning', 'Thunder'], exceptional: ['circle-alert', 'Extreme weather'],
}
const SNOW = ['snowy', 'snowy-rainy', 'hail']
const WET = [...SNOW, 'rainy', 'pouring', 'lightning-rainy']
/** In mm in an hour. Less is not worth an umbrella. */
const DROPS = 0.2

const ON_SCREEN = ['playing', 'paused', 'buffering', 'on']
const UNITS = { W: { W: 1, kW: 1000, MW: 1_000_000 }, kWh: { Wh: 0.001, kWh: 1, MWh: 1000 } }

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1).replaceAll('-', ' ')
const plural = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`
export const clockOf = (at) => at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export const dateOf = (at) => at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')
const weekday = (at, weekday = 'long') => at.toLocaleDateString('en-GB', { weekday })
/** Like 2026-12-25, in the time zone of the computer. */
const dayOf = (at) => [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
const midnight = (at, later = 0) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + later)

const oldest = (...moments) => moments.filter(Boolean).toSorted()[0] ?? null
/** Also while its app is away: a button that disappears says less than one that says why it does not work. */
const canNow = ({ isThere, can }, action) => isThere && can.includes(action)

/** Null for a moment that nobody knows. */
export const whenOf = (moment, now) => {
  const at = new Date(moment ?? 0)
  if (!at.getTime()) return null
  if (at >= midnight(now)) return clockOf(at)
  return at >= midnight(now, -1) ? 'yesterday' : at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
}
/** What to say of something that is old, or null when it is right. */
export const ageOf = (oldSince, now) => (!oldSince ? null : whenOf(oldSince, now) ? `Updated ${whenOf(oldSince, now)}` : 'Not updated')

/** The newest message, and how many more there are. A text that the page does not show is a reason to open it too. */
export const messageOf = ([newest, ...others], now) => (!newest ? null : {
  id: newest.id, title: newest.title, text: newest.text, canOpen: newest.hasMore || newest.text !== '',
  when: [whenOf(newest.at, now), others.length > 0 && `${others.length} more`].filter(Boolean).join(', '),
})

const LOW = 20
const RUNS_ON = { none: 'No battery', battery: 'On the battery', usb: 'Not charging', charging: 'Charging', full: 'Full, on USB' }
/** What this screen runs on, null while nobody knows. */
export const batteryOf = (battery) => {
  const words = RUNS_ON[battery?.power]
  if (!words) return null
  const { power, percent } = battery
  const level = percent === null ? '' : `${percent}%`
  const sign = power === 'charging' ? 'battery-charging' : power !== 'battery' ? 'plug' : percent < 40 ? 'battery-low' : percent < 75 ? 'battery-medium' : 'battery-full'
  return { sign, level, words, isLow: power === 'battery' && percent < LOW, isCharging: power === 'charging' }
}

const SIGNALS = [['wifi-low', 'Weak'], ['wifi-high', 'Fair'], ['wifi', 'Good'], ['wifi', 'Strong']]
const NO_ANSWER = 'Does not answer'
/**
 * What the screen and its apps are like: `signs` for the corner of every page, only what is worth knowing, and all of it in `rows`.
 * `status` is null while nobody told, then nothing is said about it.
 */
export const conditionOf = (status, battery, now) => {
  const [power, wifi, apps] = [batteryOf(battery), status?.wifi && SIGNALS[status.wifi.bars - 1], status?.apps ?? []]
  const away = apps.filter(({ isAway }) => isAway)
  return {
    signs: [away.length > 0 && ['unplug'], status?.wifi?.bars === 1 && ['wifi-low', 'Weak'], power && (power.isLow || power.isCharging) && [power.sign, power.level]].filter(Boolean),
    wifi: wifi && { sign: wifi[0], name: status.wifi.name ?? 'Wi-Fi', text: wifi[1] },
    power,
    apps: apps.length > 0 && {
      sign: away.length ? 'unplug' : 'plug-zap', name: plural(apps.length, 'app'),
      text: !away.length ? 'Connected' : `${away.length} away`,
    },
    away: away.length === 0 ? null : away.length === 1 ? `${away[0].name} does not answer` : `${away.length} apps do not answer`,
    rows: [
      wifi && [wifi[0], status.wifi.name ?? 'Wi-Fi', wifi[1]],
      status?.since && ['server', 'Aplat', `Connected since ${whenOf(status.since, now)}`],
      power && [power.sign, 'Battery', [power.words, power.level].filter(Boolean).join(', ')],
      ...apps.map(({ name, isAway, awaySince }) => (isAway ? ['unplug', name, whenOf(awaySince, now) ? `${NO_ANSWER} since ${whenOf(awaySince, now)}` : NO_ANSWER] : ['plug-zap', name, 'Connected'])),
    ].filter(Boolean),
  }
}
/** Why something did not work, for someone who just touched it. `thing` is its name on the page. */
export const reasonOf = (message, thing, status) => {
  const app = status?.apps.find(({ things }) => things.includes(thing))
  if (app?.isAway || /is away|no answer/i.test(message)) return `No answer from ${app?.name ?? 'the app'}`
  if (/switched off/i.test(message)) return 'Changes are switched off in Aplat'
  return `${app?.name ?? 'The app'} refused it`
}

/** What was asked and is not there yet, shown as if it is. A wish is a level for a light, or whether an item is done under "list item". */
export const withWishes = (things, wishes) => Object.fromEntries(Object.entries(things).map(([name, thing]) => {
  if (thing.kind === 'light' && wishes[name]) return [name, { ...thing, level: wishes[name].value, isOn: wishes[name].value > 0 }]
  if (thing.kind === 'scene' && wishes[name]) return [name, { ...thing, startedAt: wishes[name].value }]
  if (thing.kind === 'list') return [name, { ...thing, items: thing.items.map((item) => ({ ...item, done: wishes[`${name} ${item.id}`]?.value ?? item.done })) }]
  return [name, thing]
}))

/** "Kitchen counter" is "Counter" in the kitchen. A source without a name for it gives ours back. */
const labelOf = (name, { label }) => {
  const [room, ...what] = name.split('.')
  if (!label || label === name) return capital(what.join(' ') || room)
  const words = label.split(/\s+/)
  const own = words.slice(words[0].toLowerCase() !== room ? 0 : words[1]?.toLowerCase() === 'room' ? 2 : 1)
  return capital(own.join(' ') || label)
}

const degrees = (value) => `${value.toFixed(1)}°`
const readings = {
  cover: ({ state, position }) => ['blinds', state === 'open' && position > 0 && position < 100 ? `${position}% open` : capital(state ?? '')],
  climate: ({ state, target, current }) => ['heater', [state === 'off' ? 'Off' : target !== null && degrees(target), current !== null && !(state !== 'off' && current === target) && `now ${degrees(current)}`].filter(Boolean).join(', ')],
  media: ({ state, title }) => ['music', !ON_SCREEN.includes(state) ? 'Off' : title ? `${title}${state === 'paused' ? ', paused' : ''}` : capital(state)],
}

const lightOf = ([name, thing]) => (
  { name, room: name.split('.')[0], label: labelOf(name, thing), level: thing.level >= FULL ? 100 : thing.level, isDimmable: thing.isDimmable !== false, floor: thing.floor ?? null, members: thing.members ?? null, others: thing.others ?? 0, isThere: thing.isThere, canChange: canNow(thing, 'dim'), oldSince: thing.oldSince })
/** `lamps` are all single lamps of a room, `rows` what to show of them, and `group` has all of them in one. */
const roomOf = (groups, lightNamed) => ([id, named]) => {
  const lamps = groups.lamps.map(lightNamed).filter(({ room }) => room === id)
  const group = groups.wholeRoom(id)
  const rows = (group ? groups.inGroup(group) : groups.inRoom(id)).map(lightNamed)
  const devices = named.filter(([, { kind }]) => kind !== 'light').map(([name, thing]) => {
    const [sign, text] = readings[thing.kind](thing)
    return { sign, label: labelOf(name, thing), text: thing.isThere ? text : 'Away', oldSince: thing.oldSince }
  })
  const heat = named.map(([, thing]) => thing).find(({ kind, isThere }) => kind === 'climate' && isThere)
  const warmth = heat?.current ?? heat?.target ?? null
  const on = lamps.filter((light) => light.isThere && light.level > 0).length
  return {
    id, name: capital(id), lamps, rows, group, devices, oldSince: oldest(...named.map(([, thing]) => thing.oldSince)),
    status: [lamps.length > 0 && (on ? `${plural(on, 'lamp')} on` : 'Lights off'), warmth !== null && `${warmth}°`].filter(Boolean).join(', '),
  }
}
/** The room is the first part of the name, so every name of a dashboard works. TVs have their own place. */
const roomsOf = (things) => {
  const named = Object.entries(things).filter(([name, { kind }]) => name.includes('.') && !name.endsWith('.tv') && ['light', ...Object.keys(readings)].includes(kind))
  const lights = named.filter(([, { kind }]) => kind === 'light').map(lightOf)
  const byName = new Map(lights.map((light) => [light.name, light]))
  /** Without a group that does not work now, its lamps are shown themselves. */
  const groups = arrange(lights.filter(({ members, isThere, canChange }) => !members?.length || (isThere && canChange)))
  const lightNamed = (name) => (!groups.isGroup(name) ? byName.get(name) : { ...byName.get(name), isGroup: true, count: groups.lampsIn(name).length + groups.othersIn(name), others: groups.othersIn(name) })
  const all = Object.entries(Object.groupBy(named, ([name]) => name.split('.')[0])).map(roomOf(groups, lightNamed)).filter(({ lamps, rows, devices }) => lamps.length + rows.length + devices.length)
  return { rooms: all, lightNamed, groups }
}

/** Late, going to bed takes the place of cooking. */
const isBedtime = (now) => now.getHours() >= 21 || now.getHours() < 5
/** A scene of the home with the name of a mood goes before our own levels. */
const sceneOf = (things, name) => {
  const key = `mood.${name.toLowerCase()}`
  return things[key]?.kind === 'scene' && canNow(things[key], 'start') ? { key, startedAt: things[key].startedAt } : null
}
/** The lamps on the lowest floor that is not under the ground. All of them in a home that says nothing about floors. */
const groundOf = (lamps) => {
  const floors = lamps.flatMap(({ floor }) => floor ?? [])
  const ground = Math.min(...floors.flatMap(({ level }) => (level >= 0 && level !== null ? level : [])))
  return floors.length ? lamps.filter(({ floor }) => floor?.level === ground) : lamps
}
/** Only moods that light at least one lamp, and "Off". */
const moodsOf = (things, all, ground, now) => {
  const known = Object.entries(MOODS).filter(([name]) => name !== (isBedtime(now) ? 'Cooking' : 'Bed')).map(([name, { icon, levels }]) => (
    { name, icon, scene: sceneOf(things, name), levels: Object.fromEntries((name === 'Bed' ? all : ground).filter((lamp) => lamp.name in levels).map(({ name: lamp, isDimmable }) => [lamp, levels[lamp] && !isDimmable ? 100 : levels[lamp]])) }))
  const off = { name: 'Off', icon: 'power', scene: null, levels: Object.fromEntries(ground.map(({ name }) => [name, 0])) }
  return ground.length ? [...known.filter(({ scene, levels }) => scene || Object.values(levels).some((level) => level > 0)), off] : []
}
const hasLevels = (lamps) => ({ levels }) => lamps.every(({ name, level }) => !(name in levels) || (levels[name] === 0 ? level === 0 : isClose(level, levels[name])))
/** Only the home knows what is in a scene, so the last one that started counts while a lamp is on, but not for ever. */
const moodNow = (moods, lamps, now) => {
  const levels = moods.find((mood) => !mood.scene && hasLevels(lamps)(mood))
  const started = moods.filter(({ scene }) => scene?.startedAt && now - new Date(scene.startedAt) < SCENE_STAYS)
  return (levels ?? started.toSorted((a, b) => new Date(b.scene.startedAt) - new Date(a.scene.startedAt))[0])?.name ?? null
}

/** Home Assistant says when the sun comes up and goes down next. When it comes up first, it is dark now. */
const isDark = (things, now) => {
  const [rise, set] = ['sun.rise', 'sun.set'].map((name) => new Date(things[name]?.state ?? NaN))
  return things.weather?.state === 'clear-night' || (rise > now && set > now && rise < set)
}

const isWet = ({ precipitation, condition }) => (precipitation === null ? WET.includes(condition) : precipitation >= DROPS)
const comingHours = ({ hourly }, now) => hourly.map((hour) => ({ ...hour, at: new Date(hour.datetime) })).filter(({ at }) => at.getTime() + HOUR > now).slice(0, 12)
const outlookOf = (weather, now) => {
  const hours = comingHours(weather, now)
  const isWetNow = hours.length > 0 && isWet(hours[0])
  const change = hours.find((hour) => isWet(hour) !== isWetNow)
  if (isWetNow && change) return `Dry again at ${clockOf(change.at)}`
  return change ? `${SNOW.includes(change.condition) ? 'Snow' : 'Rain'} from ${clockOf(change.at)}` : SKIES[weather.state]?.[1] ?? ''
}
const signOf = (condition, dark = false) => (dark && condition === 'partlycloudy' ? 'cloud-moon' : SKIES[condition]?.[0] ?? null)
const outsideOf = ({ weather }, now, dark) => (!weather || (weather.temperature === null && weather.state === null) ? null : {
  sign: signOf(weather.state, dark), degrees: weather.temperature === null ? null : Math.round(weather.temperature),
  outlook: outlookOf(weather, now), isWet: WET.includes(weather.state), isSunny: weather.state === 'sunny', oldSince: weather.oldSince,
})
const rainOf = ({ weather }, now) => {
  const hours = weather ? comingHours(weather, now).filter(({ precipitation }) => precipitation !== null) : []
  if (!hours.length) return null
  const most = hours.reduce((a, b) => (b.precipitation > a.precipitation ? b : a))
  return {
    hours: hours.map(({ at, precipitation }) => ({ hour: at.getHours(), amount: precipitation })), oldSince: weather.oldSince,
    text: most.precipitation >= DROPS ? `Most around ${clockOf(most.at)}` : `Dry until ${clockOf(new Date(hours.at(-1).at.getTime() + HOUR))}`,
  }
}

/** A date without a time is midnight here, not in Greenwich. */
const momentOf = (text) => new Date(text.length === 10 ? `${text}T00:00` : text)
const eventsOf = (calendars) => {
  const all = calendars.flatMap(({ events }) => events)
  const once = all.filter(({ title, start }, i) => all.findIndex((other) => other.title === title && other.start === start) === i)
  return once.map(({ title, start, end }) => ({ title, isWhole: start.length === 10, start: momentOf(start), end: momentOf(end || start) })).toSorted((a, b) => a.start - b.start)
}
const eventsOn = (events, day) => events.filter(({ start, end }) => start < midnight(day, 1) && (start >= day || end > day))
const daysOf = (things, events, now) => [0, 1, 2, 3].map((later) => {
  const day = midnight(now, later)
  const forecast = things.weather?.daily.find(({ datetime }) => dayOf(new Date(datetime)) === dayOf(day))
  return {
    name: later ? weekday(day) : 'Today',
    sky: forecast ? { sign: signOf(forecast.condition), high: forecast.temperature, low: forecast.templow } : null,
    events: eventsOn(events, day).filter(({ start, end }) => end > now || start > now).map(({ title, start, isWhole }) => [isWhole || start < day ? 'All day' : clockOf(start), title]),
  }
})

const dinnerOn = (meals, day) => {
  const planned = meals.filter((meal) => meal.day === dayOf(day))
  return planned.find(({ moment }) => moment === 'dinner') ?? planned.findLast(({ moment }) => moment === null) ?? null
}
const mealsOf = (thing, now) => (!thing ? null : {
  oldSince: thing.oldSince, tonight: dinnerOn(thing.meals, now),
  week: [1, 2, 3, 4, 5, 6].map((later) => midnight(now, later)).flatMap((day) => {
    const dinner = dinnerOn(thing.meals, day)
    return dinner ? [[weekday(day, 'short'), dinner.title]] : []
  }).slice(0, 4),
})
const groceriesOf = (thing) => (!thing ? null : { items: thing.items, left: thing.items.filter(({ done }) => !done).length, canChange: canNow(thing, 'tick'), oldSince: thing.oldSince })

const tvsOf = (things) => Object.entries(things).filter(([name, { kind }]) => kind === 'media' && name.endsWith('.tv')).map(([name, { label, state, title, isThere, oldSince }]) => ({
  name, label: (label && label !== name ? label.replace(/\s*tv$/i, '') : '') || capital(name.split('.')[0]),
  isOn: isThere && ON_SCREEN.includes(state), isPaused: state === 'paused', title, oldSince,
}))

const energyOf = (things, now) => {
  const read = (name, unit) => {
    const { state, unit: theirs, oldSince } = things[name] ?? {}
    const times = UNITS[unit][theirs]
    return typeof state === 'number' && times ? { value: state * times, oldSince } : null
  }
  const [sun, use] = ['energy.sun.now', 'energy.use.now'].map((name) => read(name, 'W'))
  const periods = [['today', 'Today'], ['week', 'This week'], ['month', now.toLocaleDateString('en-GB', { month: 'long' })]].map(([period, name]) => {
    const lines = [['sun', 'made'], ['use', 'used']].map(([from, word]) => [read(`energy.${from}.${period}`, 'kWh'), word]).filter(([total]) => total)
    return { name, lines: lines.map(([{ value }, word]) => `${value < 10 ? value.toFixed(1) : Math.round(value)} kWh ${word}`), oldSince: oldest(...lines.map(([total]) => total.oldSince)) }
  }).filter(({ lines }) => lines.length)
  if (!sun && !use && !periods.length) return null
  return { sun: sun && Math.round(sun.value / 10) * 10, use: use && Math.round(use.value / 10) * 10, periods, oldSince: oldest(sun?.oldSince, use?.oldSince) }
}

const partOf = (now) => {
  const hour = now.getHours()
  return hour < 5 ? 'Night' : hour < 11 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 19 ? 'Cooking' : hour < 23 ? 'Evening' : 'Night'
}
/** What still starts today, or did just now. */
const comingOf = (events, now) => eventsOn(events, midnight(now)).filter(({ isWhole, start }) => !isWhole && start.getTime() + 10 * MINUTE > now)
/** The one thing that gets the large place. */
const focusOf = ({ part, coming: [next, after], events, calendar, meals }, now) => {
  const isAfterMidnight = now.getHours() < 5
  const nextDay = midnight(now, isAfterMidnight ? 0 : 1)
  const [first] = eventsOn(events, nextDay).filter(({ isWhole, start }) => !isWhole && start >= nextDay)
  const tomorrow = !first ? '' : isAfterMidnight ? `${first.title} at ${clockOf(first.start)}` : `Tomorrow at ${clockOf(first.start)}, ${first.title}`
  const say = (when, what, then, more) => ({ when, what, then, oldSince: oldest(calendar?.oldSince, more) })
  const dinner = now.getHours() < 20 && meals?.tonight

  if (part === 'Night' && !(next && next.start - now < 2 * HOUR)) return say('', 'Good night', !calendar ? '' : first && first.start.getHours() < 12 ? tomorrow : `Nothing ${first ? 'before noon' : 'planned'}${isAfterMidnight ? '' : ' tomorrow'}`)
  if (dinner && (part === 'Cooking' || !next)) return { ...say('Tonight', dinner.title, next ? `${next.title} at ${clockOf(next.start)}` : tomorrow, meals.oldSince), isDinner: true }
  if (next) return say(next.start <= now ? 'Now' : clockOf(next.start), next.title, after ? `${after.title} at ${clockOf(after.start)}` : tomorrow)
  if (calendar) return say('', 'Nothing more today', tomorrow)
  return say('', `Good ${part === 'Cooking' ? 'afternoon' : part.toLowerCase()}`, '')
}

/** These have one place on the page, so something else under their name is left out. */
const FIXED = { weather: 'weather', meals: 'meals', groceries: 'list' }
/** Everything that the page draws of the home, at this moment. */
export const homeOf = (given, now) => {
  const things = Object.fromEntries(Object.entries(given).filter(([name, { kind }]) => (FIXED[name] ?? kind) === kind))
  const all = Object.values(things)
  const { rooms, lightNamed, groups } = roomsOf(things)
  const lamps = groups.lamps.map(lightNamed).filter(({ canChange }) => canChange)
  const ground = groundOf(lamps)
  const moods = moodsOf(things, lamps, ground, now)
  const calendars = all.filter(({ kind }) => kind === 'calendar')
  const calendar = calendars.length ? { oldSince: oldest(...calendars.map(({ oldSince }) => oldSince)) } : null
  const events = eventsOf(calendars)
  const coming = comingOf(events, now)
  const meals = mealsOf(things.meals, now)
  const dark = isDark(things, now)
  const part = partOf(now)
  return {
    part, isDark: dark, rooms, lamps, ground, groups, lightNamed, moods, mood: moodNow(moods, lamps, now),
    outside: outsideOf(things, now, dark), rain: rainOf(things, now),
    calendar, days: calendar || things.weather?.daily.length ? daysOf(things, events, now) : null,
    /** What is today, the whole day. */
    today: eventsOn(events, midnight(now)).filter(({ isWhole }) => isWhole).map(({ title }) => title),
    meals, groceries: groceriesOf(things.groceries),
    tvs: tvsOf(things), energy: energyOf(things, now), focus: focusOf({ part, coming, events, calendar, meals }, now),
    next: coming.length ? `${clockOf(coming[0].start)} ${coming[0].title}` : null,
  }
}

/** In pixels, about 5 mm. The middle of a finger does not come easily to the very end of a line, and moves back a little when it lifts. */
const END = 44
/** The level under a finger on a slider, in steps of 5. */
export const levelAt = (x, { left, width }) => Math.round(Math.min(1, Math.max(0, (x - left - END) / (width - 2 * END))) * 20) * 5

/** What a room or another set of lamps shines with, from those that can be dimmed. The others are always at 100 and would hide the rest. */
export const levelOfAll = (lamps) => {
  const on = lamps.filter(({ level }) => level > 0)
  const dimmed = on.filter(({ isDimmable }) => isDimmable)
  return !on.length ? 0 : !dimmed.length ? 100 : Math.round(dimmed.reduce((sum, { level }) => sum + level, 0) / dimmed.length)
}
/** One level for a set of lamps. At 0 all go off and at 100 all go on. In between, one that cannot be dimmed stays as it is, else it would light the room. */
export const levelsFor = (lamps, level) => Object.fromEntries(lamps
  .filter(({ isDimmable }) => isDimmable || level === 0 || level === 100).map(({ name }) => [name, level]))

/** Puts as many parts together as fit. */
const fill = (parts, most) => parts.reduce((lines, part) => {
  const longer = `${lines.at(-1)} ${part}`
  return lines.length && longer.length <= most ? [...lines.slice(0, -1), longer] : [...lines, part]
}, [])
const sentencesOf = (text) => text.trim().split(/(?<=[.!?])\s+/)
/** Steps that each fit on the screen: a long one becomes several, a short first sentence becomes the title. */
export const stepsOf = (texts) => texts.flatMap((text) => fill(sentencesOf(text).flatMap((one) => (one.length > 200 ? fill(one.split(/\s+/), 200) : [one])), 200)).map((text) => {
  const [first, ...rest] = sentencesOf(text)
  const isTitle = first.length <= 36 && rest.join(' ').length <= 110
  const minutes = Number(/(\d+)(?:\s*[-–]\s*\d+)?\s*min/i.exec(text)?.[1] ?? 0)
  return { title: isTitle ? first.replace(/\.$/, '') : '', text: isTitle ? rest.join(' ') : text, minutes: minutes <= 180 ? minutes : 0 }
})
