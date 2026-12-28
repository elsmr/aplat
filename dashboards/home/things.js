/**
 * Turns the things of a home into what the page draws. Pure: the same things at the same moment always give the same.
 * What is not connected is null or missing here, and then the page does not show it.
 */
import { arrange } from './groups.js'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** With their icons. What a mood does is in the scene of the home that is connected as `mood.<name>`, and without one it is not shown. */
export const MOODS = { Morning: 'sun', Cooking: 'cooking-pot', Dining: 'utensils', TV: 'tv', Bed: 'bed' }
/** A lamp rounds its brightness, so it is seldom exactly what was asked. */
const CLOSE = 3
const FULL = 98
export const isClose = (a, b) => Math.abs(a - b) <= CLOSE
const SCENE_STAYS = 6 * HOUR

export const SKIES = {
  sunny: ['sun', 'Sunny'], 'clear-night': ['moon-star', 'Clear'], partlycloudy: ['cloud-sun', 'Partly cloudy'], cloudy: ['cloud', 'Cloudy'], fog: ['cloud-fog', 'Fog'],
  windy: ['wind', 'Windy'], 'windy-variant': ['wind', 'Windy'], rainy: ['cloud-rain', 'Rain'], pouring: ['cloud-rain', 'Heavy rain'], snowy: ['cloud-snow', 'Snow'],
  'snowy-rainy': ['cloud-snow', 'Wet snow'], hail: ['cloud-snow', 'Hail'], lightning: ['cloud-lightning', 'Thunder'], 'lightning-rainy': ['cloud-lightning', 'Thunder'], exceptional: ['circle-alert', 'Extreme weather'],
}
export const SNOW = ['snowy', 'snowy-rainy', 'hail']
const WET = [...SNOW, 'rainy', 'pouring', 'lightning-rainy']
/** In mm in an hour. Less is not worth an umbrella. */
const DROPS = 0.2

const ON_SCREEN = ['playing', 'paused', 'buffering', 'on']
const UNITS = { W: { W: 1, kW: 1000, MW: 1_000_000 } }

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
  const level = percent === null ? '' : `${percent}\u00a0%`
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
    awayName: away.length === 0 ? null : away.length === 1 ? away[0].name : `${away.length} apps`,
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
  if (app?.isAway || /is away|no answer|not answer|no connection/i.test(message)) return `No answer from ${app?.name ?? 'the app'}`
  if (/switched off/i.test(message)) return 'Changes are switched off in Aplat'
  return `${app?.name ?? 'The app'} refused it`
}

