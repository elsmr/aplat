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

/** Something that is one of many has its need and its connection in front, see `nameOfMany` in `server/src/things/kinds.ts`. Any other name is of the page itself. */
const isFound = (name) => name.includes('/')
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
const RUNS_ON = { battery: 'On battery', usb: 'Not charging', charging: 'Charging', full: 'Full' }
/** What this screen runs on, null while nobody knows and for one without a battery. */
export const batteryOf = (battery) => {
  const words = RUNS_ON[battery?.power]
  if (!words || battery.percent === null) return null
  const { power, percent } = battery
  return { percent, words, isLow: power === 'battery' && percent < LOW, isCharging: power === 'charging', isPlugged: power !== 'battery' }
}

const WORDS = { good: 'Good', weak: 'Weak', off: 'No answer' }
/**
 * What the screen is like: its battery, and its connection, which is `off` when an app does not answer. `isWorth` is what every page says of it.
 * Null while nobody told, then nothing is said about it.
 */
export const conditionOf = (status, battery, now) => {
  const [power, apps] = [batteryOf(battery), status?.apps ?? []]
  const away = apps.filter(({ isAway }) => isAway)
  const state = away.length ? 'off' : status?.wifi?.bars === 1 ? 'weak' : 'good'
  return {
    battery: power && { ...power, isWorth: power.isLow },
    connection: (status?.since || status?.wifi || apps.length > 0) ? {
      state, words: WORDS[state], since: status.since, isWorth: state !== 'good',
      apps: apps.map(({ name, isAway, awaySince }) => ({ name, isAway, since: isAway ? whenOf(awaySince, now) : null })),
    } : null,
    awayName: away.length === 0 ? null : away.length === 1 ? away[0].name : `${away.length} apps`,
  }
}
/** In place of an error, for what was asked without one and did not happen. */
export const SAID_YES = 'said yes'
/** Why something did not work, for someone who just touched it. `thing` is its name on the page. */
export const reasonOf = (message, thing, status) => {
  const app = status?.apps.find(({ things }) => things.includes(thing))
  if (app?.isAway || /is offline|no answer|not answer|no connection/i.test(message)) return `No answer from ${app?.name ?? 'the app'}`
  if (/switched off/i.test(message)) return 'Changes are switched off in Aplat'
  if (message === SAID_YES) return `${app?.name ?? 'The app'} said yes, but it is still as before`
  return `${app?.name ?? 'The app'} refused it`
}

/** Which field of a thing shows what `act` did, and with what, or null when nothing does. What only says that it is on never says whether it plays. */
export const changeOf = (what, value, state = null) => (state === 'on' && ['play', 'pause'].includes(what) ? null : { set: ['target', value], mode: ['mode', value], speed: ['speed', value], volume: ['volume', value], play: ['state', 'playing'], pause: ['state', 'paused'], on: ['state', 'on'], off: ['state', 'off'] }[what] ?? null)
const FIELDS = ['target', 'mode', 'speed', 'volume', 'state']
/** What a wish under this key is about, as it is now. Undefined when nobody can tell. */
export const valueOf = (things, key) => {
  const [name, field] = key.split(' ')
  const { kind, isThere, oldSince, level, isDimmable, startedAt, [field]: value } = things[name] ?? {}
  if (!isThere || oldSince) return undefined
  if (kind === 'light') return isDimmable === false && level > 0 ? 100 : level
  if (kind === 'scene') return startedAt ?? undefined
  return ['climate', 'fan', 'media'].includes(kind) ? value : undefined
}
/** Lamps, speakers and fans round what they are asked. */
const isSame = (thing, field, a, b) => a === b || ((thing.kind === 'light' || ['volume', 'speed'].includes(field)) && [a, b].every(Number.isFinite) && isClose(a, b))
/**
 * Whether a thing is as it was `before` and not as was asked. `before` also has what was asked just before this, because of two presses only the first may come through.
 * One that has something else is on its way, or somebody changed it meanwhile.
 */
export const isUnchanged = (things, key, { value, before }) => {
  const [name, field] = key.split(' ')
  const [thing, now] = [things[name], valueOf(things, key)]
  if (now === undefined) return false
  const wanted = thing.kind === 'light' && thing.isDimmable === false && value > 0 ? 100 : value
  return !isSame(thing, field, now, wanted) && before.some((one) => isSame(thing, field, now, one))
}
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

