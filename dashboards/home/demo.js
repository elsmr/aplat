/** A home that does not exist, for `?demo`. It has the same functions as `window.home`, and keeps what you change until the page is loaded again. */

const HOUR = 3_600_000
const midnight = (later = 0) => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), now.getDate() + later) }
const at = (later, clock) => { const [h, m] = clock.split(':'); return new Date(midnight(later).setHours(h, m)).toISOString() }
const day = (later) => { const date = midnight(later); return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-') }

const RAIN = { 17: 1.2, 18: 2.6, 19: 4.1, 20: 2.8, 21: 0.9 }
const SUN = { 9: 40, 10: 220, 11: 480, 12: 760, 13: 830, 14: 700, 15: 540, 16: 160, 17: 0 }
const USE = [290, 270, 260, 260, 270, 300, 420, 980, 860, 520, 430, 480, 1150, 690, 410, 390, 420, 940, 1080, 620, 540, 610, 480, 330, 300]
const power = (values, hour) => { const h = Math.floor(hour); return (values[h] ?? 0) + ((values[h + 1] ?? 0) - (values[h] ?? 0)) * (hour - h) }

const CAN = { light: ['dim'], list: ['tick'], meals: ['recipe'] }
const thing = (kind, fields, label = null) => ({ kind, label, can: CAN[kind] ?? [], isThere: true, oldSince: null, ...fields })
const light = (label) => thing('light', { isOn: false, level: 0 }, label)
const heating = (target) => thing('climate', { state: 'heat', target, current: target }, 'Heating')
const blinds = () => thing('cover', { state: 'open', position: 100 }, 'Blinds')
const sensor = (state, unit) => thing('sensor', { state, unit })
const event = (title, start, end = start) => ({ title, start, end, place: '' })
const meal = (later, title, recipe = null) => ({ day: day(later), moment: 'dinner', title, people: 6, recipe, picture: null })
const forecast = (datetime, condition, temperature, templow = null, precipitation = 0) => (
  { datetime, condition, temperature, templow, precipitation, precipitation_probability: null, wind_speed: null, wind_bearing: null, humidity: null })

const hourly = Array.from({ length: 48 }, (_, i) => new Date(Math.floor(Date.now() / HOUR) * HOUR + i * HOUR)).map((moment) => {
  const rain = RAIN[moment.getHours()] ?? 0
  return forecast(moment.toISOString(), rain ? 'rainy' : 'partlycloudy', 4, null, rain)
})
const isDayTime = () => Date.now() > new Date(at(0, '08:45')) && Date.now() < new Date(at(0, '16:38'))
const next = (clock) => (Date.now() < new Date(at(0, clock)) ? at(0, clock) : at(1, clock))
const hourNow = () => (Date.now() - midnight()) / HOUR

let things = {
  'kitchen.ceiling': light('Kitchen ceiling'), 'kitchen.counter': light('Kitchen counter'), 'kitchen.heating': heating(20),
  'dining.table': light('Table'), 'dining.wall': light('Wall'), 'dining.blinds': blinds(), 'dining.heating': heating(20.5),
  'living.ceiling': light('Living room ceiling'), 'living.sofa': light('Living room sofa'), 'living.shelf': light('Shelf'), 'living.blinds': blinds(), 'living.heating': heating(21),
  'living.music': thing('media', { state: 'paused', title: 'Clair de lune', volume: 30 }, 'Music'),
  'hallway.ceiling': light('Hallway ceiling'), 'stairs.ceiling': light('Stairs'), 'bedroom.bedside': light('Bedside'),
  'living.tv': thing('media', { state: 'playing', title: 'Sintel', volume: 20 }, 'Living room TV'),
  'bedroom.tv': thing('media', { state: 'off', title: null, volume: null }, 'Bedroom TV'),
  weather: thing('weather', {
    state: RAIN[new Date().getHours()] ? 'rainy' : isDayTime() ? 'partlycloudy' : 'clear-night', temperature: 4, unit: '°C', hourly,
    daily: [forecast(at(0, '00:00'), 'rainy', 6, 1), forecast(at(1, '00:00'), 'cloudy', 5, 0), forecast(at(2, '00:00'), 'sunny', 3, -2), forecast(at(3, '00:00'), 'partlycloudy', 4, -1)],
  }),
  'sun.rise': sensor(next('08:45'), null), 'sun.set': sensor(next('16:38'), null),
  'calendar.1': thing('calendar', { events: [event('Fetch the bread', at(0, '16:00')), event('Dinner for six', at(0, '18:30'), at(0, '22:00')), event('Lunch at Nora\'s', at(1, '12:00'))] }, 'Sam'),
  'calendar.2': thing('calendar', {
    events: [event('Dinner for six', at(0, '18:30'), at(0, '22:00')), event('Call with Lisbon', at(0, '21:00')), event('Christmas', day(1), day(2)), event('Walk on the beach', at(2, '10:30')), event('Film with Sam', at(2, '19:00'))],
  }, 'Robin'),
  groceries: thing('list', { items: ['Arborio rice', 'Mushrooms', 'Parmesan', 'Oat milk', 'Lemons', 'Coffee beans'].map((text, i) => ({ id: String(i), text, group: null, done: i === 0 })) }),
  meals: thing('meals', { meals: [meal(0, 'Mushroom risotto', 'risotto'), meal(1, 'At Nora\'s'), meal(2, 'Leek soup'), meal(3, 'Leftovers'), meal(4, 'Lentil curry')] }),
  'energy.sun.now': sensor(power(SUN, hourNow()), 'W'), 'energy.use.now': sensor(power(USE, hourNow()), 'W'),
  'energy.sun.today': sensor(3.1, 'kWh'), 'energy.use.today': sensor(6.4, 'kWh'), 'energy.sun.week': sensor(22, 'kWh'), 'energy.use.week': sensor(58, 'kWh'),
  'energy.sun.month': sensor(71, 'kWh'), 'energy.use.month': sensor(204, 'kWh'),
}

const RECIPE = {
  title: 'Mushroom risotto', ingredients: ['300 g arborio rice', '400 g mushrooms', '100 g parmesan'], minutes: 45, picture: null,
  steps: [
    'Fry the mushrooms. Large pan, high heat, until brown, about 8 minutes. Take them out.', 'Soften the onion. Same pan, a little butter, low heat, 5 minutes.',
    'Toast the rice. Stir for 2 minutes until the edges turn clear. Then the wine.', 'Add the stock, spoon by spoon. Keep stirring for 18 minutes. Wait until it is almost gone before the next.',
    'Butter and parmesan. Off the heat. Stir, cover, let it rest for 2 minutes.', 'Mushrooms on top. Pepper, lemon, serve at once.',
  ],
}

/** Only for `?demo=message`. */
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
  dim: (name, level) => change(name, { level, isOn: level > 0 }),
  tick: (name, { item, done }) => change(name, { items: things[name].items.map((one) => (one.id === item ? { ...one, done } : one)) }),
}

export const home = {
  version: 1,
  listen: (fn) => { listeners.add(fn); queueMicrotask(() => fn({ things })); return () => { listeners.delete(fn) } },
  act: async (name, action, value) => { await later(100); actions[action](name, value) },
  ask: async () => { await later(100); return RECIPE },
  battery: { listen: (fn) => { queueMicrotask(() => fn({ power: 'battery', percent: 80 })) } },
  picture: async () => { throw new Error('There are no pictures here.') },
  ...(new URLSearchParams(location.search).get('demo') === 'message' && { messages: messagesOf([{ id: 'washing', title: 'Washing is done', text: '', at: new Date(Date.now() - HOUR / 2).toISOString(), hasMore: false }]) }),
}
setInterval(() => { change('energy.sun.now', { state: power(SUN, hourNow()) }); change('energy.use.now', { state: power(USE, hourNow()) }) }, 60_000)

/** What the page would have seen of the energy, had it been open since midnight. */
export const samples = Array.from({ length: Math.floor(hourNow() * 6) + 1 }, (_, i) => ({ at: midnight().getTime() + i * HOUR / 6, sun: power(SUN, i / 6), use: power(USE, i / 6) }))