/** Which field of a thing shows what `act` did, and with what, or null when nothing does. */
export const changeOf = (what, value) => ({ set: ['target', value], mode: ['mode', value], volume: ['volume', value], play: ['state', 'playing'], pause: ['state', 'paused'] }[what] ?? null)
const FIELDS = ['target', 'mode', 'volume', 'state']
/** Levels by the name of the lamp. A wish for a group is one for each of its lamps too, and the newest wins. */
const lampWishes = (things, wishes) => {
  const under = (name, above = []) => [name, ...(things[name]?.members ?? []).filter((one) => things[one] && ![name, ...above].includes(one)).flatMap((one) => under(one, [...above, name]))]
  return Object.fromEntries(Object.entries(wishes).filter(([name]) => things[name]?.kind === 'light').flatMap(([name, { value }]) => under(name).map((one) => [one, value])))
}
/** What was asked and is not there yet, shown as if it is. A wish is a level for a light, whether an item is done under "list item", or a field under "thing field". */
export const withWishes = (things, wishes) => { const wished = lampWishes(things, wishes); return Object.fromEntries(Object.entries(things).map(([name, thing]) => {
  if (thing.kind === 'light' && name in wished) return [name, { ...thing, level: wished[name] && thing.isDimmable === false ? 100 : wished[name], isOn: wished[name] > 0 }]
  if (thing.kind === 'scene' && wishes[name]) return [name, { ...thing, startedAt: wishes[name].value }]
  if (thing.kind === 'list') return [name, { ...thing, items: thing.items.map((item) => ({ ...item, done: wishes[`${name} ${item.id}`]?.value ?? item.done })) }]
  if (['climate', 'fan', 'media'].includes(thing.kind)) return [name, { ...thing, ...Object.fromEntries(FIELDS.flatMap((field) => (wishes[`${name} ${field}`] ? [[field, wishes[`${name} ${field}`].value]] : []))) }]
  return [name, thing]
})) }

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
  cover: ({ state, position }) => ['blinds', state === 'open' && position > 0 && position < 100 ? `${position}\u00a0% open` : capital(state ?? '')],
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
    return { name, kind: thing.kind, sign, label: labelOf(name, thing), text: thing.isThere ? text : 'Away', oldSince: thing.oldSince }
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
  /** Its lamps say how light a group is. Only when some are not on this page, the group itself does. */
  const levelIn = (name) => (groups.othersIn(name) ? byName.get(name).level : levelOfAll(groups.lampsIn(name).map((one) => byName.get(one))))
  const lightNamed = (name) => (!groups.isGroup(name) ? byName.get(name) : { ...byName.get(name), level: levelIn(name), isGroup: true, count: groups.lampsIn(name).length + groups.othersIn(name), others: groups.othersIn(name) })
  const all = Object.entries(Object.groupBy(named, ([name]) => name.split('.')[0])).map(roomOf(groups, lightNamed)).filter(({ lamps, rows, devices }) => lamps.length + rows.length + devices.length)
  return { rooms: all, lightNamed, groups }
}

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
/** The scenes that are there, and "Off" for the lamps on the ground floor. */
const moodsOf = (things, ground) => {
  const known = Object.entries(MOODS).map(([name, icon]) => ({ name, icon, scene: sceneOf(things, name) }))
  const off = { name: 'Off', icon: 'power', scene: null, levels: Object.fromEntries(ground.map(({ name }) => [name, 0])) }
  return ground.length ? [...known.filter(({ scene }) => scene), off] : []
}
/** Only the home knows what is in a scene, so the last one that started counts while a lamp is on, but not for ever. Bed leaves only lamps upstairs on. */
const moodNow = (moods, lamps, ground, now) => {
  const isOn = ({ level }) => level > 0
  const started = moods.filter(({ scene }) => scene?.startedAt && now - new Date(scene.startedAt) < SCENE_STAYS)
  const last = started.toSorted((a, b) => new Date(b.scene.startedAt) - new Date(a.scene.startedAt))[0]?.name ?? null
  if (!ground.length || ground.some(isOn)) return last
  return last === 'Bed' && lamps.some(isOn) ? last : 'Off'
}

/** Home Assistant says when the sun comes up and goes down next. When it comes up first, it is dark now. */
const isDark = (things, now) => {
  const [rise, set] = ['sun.rise', 'sun.set'].map((name) => new Date(things[name]?.state ?? NaN))
  return things.weather?.state === 'clear-night' || (rise > now && set > now && rise < set)
}

export const isWet = ({ precipitation, condition }) => (precipitation === null ? WET.includes(condition) : precipitation >= DROPS)
const comingHours = ({ hourly }, now) => hourly.map((hour) => ({ ...hour, at: new Date(hour.datetime) })).filter(({ at }) => at.getTime() + HOUR > now).slice(0, 12)
const outlookOf = (weather, now) => {
  const hours = comingHours(weather, now)
  const isWetNow = hours.length > 0 && isWet(hours[0])
  const change = hours.find((hour) => isWet(hour) !== isWetNow)
  if (isWetNow && change) return `Dry again at ${clockOf(change.at)}`
  return change ? `${SNOW.includes(change.condition) ? 'Snow' : 'Rain'} from ${clockOf(change.at)}` : SKIES[weather.state]?.[1] ?? ''
}
export const signOf = (condition, dark = false) => (dark && condition === 'partlycloudy' ? 'cloud-moon' : SKIES[condition]?.[0] ?? null)
const outsideOf = ({ weather }, now, dark) => (!weather || (weather.temperature === null && weather.state === null) ? null : {
  sign: signOf(weather.state, dark), degrees: weather.temperature === null ? null : Math.round(weather.temperature),
  outlook: outlookOf(weather, now), isWet: WET.includes(weather.state), isSunny: weather.state === 'sunny', oldSince: weather.oldSince,
})

/** A date without a time is midnight here, not in Greenwich. */
const momentOf = (text) => new Date(text.length === 10 ? `${text}T00:00` : text)
const eventsOf = (calendars) => {
  const all = calendars.flatMap(({ events }) => events)
  const once = all.filter(({ title, start }, i) => all.findIndex((other) => other.title === title && other.start === start) === i)
  return once.map(({ title, start, end }) => ({ title, isWhole: start.length === 10, start: momentOf(start), end: momentOf(end || start) })).toSorted((a, b) => a.start - b.start)
}
const eventsOn = (events, day) => events.filter(({ start, end }) => start < midnight(day, 1) && (start >= day || end > day))
const daysOf = (events, now) => [0, 1, 2, 3].map((later) => {
  const day = midnight(now, later)
  return {
    name: later ? weekday(day) : 'Today',
    events: eventsOn(events, day).filter(({ start, end }) => end > now || start > now).map(({ title, start, isWhole }) => [isWhole || start < day ? 'All day' : clockOf(start), title]),
  }
})