const first = (text) => text.charAt(0).toUpperCase() + text.slice(1)
/** What a source without a name for it gives back is our name, and then its id says most. */
const ownLabel = (name, { label }) => first(label && label !== name ? label : name.split(/[/.]/).at(-1).replaceAll('_', ' '))
/** "Kitchen counter" is "Counter" in the kitchen. A source without a name for it gives ours back. */
const labelOf = (name, thing) => {
  const { label, area } = thing
  if (isFound(name)) {
    const own = ownLabel(name, thing)
    return area && own.toLowerCase().startsWith(`${area.toLowerCase()} `) ? first(own.slice(area.length + 1)) : own
  }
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
  { name, room: thing.room, label: labelOf(name, thing), level: thing.level >= FULL ? 100 : thing.level, isDimmable: thing.isDimmable !== false, floor: thing.floor ?? null, members: thing.members ?? null, others: thing.others ?? 0, isThere: thing.isThere, canChange: canNow(thing, 'dim'), oldSince: thing.oldSince })
/** `lamps` are all single lamps of a room, `rows` what to show of them, and `group` has all of them in one. */
const roomOf = (groups, lightNamed) => ([id, named]) => {
  const lamps = groups.lamps.map(lightNamed).filter(({ room }) => room === id)
  const group = groups.wholeRoom(id)
  const rows = (group ? groups.inGroup(group) : groups.inRoom(id)).map(lightNamed)
  const devices = named.filter(([, { kind }]) => kind !== 'light').map(([name, thing]) => {
    const [sign, text] = readings[thing.kind](thing)
    return { name, kind: thing.kind, sign, label: labelOf(name, thing), text: thing.isThere ? text : 'Offline', oldSince: thing.oldSince }
  })
  const heat = named.map(([, thing]) => thing).find(({ kind, isThere }) => kind === 'climate' && isThere)
  const warmth = heat?.current ?? heat?.target ?? null
  const on = lamps.filter((light) => light.isThere && light.level > 0).length
  return {
    id, name: roomName(id, named), lamps, rows, group, devices, oldSince: oldest(...named.map(([, thing]) => thing.oldSince)),
    status: [lamps.length > 0 && (on ? `${plural(on, 'lamp')} on` : 'Lights off'), warmth !== null && `${warmth}°`].filter(Boolean).join(', '),
  }
}
/** For what has no area: all of a home that has none, or the rest of one that has. */
const [WHOLE, REST] = ['Home', 'Other']
/** What stands in a room even when nobody said in which. All else has a page of its own. */
const FIXTURES = ['light', 'cover']
/**
 * Each thing with its `room`. The room is the first part of the name, so every name of a dashboard works. What is one of many stands in its area.
 */
