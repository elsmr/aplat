/**
 * A home that does not exist, for `?demo`. It has the same functions as `window.home`, and keeps what you change until the page is loaded again.
 * `?demo=away,low` shows it with something going on: `message`, `messages`, `away` (Home Assistant does not answer), `refuses` (it does nothing), `weak` (Wi-Fi), `low` or `charging`, `long` (names). `&lamps=40` puts so many lamps in the living room, `&items=14` so many more things on the list.
 */
import { energyActions, forecast } from './demo-energy.js'
import { foodActions } from './demo-food.js'

const asked = new URLSearchParams(location.search)
const is = (word) => asked.get('demo').split(',').includes(word)

const HOUR = 3_600_000
const midnight = (later = 0) => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate() + later) }
const at = (later, clock) => { const [h, m] = clock.split(':'); return new Date(midnight(later).setHours(h, m)).toISOString() }
const day = (later) => { const date = midnight(later); return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-') }

const RAIN = { 17: 1.2, 18: 2.6, 19: 4.1, 20: 2.8, 21: 0.9 }
const SUN = { 9: 40, 10: 220, 11: 480, 12: 760, 13: 830, 14: 700, 15: 540, 16: 160, 17: 0 }
const USE = [290, 270, 260, 260, 270, 300, 420, 980, 860, 520, 430, 480, 1150, 690, 410, 390, 420, 940, 1080, 620, 540, 610, 480, 330, 300]
const power = (values, hour) => { const h = Math.floor(hour); return (values[h] ?? 0) + ((values[h + 1] ?? 0) - (values[h] ?? 0)) * (hour - h) }

const CAN = { climate: ['set', 'mode'], fan: ['mode'], scene: ['start'], light: ['dim'], list: ['tick'], meals: ['recipe'] }
const thing = (kind, fields, label = null) => ({ kind, label, can: CAN[kind] ?? [], isThere: true, oldSince: null, ...fields })
const FLOORS = [{ name: 'Ground floor', level: 0 }, { name: 'Upstairs', level: 1 }]
const light = (label, level = 0, more = {}) => thing('light', { isOn: level > 0, level, isDimmable: true, area: null, floor: FLOORS[0], members: null, ...more }, label)
const upstairs = { floor: FLOORS[1] }
const NAMES = ['Reading lamp', 'Window', 'Bookcase', 'Piano', 'Fireplace left', 'Fireplace right', 'Picture', 'Corner', 'Floor lamp']
const LONG = 'Lamp above the old writing desk of grandmother by the large window'
const extra = Object.fromEntries(Array.from({ length: Number(asked.get('lamps') ?? 0) }, (_, i) => [`living.extra-${i}`, light(is('long') && i % 2 === 0 ? `${LONG} ${i + 1}` : `${NAMES[i % NAMES.length]}${i < NAMES.length ? '' : ` ${Math.floor(i / NAMES.length) + 1}`}`, i % 3 ? 0 : 40)]))
const heating = (target, current = target, mode = 'auto') => thing('climate', { state: 'heat', target, current, mode, modes: ['auto', 'comfort', 'eco'] }, 'Heating')
const blinds = () => thing('cover', { state: 'open', position: 100 }, 'Blinds')
const sensor = (state, unit) => thing('sensor', { state, unit })
const event = (title, start, end = start) => ({ title, start, end, place: '' })
const isDayTime = () => Date.now() > new Date(at(0, '08:45')) && Date.now() < new Date(at(0, '16:38'))
const next = (clock) => (Date.now() < new Date(at(0, clock)) ? at(0, clock) : at(1, clock))
const hourNow = () => (Date.now() - midnight()) / HOUR

/** What the scenes do with the lamps: only with those of their own place, except for the morning and for bed. */
const SCENES = {
  'mood.morning': { 'kitchen.ceiling': 60, 'kitchen.counter': 60, 'hallway.ceiling': 30 },
  'mood.cooking': { 'kitchen.ceiling': 100, 'kitchen.counter': 100 },
  'mood.dining': { 'kitchen.ceiling': 0, 'kitchen.counter': 30, 'dining.table': 60, 'dining.wall': 30 },
  'mood.tv': { 'living.ceiling': 0, 'living.all': 40 },
  'mood.bed': { 'stairs.ceiling': 30, 'bedroom.bedside': 40, 'kitchen.ceiling': 0, 'kitchen.counter': 0, 'dining.table': 0, 'dining.wall': 0, 'living.ceiling': 0, 'living.all': 0, 'hallway.ceiling': 0 },
}

let things = {
  'kitchen.ceiling': light('Kitchen ceiling'), 'kitchen.counter': light('Kitchen counter'), 'kitchen.heating': heating(20),
  'dining.table': light('Table'), 'dining.wall': light('Wall'), 'dining.blinds': blinds(), 'dining.heating': heating(20.5),
  'living.all': light('Around the sofa', 40, { members: ['living.sofa', 'living.shelf', 'living.tree'] }), 'living.ceiling': light('Living room ceiling'), 'living.sofa': light('Living room sofa', 40), 'living.shelf': light('Shelf'), 'living.tree': light('Christmas tree', 100, { isDimmable: false }), ...extra, 'living.blinds': blinds(), 'living.heating': heating(20.5, 20.9), 'air': thing('fan', { isOn: true, mode: 'auto', modes: ['auto', 'low', 'medium', 'high', 'away'] }, 'Ventilation'),
  'dining.music': thing('media', { state: 'paused', title: 'Clair de lune', volume: 30, can: ['play', 'pause', 'next', 'volume'] }, 'Dining room speaker'),
  'hallway.ceiling': light('Hallway ceiling'), 'stairs.ceiling': light('Stairs', 0, upstairs), 'bedroom.bedside': light('Bedside', 0, upstairs), 'bedroom.heating': heating(15, 18.9, 'eco'), 'office.desk': light('Desk', 0, upstairs), 'office.heating': heating(16, 19, 'eco'),
  'bathroom.music': thing('media', { state: 'off', title: null, volume: 20, can: ['play', 'pause', 'next', 'volume'] }, 'Bathroom speaker'),
  ...Object.fromEntries(Object.keys(SCENES).map((name) => [name, thing('scene', { startedAt: null })])),
  'living.tv': thing('media', { state: 'on', title: null, volume: null, can: ['on', 'off', 'play', 'pause', 'volume_up', 'volume_down'] }, 'TV'),
  weather: thing('weather', {
    state: RAIN[new Date().getHours()] ? 'rainy' : isDayTime() ? 'partlycloudy' : 'clear-night', temperature: 4, unit: '°C', ...forecast(RAIN),
  }),
  'sun.rise': sensor(next('08:45'), null), 'sun.set': sensor(next('16:38'), null),
  'agenda.sam': thing('calendar', { events: [event('Fetch the bread', at(0, '16:00')), event('Dinner for six', at(0, '18:30'), at(0, '22:00')), event('Lunch at Nora\'s', at(1, '12:00'))] }, 'Sam'),
  'agenda.robin': thing('calendar', {
    events: [event('Dinner for six', at(0, '18:30'), at(0, '22:00')), event('Call with Lisbon', at(0, '21:00')), event('Christmas', day(1), day(2)), event('Walk on the beach', at(2, '10:30')), event('Film with Sam', at(2, '19:00'))],
  }, 'Robin'),
  groceries: thing('list', { items: [...['Arborio rice', 'Mushrooms', 'Parmesan', 'Oat milk', 'Lemons', 'Coffee beans'], ...Array.from({ length: Number(asked.get('items') ?? 0) }, (_, i) => `Something else ${i + 1}`)].map((text, i) => ({ id: String(i), text, group: null, done: i === 0 })) }),
  meals: thing('meals', { meals: [] }),
  'energy.sun.now': sensor(power(SUN, hourNow()), 'W'), 'energy.use.now': sensor(power(USE, hourNow()), 'W'),
}

const messagesOf = (first) => {
  let lines = first
  const readers = new Set()
  return {
    listen: (fn) => { readers.add(fn); queueMicrotask(() => fn(lines)); return () => { readers.delete(fn) } },
    seen: (id) => { lines = lines.filter((one) => one.id !== id); readers.forEach((fn) => fn(lines)) },
    open: () => {},
  }
}

const listeners = new Set()
const later = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
const change = (name, fields) => {
  things = { ...things, [name]: { ...things[name], ...fields } }
  listeners.forEach((listener) => listener({ things }))
}
const actions = {
  start: (name) => {
    change(name, { startedAt: new Date().toISOString() })
    for (const [lamp, level] of Object.entries(SCENES[name])) actions.dim(lamp, level)
  },
  dim: (name, level) => [name, ...things[name].members ?? []].forEach((one) => change(one, { level: level && !things[one].isDimmable ? 100 : level, isOn: level > 0 })),
  set: (name, target) => change(name, { target }),
  mode: (name, mode) => change(name, things[name].kind === 'climate' ? { mode, target: { auto: 20.5, comfort: 21, eco: 16 }[mode] } : { mode }),
  on: (name) => change(name, { state: 'on' }),
  off: (name) => change(name, { state: 'off' }),
  volume_up: () => {},
  volume_down: () => {},
  play: (name) => name.endsWith('.tv') || change(name, { state: 'playing', title: things[name].title ?? 'Clair de lune' }),
  pause: (name) => name.endsWith('.tv') || change(name, { state: 'paused' }),
  next: (name) => change(name, { title: things[name].title === 'Clair de lune' ? 'Gymnopédie No. 1' : 'Clair de lune' }),
  volume: (name, volume) => change(name, { volume }),
  tick: (name, { item, done }) => change(name, { items: things[name].items.map((one) => (one.id === item ? { ...one, done } : one)) }),
}

const SINCE = new Date(Date.now() - HOUR / 4).toISOString()
/** What the apps answer. Everything that is followed is asked again after a change, as the server does it. */
const answers = { ha: energyActions, norish: foodActions({ get: (name) => things[name], change }) }
const followers = new Set()
const answerTo = async (connection, action, input) => {
  await later(100)
  if (is('away') && connection === 'ha') throw new Error('Home Assistant is away.')
  return answers[connection][action](input ?? {})
}
/** Meals and groceries come from another app. */
const isOfHome = (name) => !['meals', 'groceries'].includes(name)
const seen = () => (is('away') ? Object.fromEntries(Object.entries(things).map(([name, one]) => [name, isOfHome(name) ? { ...one, oldSince: SINCE } : one])) : things)
const NEWS = [['washing', 'Washing is done', 0.5], ['bins', 'Paper goes out tonight', 2], ['door', 'Someone was at the front door', 3], ['post', 'A parcel for you is at the neighbours', 4], ['filter', 'The filter of the ventilation is full', 26], ['leak', 'The battery of the leak sensor in the cellar is low', 27], ['car', 'The car is charged', 28], ['oven', 'The oven is warm', 29]]
const news = NEWS.slice(0, is('messages') ? NEWS.length : is('message') ? 1 : 0).map(([id, title, hours]) => ({ id, title, text: '', at: new Date(Date.now() - hours * HOUR).toISOString(), hasMore: false }))

export const home = {
  version: 1,
  listen: (fn) => { listeners.add(() => fn({ things: seen() })); queueMicrotask(() => fn({ things: seen() })) },
  act: async (name, action, value) => {
    await later(100)
    if (is('away') && isOfHome(name)) throw new Error(`"${name}" is away.`)
    if (is('refuses')) throw new Error('Home Assistant did not do it: unknown')
    actions[action](name, value)
  },
  battery: { listen: (fn) => { queueMicrotask(() => fn(is('low') ? { power: 'battery', percent: 15 } : is('charging') ? { power: 'charging', percent: 60 } : { power: 'battery', percent: 80 })) } },
  picture: async () => { throw new Error('There are no pictures here.') },
  ...(news.length > 0 && { messages: messagesOf(news) }),
}
/** Every number is so many hours ago. Plugged in for three hours at a time. */
const historyOf = () => {
  const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString()
  const fall = (from, to, start, end) => Array.from({ length: (from - to) / 5 + 1 }, (_, i) => ({ at: ago(start + (end - start) * i / ((from - to) / 5)), percent: from - 5 * i, power: 'battery' }))
  const rise = (from, start, hours = 3) => Array.from({ length: (100 - from) / 5 + 1 }, (_, i) => ({ at: ago(start - hours * i / ((100 - from) / 5)), percent: from + 5 * i, power: from + 5 * i === 100 ? 'full' : 'charging' }))
  const last = is('low') ? fall(100, 15, 190, 1) : is('charging') ? [...fall(100, 30, 170, 3), ...rise(30, 2, 3.5).filter(({ percent }) => percent <= 60)] : fall(100, 80, 47, 5)
  const start = is('low') ? 194 : is('charging') ? 174 : 51
  const before = [...fall(95, 35, 700, 560), ...rise(35, 558), ...fall(100, 40, 552, 410), ...rise(40, 408), ...fall(100, 20, 402, start + 1)]
  return {
    since: ago(700), battery: [...before, ...rise(20, start), ...last],
    away: [[400, 398, false], [220, 219.9, true], [150, 147.8, false], [31, 30.8, false], [9, 8.6, true], [5, 4.93, false]].map(([from, to, isServer]) => ({ from: ago(from), to: ago(to), isServer })),
    wifi: Array.from({ length: 700 }, (_, i) => ({ at: ago(700 - i), bars: is('weak') && i > 696 ? 1 : [684, 685].includes(i) ? 1 : 3 + i % 2 })),
  }
}
export const aplat = {
  history: async () => historyOf(),
  status: {
    listen: (fn) => queueMicrotask(() => fn({
      since: at(0, '00:10'), wifi: { bars: is('weak') ? 1 : 3, name: null },
      apps: [{ name: 'Home Assistant', isAway: is('away'), awaySince: is('away') ? SINCE : null, things: Object.keys(things).filter(isOfHome) }, { name: 'Norish', isAway: false, awaySince: null, things: ['meals', 'groceries'] }],
    })),
  },
  clean: () => {},
  kept: async (name) => JSON.parse(localStorage.getItem(`demo-${name}`)),
  keep: async (name, value) => localStorage.setItem(`demo-${name}`, JSON.stringify(value)),
  call: async (connection, action, input) => {
    if (is('refuses')) throw new Error('Norish did not do it: unknown')
    const answer = await answerTo(connection, action, input)
    if (/^(un)?plan_|^add_/.test(action)) followers.forEach((ask) => ask())
    return answer
  },
  follow: (connection, action, input, fn) => {
    const ask = () => answerTo(connection, action, input).then((answer) => ({ answer, problem: null }), ({ message }) => ({ answer: null, problem: message })).then((news) => { if (followers.has(ask)) fn({ ...news, at: new Date().toISOString(), isSample: false }) })
    followers.add(ask)
    void ask()
    return () => { followers.delete(ask) }
  },
}
setInterval(() => { change('energy.sun.now', { state: power(SUN, hourNow()) }); change('energy.use.now', { state: power(USE, hourNow()) }) }, 60_000)