const dinnerOn = (meals, day) => {
  const planned = meals.filter((meal) => meal.day === dayOf(day))
  return planned.find(({ moment }) => moment === 'dinner') ?? planned.findLast(({ moment }) => moment === null) ?? null
}
const mealsOf = (thing, now) => (!thing ? null : {
  oldSince: thing.oldSince, tonight: dinnerOn(thing.meals, now),
})
const groceriesOf = (thing) => (!thing ? null : { items: thing.items, left: thing.items.filter(({ done }) => !done).length, canChange: canNow(thing, 'tick'), oldSince: thing.oldSince })

const roomOfThing = (name) => capital(name.split('.')[0])
const zonesOf = (things) => Object.entries(things).filter(([, { kind }]) => kind === 'climate').map(([name, thing]) => ({
  name, label: roomOfThing(name), current: thing.current, target: thing.state === 'off' ? null : thing.target, mode: thing.mode ?? null, modes: canNow(thing, 'mode') ? thing.modes ?? [] : [],
  canSet: canNow(thing, 'set'), isThere: thing.isThere, oldSince: thing.oldSince,
}))
const airOf = (things) => {
  const [found] = Object.entries(things).filter(([, { kind }]) => kind === 'fan')
  if (!found) return null
  const [name, thing] = found
  return { name, isOn: thing.isOn, mode: thing.mode ?? null, modes: canNow(thing, 'mode') ? thing.modes ?? [] : [], isThere: thing.isThere, oldSince: thing.oldSince }
}
/** "Living room TV" of a source, or else the room. */
const speakerName = (name, label) => (!name.endsWith('.tv') ? roomOfThing(name) : `${(label && label !== name && label.replace(/\s*tv$/i, '')) || roomOfThing(name)} TV`)
/** Everything that plays, the televisions last. */
const speakersOf = (things) => Object.entries(things).filter(([, { kind }]) => kind === 'media').map(([name, thing]) => {
  const isOn = thing.isThere && ON_SCREEN.includes(thing.state)
  return {
    name, label: speakerName(name, thing.label), isTv: name.endsWith('.tv'), isOn, isPlaying: isOn && thing.state !== 'paused', title: thing.title, volume: thing.volume ?? null, isThere: thing.isThere, oldSince: thing.oldSince,
    can: Object.fromEntries(['play', 'pause', 'next', 'volume'].map((what) => [what, canNow(thing, what)])),
  }
}).toSorted((a, b) => a.isTv - b.isTv)

const energyOf = (things) => {
  const read = (name, unit) => {
    const { state, unit: theirs, oldSince } = things[name] ?? {}
    const times = UNITS[unit][theirs]
    return typeof state === 'number' && times ? { value: state * times, oldSince } : null
  }
  const sun = read('energy.sun.now', 'W')
  /** With a meter for what comes in and goes out, what is in use follows from those and the sun. One that says nothing now would make it wrong. */
  const fromGrid = () => {
    const [bought, sold, made] = ['energy.grid.in', 'energy.grid.out', 'energy.sun.now'].map((name) => (things[name] ? read(name, 'W') : { value: 0, oldSince: null }))
    return bought && sold && made && { value: Math.max(0, bought.value + made.value - sold.value), oldSince: oldest(bought.oldSince, sold.oldSince, made.oldSince) }
  }
  const use = things['energy.grid.in'] ? fromGrid() : read('energy.use.now', 'W')
  /** In is more than 0, out is less. Without a meter it is what the sun does not give. */
  const overGrid = () => {
    if (!things['energy.grid.in'] && !things['energy.grid.out']) return use && (sun || !things['energy.sun.now']) ? use.value - (sun?.value ?? 0) : null
    const [bought, sold] = ['energy.grid.in', 'energy.grid.out'].map((name) => (things[name] ? read(name, 'W') : { value: 0 }))
    return bought && sold ? bought.value - sold.value : null
  }
  const grid = overGrid()
  if (!sun && !use) return null
  const round = (value) => Math.round(value / 10) * 10 || 0
  return { sun: sun && round(sun.value), use: use && round(use.value), grid: grid === null ? null : round(grid), hasSun: 'energy.sun.now' in things, oldSince: oldest(sun?.oldSince, use?.oldSince) }
}