const placed = (things) => {
  const hasAreas = Object.entries(things).some(([name, { area }]) => isFound(name) && area)
  const roomFor = (name, { kind, area }) => (!isFound(name) ? (name.includes('.') ? name.split('.')[0] : null) : area ?? (!FIXTURES.includes(kind) ? null : hasAreas ? REST : WHOLE))
  return Object.fromEntries(Object.entries(things).map(([name, thing]) => [name, { ...thing, room: roomFor(name, thing) }]))
}
const roomName = (id, named) => (named.some(([name]) => isFound(name)) ? first(id) : capital(id))
const isTv = (name, thing) => (isFound(name) ? thing.isTv === true : name.endsWith('.tv'))
/** TVs have their own place. */
const inRooms = (things) => Object.entries(things).filter(([name, thing]) => thing.room && !isTv(name, thing) && ['light', ...Object.keys(readings)].includes(thing.kind))
/** The ground floor first, then up, then what is below. */
const storeyOf = (named) => { const level = named.map(([, { floor }]) => floor?.level).find((one) => one != null); return level === undefined ? Infinity : level < 0 ? 1000 - level : level }
/** Every room by its id, those that the page names itself first. `order` is what someone chose, and a room that is not in it comes after. */
const roomsIn = (things, order = []) => {
  const all = Object.entries(Object.groupBy(inRooms(things), ([, { room }]) => room)).map(([id, named]) => ({ id, name: roomName(id, named), isOwn: named.some(([name]) => !isFound(name)), storey: storeyOf(named) }))
  const natural = [...all.filter(({ isOwn }) => isOwn), ...all.filter(({ isOwn }) => !isOwn).toSorted((a, b) => (a.id === REST) - (b.id === REST) || (a.storey === b.storey ? 0 : a.storey - b.storey) || a.name.localeCompare(b.name))]
  const placeOf = ({ id }) => { const at = order.indexOf(id); return at < 0 ? order.length : at }
  return natural.toSorted((a, b) => placeOf(a) - placeOf(b)).map(({ id, name }) => ({ id, name }))
}
const roomsOf = (things, order) => {
  const named = inRooms(things)
  const lights = named.filter(([, { kind }]) => kind === 'light').map(lightOf)
  const byName = new Map(lights.map((light) => [light.name, light]))
  /** Without a group that does not work now, its lamps are shown themselves. */
  const groups = arrange(lights.filter(({ members, isThere, canChange }) => !members?.length || (isThere && canChange)))
  /** Its lamps say how light a group is. Only when some are not on this page, the group itself does. */
  const levelIn = (name) => (groups.othersIn(name) ? byName.get(name).level : levelOfAll(groups.lampsIn(name).map((one) => byName.get(one))))
  const lightNamed = (name) => (!groups.isGroup(name) ? byName.get(name) : { ...byName.get(name), level: levelIn(name), isGroup: true, count: groups.lampsIn(name).length + groups.othersIn(name), others: groups.othersIn(name) })
  const byRoom = Object.groupBy(named, ([, { room }]) => room)
  const all = order.map(({ id }) => [id, byRoom[id]]).map(roomOf(groups, lightNamed)).filter(({ lamps, rows, devices }) => lamps.length + rows.length + devices.length)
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
/** By its room, or by its own name when that says more. */
const zoneName = ([name, thing], all) => (!isFound(name) ? roomOfThing(name) : thing.room && all.filter(([, { room }]) => room === thing.room).length === 1 ? first(thing.room) : ownLabel(name, thing))
const inOrder = (rooms, [, a], [, b]) => { const [x, y] = [a, b].map(({ room }) => rooms.findIndex(({ id }) => id === room)); return (x < 0 ? rooms.length : x) - (y < 0 ? rooms.length : y) }
const zonesOf = (things, rooms) => Object.entries(things).filter(([, { kind }]) => kind === 'climate').toSorted((a, b) => (isFound(a[0]) && isFound(b[0]) ? inOrder(rooms, a, b) : 0)).map(([name, thing], _, all) => ({
  name, room: thing.room, label: zoneName([name, thing], all), current: thing.current, target: thing.state === 'off' ? null : thing.target, mode: thing.mode ?? null, modes: canNow(thing, 'mode') ? thing.modes ?? [] : [],
  canSet: canNow(thing, 'set'), isThere: thing.isThere, oldSince: thing.oldSince,
}))
/** Not "ventilator", which is Dutch for a fan. */
const VENTILATION = /ventilati|lüftung|\b(mvhr|hrv|wtw|vmc)\b/i
const airOf = (things) => {
  /** A fan on a ceiling has none of our strengths, and is no ventilation. One with only a speed is one by its name. */
  const [found] = Object.entries(things).filter(([name, { kind, modes, speeds, label }]) => kind === 'fan' && (!isFound(name) || modes?.length > 0 || (speeds?.length > 0 && VENTILATION.test(label ?? ''))))
  if (!found) return null
  const [name, thing] = found
  return { name, isOn: thing.isOn, mode: thing.mode ?? null, modes: canNow(thing, 'mode') ? thing.modes ?? [] : [], speed: thing.speed ?? null, speeds: canNow(thing, 'speed') ? thing.speeds ?? [] : [], isThere: thing.isThere, oldSince: thing.oldSince }
}
const speakerName = (name, { label }) => (isFound(name) ? ownLabel(name, { label }) : label && label !== name ? label : `${roomOfThing(name)}${name.endsWith('.tv') ? ' TV' : ''}`)
/** Of many, only what is there and what it says that it can do. */
const canPlay = (name, thing, what) => canNow(thing, what) && (!isFound(name) || thing.does?.includes(what) !== false)
/** Everything that plays, the televisions last. */
const speakersOf = (things) => Object.entries(things).filter(([name, { kind, isThere }]) => kind === 'media' && (isThere || !isFound(name))).map(([name, thing]) => {
  const isOn = thing.isThere && ON_SCREEN.includes(thing.state)
  const isPlaying = isOn && !['paused', 'on'].includes(thing.state)
  return {
    name, label: speakerName(name, thing), isTv: isTv(name, thing), isOn, isPlaying, text: !isOn ? 'Off' : isPlaying ? 'Playing' : capital(thing.state), title: thing.title, volume: thing.volume ?? null, isThere: thing.isThere, oldSince: thing.oldSince,
    can: Object.fromEntries(['on', 'off', 'play', 'pause', 'next', 'volume', 'volume_up', 'volume_down'].map((what) => [what, canPlay(name, thing, what)])),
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

/** The meters of what flows now. */
const isMeter = (name) => name.startsWith('energy.')
/** What each meter said in the last minute, the oldest first. The last one from before that minute still counts until the next. */
export const readingsOf = (before, things, now) => Object.fromEntries(Object.entries(things).filter(([name]) => isMeter(name)).map(([name, { state }]) => {
  const known = before[name] ?? []
  const all = known.at(-1)?.value === state ? known : [...known, { at: now, value: state }]
  return [name, all.slice(Math.max(0, all.findLastIndex(({ at }) => at <= now - MINUTE)))]
}))
/** Over the last minute, each reading for as long as it lasted. A meter that gives no number now has no average. */
const averageOf = (readings, now) => {
  const last = readings.at(-1).value
  const parts = readings.map(({ at, value }, i) => ({ value, ms: (readings[i + 1]?.at ?? now) - Math.max(at, now - MINUTE) })).filter(({ value, ms }) => typeof value === 'number' && ms > 0)
  const ms = parts.reduce((sum, one) => sum + one.ms, 0)
  return typeof last !== 'number' || !ms ? last : parts.reduce((sum, one) => sum + one.value * one.ms, 0) / ms
}
/**
 * What the page draws from: `newest` once the clock goes on, and until then what it had. The panel wakes for every change, so all of them come together with the minute.
 * While someone is at the screen it is awake anyway, and they want to see what they did. Something that was not there before does not wait either.
 */
export const withClock = (before, newest, readings, now, isInUse) => {
  const minute = Math.floor(now / MINUTE)
  const isDue = before.minute !== minute || Object.keys(newest.things).some((name) => !(name in before.things))
  if (!isDue && !isInUse) return before
  const stateOf = (name) => (isDue ? averageOf(readings[name], now) : before.things[name].state)
  return { ...newest, minute, things: Object.fromEntries(Object.entries(newest.things).map(([name, thing]) => [name, isMeter(name) ? { ...thing, state: stateOf(name) } : thing])) }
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
/** The one thing that gets the large place, or a greeting. `when` is empty for a greeting. */
const focusOf = ({ part, coming: [next], calendar, meals }, now) => {
  const say = (when, what, more) => ({ when, what, oldSince: oldest(calendar?.oldSince, more) })
  const dinner = part !== 'Evening' && meals?.tonight
  if (part === 'Night' && !(next && next.start - now < 2 * HOUR)) return say('', 'Good night')
  if (dinner && (part === 'Cooking' || !next)) return { ...say('Tonight', dinner.title, meals.oldSince), isDinner: true }
  if (next) return say(next.start <= now ? 'Now' : clockOf(next.start), next.title)
  return say('', `Good ${part === 'Cooking' ? (now.getHours() < 18 ? 'afternoon' : 'evening') : part.toLowerCase()}`)
}

/** These have one place on the page, so something else under their name is left out. */
const FIXED = { weather: 'weather', meals: 'meals', groceries: 'list' }
/** Of many, the first that is there gets that place. `names` says what it is called at home. */
export const inPlaces = (things) => {
  const firstOf = (kind) => { const all = Object.keys(things).filter((name) => isFound(name) && things[name].kind === kind); return all.find((name) => things[name].isThere) ?? all[0] }
  const names = Object.fromEntries(Object.entries(FIXED).filter(([name]) => !things[name]).map(([name, kind]) => [name, firstOf(kind)]).filter(([, found]) => found))
  return { names, things: { ...Object.fromEntries(Object.entries(things).filter(([name]) => !Object.values(names).includes(name))), ...Object.fromEntries(Object.entries(names).map(([name, found]) => [name, things[found]])) } }
}
/** Without the calendars of Home Assistant that someone did not choose. None that is here means all of them. */
const isChosen = (chosen, all) => (name) => {
  const idOf = (one) => (isFound(one) ? one.split('/').slice(2).join('/') : '')
  return !idOf(name).startsWith('calendar.') || !all.some((one) => chosen.includes(idOf(one))) || chosen.includes(idOf(name))
}
/** Everything that the page draws of the home, at this moment. `places` is what someone chose for the rooms of this screen: their `order`, and which are `out`. */
export const homeOf = (given, now, { eatAt = DINNER, isCooking = false, places: { order = [], out: unwanted = [] } = {}, calendars: wanted = [] } = {}) => {
  const right = placed(Object.fromEntries(Object.entries(given).filter(([name, { kind }]) => (FIXED[name] ?? kind) === kind).filter(([name]) => isChosen(wanted, Object.keys(given))(name))))
  const places = roomsIn(right, order)
  /** With all of them out there would be no page left to bring one back. */
  const out = places.every(({ id }) => unwanted.includes(id)) ? [] : unwanted
  const things = Object.fromEntries(Object.entries(right).filter(([, { room }]) => !out.includes(room)))
  const all = Object.values(things)
  const { rooms, lightNamed, groups } = roomsOf(things, places.filter(({ id }) => !out.includes(id)))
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
    /** Every room, for someone who puts them in order. Null for a page that has its own names for them. */
    places: Object.keys(right).some(isFound) ? places.map((one) => ({ ...one, isOut: out.includes(one.id) })) : null,
    zones: zonesOf(things, places), air: airOf(things), speakers: speakersOf(things), events, sunTimes: { rise, set }, weather: things.weather ?? null,
    energy: energyOf(things), focus: focusOf({ part, coming, calendar, meals }, now),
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