/** What a page shows of the energy: a meter says something else every second, and ink that changes more than once a minute is never at rest. `before` is what this gave last. */
export const calmEnergy = (before, energy, now) => {
  const minute = Math.floor(now / MINUTE)
  const isSame = before?.minute === minute && energy && before.energy && ['oldSince', 'hasSun'].every((key) => energy[key] === before.energy[key]) && ['sun', 'use', 'grid'].every((key) => (energy[key] === null) === (before.energy[key] === null))
  return isSame ? before : { minute, energy }
}

/** When people here eat, when nobody chose. */
export const DINNER = '19:00'
export const dinnerAt = (now, eatAt) => new Date(new Date(now).setHours(...(/^\d\d:\d\d$/.test(eatAt) ? eatAt : DINNER).split(':').map(Number), 0, 0))
/** Around dinner it is about cooking, and until the night while someone still is. */
const COOKING = { before: 2 * HOUR, after: 1.5 * HOUR }
const partOf = (now, eatAt, isCooking) => {
  const hour = now.getHours()
  if (hour < 5 || hour >= 23) return 'Night'
  if (hour < 11) return 'Morning'
  const since = now - dinnerAt(now, eatAt)
  if (since < -COOKING.before) return 'Afternoon'
  return isCooking || since < COOKING.after ? 'Cooking' : 'Evening'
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
  const dinner = part !== 'Evening' && meals?.tonight

  if (part === 'Night' && !(next && next.start - now < 2 * HOUR)) return say('', 'Good night', !calendar ? '' : first && first.start.getHours() < 12 ? tomorrow : `Nothing ${first ? 'before noon' : 'planned'}${isAfterMidnight ? '' : ' tomorrow'}`)
  if (dinner && (part === 'Cooking' || !next)) return { ...say('Tonight', dinner.title, next ? `${next.title} at ${clockOf(next.start)}` : tomorrow, meals.oldSince), isDinner: true }
  if (next) return say(next.start <= now ? 'Now' : clockOf(next.start), next.title, after ? `${after.title} at ${clockOf(after.start)}` : tomorrow)
  if (calendar) return say('', 'Nothing more today', tomorrow)
  return say('', `Good ${part === 'Cooking' ? (now.getHours() < 18 ? 'afternoon' : 'evening') : part.toLowerCase()}`, '')
}

/** These have one place on the page, so something else under their name is left out. */
const FIXED = { weather: 'weather', meals: 'meals', groceries: 'list' }
/** Everything that the page draws of the home, at this moment. */
export const homeOf = (given, now, { eatAt = DINNER, isCooking = false } = {}) => {
  const things = Object.fromEntries(Object.entries(given).filter(([name, { kind }]) => (FIXED[name] ?? kind) === kind))
  const all = Object.values(things)
  const { rooms, lightNamed, groups } = roomsOf(things)
  const lamps = groups.lamps.map(lightNamed).filter(({ canChange }) => canChange)
  const ground = groundOf(lamps)
  const moods = moodsOf(things, ground)
  const calendars = all.filter(({ kind }) => kind === 'calendar')
  const calendar = calendars.length ? { oldSince: oldest(...calendars.map(({ oldSince }) => oldSince)) } : null
  const events = eventsOf(calendars)
  const coming = comingOf(events, now)
  const meals = mealsOf(things.meals, now)
  const dark = isDark(things, now)
  const part = partOf(now, eatAt, isCooking)
  const [rise, set] = ['sun.rise', 'sun.set'].map((name) => things[name]?.state && new Date(things[name].state)).map((at) => (at && !Number.isNaN(at.getTime()) ? at : null))
  return {
    part, isDark: dark, rooms, lamps, ground, groups, lightNamed, moods, mood: moodNow(moods, lamps, ground, now),
    outside: outsideOf(things, now, dark),
    calendar, days: calendar ? daysOf(events, now) : null,
    meals, groceries: groceriesOf(things.groceries),
    zones: zonesOf(things), air: airOf(things), speakers: speakersOf(things), events, sunTimes: { rise, set }, weather: things.weather ?? null,
    energy: energyOf(things), focus: focusOf({ part, coming, events, calendar, meals }, now),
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
