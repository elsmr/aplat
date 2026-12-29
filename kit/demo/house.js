/** The home of Demo. It does not exist, and it keeps what one changes until the page is closed. What it is like at a moment only comes from the clock that it gets. */
import { energyHistory, sunAt, useAt, weatherNow } from './energy.js'
import { foodActions, plateFor, recipeFor } from './food.js'
import { own } from './own.js'

const HOUR = 3_600_000
const FLOORS = [{ name: 'Ground floor', level: 0 }, { name: 'Upstairs', level: 1 }]
const PLACES = { Kitchen: 0, 'Dining room': 0, 'Living room': 0, Hallway: 0, Stairs: 1, Bedroom: 1, Office: 1, Bathroom: 1 }
const PLAYER = ['play', 'pause', 'next', 'volume']
const TV = ['on', 'off', 'play', 'pause', 'volume_up', 'volume_down']

/** What each scene does with the lamps. */
const SCENES = {
  'scene.morning': { 'light.kitchen_ceiling': 60, 'light.kitchen_counter': 60, 'light.hallway': 30 },
  'scene.cooking': { 'light.kitchen_ceiling': 100, 'light.kitchen_counter': 100 },
  'scene.dinner': { 'light.kitchen_ceiling': 0, 'light.kitchen_counter': 30, 'light.dining_table': 60, 'light.dining_wall': 30 },
  'scene.tv': { 'light.living_room_ceiling': 0, 'light.sofa': 40, 'light.shelf': 40 },
  'scene.bed': { 'light.stairs': 30, 'light.bedside': 40, 'light.kitchen_ceiling': 0, 'light.kitchen_counter': 0, 'light.dining_table': 0, 'light.dining_wall': 0, 'light.living_room_ceiling': 0, 'light.sofa': 0, 'light.shelf': 0, 'light.christmas_tree': 0, 'light.hallway': 0 },
}
/** Warmth for each word of the heating. */
const MODES = { auto: 20.5, comfort: 21, eco: 16 }
const SONGS = ['Clair de lune', 'Gymnopédie No. 1']

const light = (level, more) => ({ isOn: level > 0, level, isDimmable: true, members: null, others: 0, ...more })
const heating = (target, current = target, mode = 'auto') => ({ state: 'heat', target, current, mode, modes: Object.keys(MODES) })
const speaker = (state, volume) => ({ state, title: state === 'off' ? null : SONGS[0], volume, isTv: false, does: PLAYER })

/** What is in the home: its kind, name and room, what it is now, and words that a page can call it by. */
const roomsOf = () => ({
  'light.kitchen_ceiling': ['light', 'Kitchen ceiling', 'Kitchen', light(0)], 'light.kitchen_counter': ['light', 'Kitchen counter', 'Kitchen', light(0)], 'climate.kitchen': ['climate', 'Heating', 'Kitchen', heating(20)],
  'light.dining_table': ['light', 'Table', 'Dining room', light(0)], 'light.dining_wall': ['light', 'Wall', 'Dining room', light(0)], 'cover.dining_room': ['cover', 'Blinds', 'Dining room', { state: 'open', position: 100 }], 'climate.dining_room': ['climate', 'Heating', 'Dining room', heating(20.5)],
  'media_player.dining_room': ['media', 'Dining room speaker', 'Dining room', speaker('paused', 30)],
  'light.around_the_sofa': ['light', 'Around the sofa', 'Living room', light(40, { members: ['light.sofa', 'light.shelf', 'light.christmas_tree'] })],
  'light.living_room_ceiling': ['light', 'Living room ceiling', 'Living room', light(0)], 'light.sofa': ['light', 'Sofa', 'Living room', light(40)], 'light.shelf': ['light', 'Shelf', 'Living room', light(0)], 'light.christmas_tree': ['light', 'Christmas tree', 'Living room', light(100, { isDimmable: false })],
  'cover.living_room': ['cover', 'Blinds', 'Living room', { state: 'open', position: 100 }], 'climate.living_room': ['climate', 'Heating', 'Living room', heating(20.5, 20.9)], 'media_player.tv': ['media', 'TV', 'Living room', { state: 'on', title: null, volume: null, isTv: true, does: TV }],
  'fan.ventilation': ['fan', 'Ventilation', null, { isOn: true, mode: 'auto', modes: ['auto', 'low', 'medium', 'high', 'away'], speed: null, speeds: [] }],
  'light.hallway': ['light', 'Hallway ceiling', 'Hallway', light(0)], 'light.stairs': ['light', 'Stairs', 'Stairs', light(0)],
  'light.bedside': ['light', 'Bedside', 'Bedroom', light(0)], 'climate.bedroom': ['climate', 'Heating', 'Bedroom', heating(15, 18.9, 'eco')], 'light.desk': ['light', 'Desk', 'Office', light(0)], 'climate.office': ['climate', 'Heating', 'Office', heating(16, 19, 'eco')],
  'media_player.bathroom': ['media', 'Bathroom speaker', 'Bathroom', speaker('off', 20)],
  'scene.morning': ['scene', 'Good morning', null, { startedAt: null }], 'scene.cooking': ['scene', 'Cooking', null, { startedAt: null }], 'scene.dinner': ['scene', 'Dinner', null, { startedAt: null }, 'dining'],
  'scene.tv': ['scene', 'Film', null, { startedAt: null }, 'watching tv dims'], 'scene.bed': ['scene', 'Good night', null, { startedAt: null }, 'going to bed'],
})
/** Of these a page only knows the state, as text. `changed` is how many hours ago that was. */
const PLAIN = {
  'sensor.living_room_temperature': ['20.6', 'Living room', 1, { device_class: 'temperature', unit_of_measurement: '°C' }, 'inside warmth'], 'sensor.outside_temperature': ['4.2', 'Outside', 1, { device_class: 'temperature', unit_of_measurement: '°C' }],
  'sensor.bathroom_humidity': ['58', 'Bathroom', 1, { device_class: 'humidity', unit_of_measurement: '%' }], 'sensor.washing_machine_state': ['complete', 'Washing machine', 0.5, {}], 'binary_sensor.washing_machine_door': ['off', 'Washing machine door', 2, { device_class: 'door' }, 'its'],
  'binary_sensor.front_door': ['off', 'Front door', 3, { device_class: 'door' }], 'binary_sensor.garden_door': ['on', 'Garden door', 0.4, { device_class: 'door' }], 'binary_sensor.bathroom_window': ['off', 'Bathroom window', 5, { device_class: 'window' }],
  'remote.living_room_tv': ['on', 'Living room TV', 4, {}, 'television'], 'switch.coffee_machine': ['off', 'Coffee machine', 6, {}],
}
/** What changes with the clock. */
const METERS = {
  'sensor.solar_power': ['Solar power', (at) => sunAt(at), 'roof makes sun gives now energy'], 'sensor.house_power': ['House power', (at) => useAt(at), 'house home uses use now energy'],
  'sensor.grid_in': ['From the grid', (at) => Math.max(0, useAt(at) - sunAt(at)), 'energy grid in comes now'], 'sensor.grid_out': ['To the grid', (at) => Math.max(0, sunAt(at) - useAt(at)), 'energy grid out goes now'],
}

const dateOf = (at) => at.toLocaleDateString('sv')
/** Like 2026-12-28T16:30:00+01:00. */
const localOf = (at) => {
  const [away, pair] = [-at.getTimezoneOffset(), (value) => String(Math.floor(value)).padStart(2, '0')]
  return `${at.toLocaleString('sv').replace(' ', 'T')}${away < 0 ? '-' : '+'}${pair(Math.abs(away) / 60)}:${pair(Math.abs(away) % 60)}`
}
const momentOf = (value, usual) => {
  if (value === undefined || value === null) return usual
  const at = new Date(/^\d{4}-\d\d-\d\d$/.test(value) ? `${value}T00:00` : value)
  if (Number.isNaN(at.getTime())) throw new Error(`"${value}" is not a day or a moment.`)
  return at
}

/** Who has what. `[title, day from today, start, end, place]`, for whole days only the day, or the first and the day after the last. */
const COOKS = ['Robin', 'Noor', 'Grandma', 'Sam', 'Robin', 'Nobody', 'All of us']
const CALENDARS = {
  sam: ['Sam', [['Football', 0, '13:30', '15:00', 'Sports hall'], ['Fetch the bread', 0, '16:00', '16:15'], ['Lunch at Nora\'s', 1, '12:00', '14:00'], ['Library', 3, '15:00', '16:00'], ['Film with Robin', 5, '19:00', '21:30']]],
  robin: ['Robin', [['Dentist', 0, '09:10', '09:40'], ['Call with Lisbon', 0, '21:00', '21:30'], ['Haircut', 2, '17:30', '18:00'], ['Walk on the beach', 4, '10:30', '12:00', 'Meet at the station'], ['Day off', 5, 6]]],
  noor: ['Noor', [['Swimming', 0, '10:00', '11:00', 'Sports hall'], ['Piano', 2, '16:30', '17:00'], ['School trip, packed lunch', 3, 4], ['Sleepover', 6, 7]]],
  family: ['Family', [['Dinner for six', 0, '18:30', '22:00'], ['Grandma is here', 1, 3]]],
  birthdays: ['Birthdays', [['Mia turns 7', 2, 3]]], who_cooks: ['Who cooks', COOKS.map((name, day) => [name, day, day + 1])], bins: ['Bins', [['Paper bin', 1, 2], ['Glass', 5, 6]]],
}
/** Of these a page that wants all calendars gets nothing, as when somebody hides them in Home Assistant. */
const HIDDEN = ['calendar.birthdays', 'calendar.who_cooks', 'calendar.bins']

const eventsAt = (all, now) => all.map(([title, day, from, to, place = '']) => {
  const at = (day, clock = '00:00') => { const [hours, minutes] = clock.split(':'); return new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hours, minutes) }
  const isAllDay = typeof from === 'number'
  return isAllDay ? { title, start: dateOf(at(day)), end: dateOf(at(from)), place } : { title, start: at(day, from).toISOString(), end: at(day, to).toISOString(), place }
})
const isWhole = ({ start }) => start.length === 10
const within = (events, from, to) => events.filter(({ start, end }) => momentOf(start) < to && momentOf(end) > from).toSorted((a, b) => momentOf(a.start) - momentOf(b.start) || isWhole(b) - isWhole(a))

const domainOf = (id) => id.split('.')[0]
const DOMAINS = { light: 'light', cover: 'cover', climate: 'climate', media: 'media_player', fan: 'fan', scene: 'scene' }
/** A thing as Home Assistant has it. */
const attributesOf = ({ kind, ...one }) => ({
  light: () => ({ supported_color_modes: [one.isDimmable ? 'brightness' : 'onoff'], brightness: one.isOn ? Math.round(one.level * 2.55) : null, ...(one.members && { entity_id: one.members }) }),
  cover: () => ({ device_class: 'blind', current_position: one.position }),
  climate: () => ({ temperature: one.target, current_temperature: one.current, preset_mode: one.mode === 'auto' ? 'none' : one.mode, preset_modes: ['none', 'comfort', 'eco'], hvac_modes: ['off', 'heat', 'auto'] }),
  fan: () => ({ preset_mode: one.mode, preset_modes: one.modes }),
  media: () => ({ media_title: one.title, volume_level: one.volume === null ? undefined : one.volume / 100, ...(one.isTv && { device_class: 'tv' }) }),
})[kind]?.() ?? {}
const stateOf = ({ kind, ...one }) => (kind === 'light' || kind === 'fan' ? (one.isOn ? 'on' : 'off') : kind === 'scene' ? one.startedAt ?? 'unknown' : kind === 'climate' && one.mode === 'auto' ? 'auto' : one.state)

const list = (value) => [value ?? []].flat()
const levelIn = ({ brightness_pct: percent, brightness }) => (percent !== undefined ? Number(percent) : brightness !== undefined ? Math.round(brightness / 2.55) : 100)

const LAMPS = ['Reading lamp', 'Window', 'Bookcase', 'Piano', 'Fireplace left', 'Fireplace right', 'Picture', 'Corner', 'Floor lamp']
const more = (count, change) => Array.from({ length: count }, (_, i) => change(i))

/** `clock` gives the moment, a real one or always the same. With `extra` there are so many lamps and groceries more. */
export const openHouse = (clock, extra = 0) => {
  const [began, readers] = [clock(), new Set()]
  let things = Object.fromEntries([...Object.entries(roomsOf()), ...more(extra, (i) => [`light.extra_${i}`, ['light', `${LAMPS[i % LAMPS.length]} ${Math.floor(i / LAMPS.length) + 1}`, 'Living room', light(i % 3 ? 0 : 40)]])].map(([id, [kind, label, area, fields, words = '']]) =>
    [id, { from: 'ha', id, words, thing: { kind, label, area, floor: area ? FLOORS[PLACES[area]] : null, isThere: true, oldSince: null, ...fields } }]))
  let plain = Object.fromEntries(Object.entries(PLAIN).map(([id, [state, name, hours, attributes, words = '']]) => [id, { state, name, words, attributes, changed: new Date(began.getTime() - hours * HOUR).toISOString() }]))
  let changes = {}
  const GROCERIES = ['Arborio rice', 'Mushrooms', 'Parmesan', 'Oat milk', 'Lemons', 'Coffee beans', ...more(extra, (i) => `Something else ${i + 1}`)]
  let food = { meals: { meals: [] }, groceries: { items: GROCERIES.map((text, i) => ({ id: String(i), text, group: null, done: i === 0 })) } }

  const tell = () => { for (const read of [...readers]) read() }
  const set = (id, fields) => {
    things = { ...things, [id]: { ...things[id], thing: { ...things[id].thing, ...fields } } }
    changes = { ...changes, [id]: clock().toISOString() }
  }
  const change = (id, fields) => { set(id, fields); tell() }
  const norish = foodActions({ get: (name) => food[name], change: (name, fields) => { food = { ...food, [name]: { ...food[name], ...fields } }; tell() } }, clock)

  const dim = (id, level) => {
    for (const one of [id, ...things[id].thing.members ?? []]) set(one, { level: level && !things[one].thing.isDimmable ? 100 : level, isOn: level > 0 })
    for (const [group, { thing: { members } }] of Object.entries(things)) if (members?.includes(id)) { const most = Math.max(...members.map((one) => things[one].thing.level)); set(group, { level: most, isOn: most > 0 }) }
  }
  /** What a page can do with a thing. The value is right already. */
  const does = {
    switch: (id, isOn) => dim(id, isOn ? 100 : 0), dim,
    start: (id) => { set(id, { startedAt: clock().toISOString() }); for (const [lamp, level] of Object.entries(SCENES[id])) dim(lamp, level) },
    set: (id, target) => set(id, { target }), mode: (id, mode) => set(id, things[id].thing.kind === 'climate' ? { mode, target: MODES[mode] } : { mode, isOn: true }),
    on: (id) => set(id, { state: 'on' }), off: (id) => set(id, { state: 'off', ...(!things[id].thing.isTv && { title: null }) }),
    play: (id) => things[id].thing.isTv || set(id, { state: 'playing', title: things[id].thing.title ?? SONGS[0] }), pause: (id) => things[id].thing.isTv || set(id, { state: 'paused' }),
    next: (id) => set(id, { title: SONGS[(SONGS.indexOf(things[id].thing.title) + 1) % SONGS.length] }), volume: (id, volume) => set(id, { volume }), volume_up: () => {}, volume_down: () => {},
  }
  const act = (id, what, value) => {
    if (what === 'tick') return norish.set_grocery_done({ id: value.item, done: value.done })
    does[what](id, value)
    tell()
  }

  const meters = () => Object.fromEntries(Object.entries(METERS).map(([id, [name, at, words]]) => [id, { state: String(at(clock())), name, words, changed: clock().toISOString(), attributes: { device_class: 'power', unit_of_measurement: 'W' } }]))
  const sunTimes = () => {
    const at = (clockTime) => { const [now, [hours, minutes]] = [clock(), clockTime.split(':')]; const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes); return (today > now ? today : new Date(today.getTime() + 24 * HOUR)).toISOString() }
    return { 'sensor.sun_next_rising': { state: at('08:45'), name: 'Next sunrise', words: 'sun rise comes up', changed: at('00:00'), attributes: { device_class: 'timestamp' } }, 'sensor.sun_next_setting': { state: at('16:38'), name: 'Next sunset', words: 'sun set goes down', changed: at('00:00'), attributes: { device_class: 'timestamp' } } }
  }
  const texts = () => ({ ...plain, ...meters(), ...sunTimes() })
  const calendars = () => Object.entries(CALENDARS).map(([name, [who, all]]) => ({ id: `calendar.${name}`, who, events: eventsAt(all, clock()) }))

  /** Everything that a page can have as a thing, by its id. */
  const all = () => ({
    ...things,
    ...Object.fromEntries(Object.entries(texts()).filter(([id]) => domainOf(id) === 'sensor').map(([id, { state, name, words, attributes }]) =>
      [id, { from: 'ha', id, words, thing: { kind: 'sensor', label: name, area: null, floor: null, isThere: true, oldSince: null, state: Number.isFinite(Number(state)) ? Number(state) : state, unit: attributes.unit_of_measurement ?? null } }])),
    ...Object.fromEntries(calendars().map(({ id, who, events }) => [id, { from: 'ha', id, words: '', isHidden: HIDDEN.includes(id), thing: { kind: 'calendar', label: who, area: null, floor: null, isThere: true, oldSince: null, events } }])),
    'weather.home': { from: 'ha', id: 'weather.home', words: '', thing: { kind: 'weather', label: 'Weather', area: null, floor: null, isThere: true, oldSince: null, ...weatherNow(clock()) } },
    groceries: { from: 'norish', id: 'groceries', words: 'shopping list', thing: { kind: 'list', label: 'Groceries', area: null, floor: null, isThere: true, oldSince: null, items: food.groceries.items.map(({ id, text, group, done }) => ({ id, text, group, done })) } },
    meals: { from: 'norish', id: 'meals', words: 'dinner', thing: { kind: 'meals', label: 'Meals', area: null, floor: null, isThere: true, oldSince: null, meals: food.meals.meals } },
  })
  /** The same as Home Assistant has it, with what no page can have as a thing. */
  const entities = () => [
    ...Object.entries(things).filter(([, { thing }]) => DOMAINS[thing.kind]).map(([id, { thing, words }]) => ({ words, entity_id: id, state: stateOf(thing), attributes: { friendly_name: thing.label, ...attributesOf(thing) }, last_changed: changes[id] ?? new Date(began.getTime() - 3 * HOUR).toISOString(), area: thing.area })),
    ...Object.entries(texts()).map(([id, { state, name, words, attributes, changed }]) => ({ words, entity_id: id, state, attributes: { friendly_name: name, ...attributes }, last_changed: changed, area: null })),
    ...calendars().map(({ id, who, events }) => ({ words: '', entity_id: id, state: within(events, clock(), new Date(clock().getTime() + 1)).length ? 'on' : 'off', attributes: { friendly_name: who }, last_changed: began.toISOString(), area: null })),
    { words: '', entity_id: 'weather.home', state: weatherNow(clock()).state, attributes: { friendly_name: 'Weather', temperature: 4, temperature_unit: '°C' }, last_changed: began.toISOString(), area: null },
    { words: 'shopping list', entity_id: 'todo.groceries', state: String(food.groceries.items.filter(({ done }) => !done).length), attributes: { friendly_name: 'Groceries' }, last_changed: began.toISOString(), area: null },
  ]

  const spanOf = ({ start, end }, days) => { const now = clock(); const from = momentOf(start, new Date(now.getFullYear(), now.getMonth(), now.getDate())); return [from, momentOf(end, new Date(from.getFullYear(), from.getMonth(), from.getDate() + days))] }
  const events = (input) => {
    const span = spanOf(input, 7)
    const found = calendars().flatMap(({ who, events }) => within(events, ...span).map((one) => ({ ...one, who })))
    return { events: within(found, ...span).map((one) => ({ title: one.title, who: one.who, start: isWhole(one) ? one.start : localOf(new Date(one.start)), end: isWhole(one) ? one.end : localOf(new Date(one.end)), isAllDay: isWhole(one), place: one.place })), late: [] }
  }
  const calendar = (input) => Object.fromEntries(calendars().filter(({ id }) => !list(input.ids).length || list(input.ids).includes(id)).map(({ id, events }) =>
    [id, within(events, ...spanOf(input, 7)).map(({ title, start, end, place }) => ({ summary: title, start: start.length === 10 ? start : localOf(new Date(start)), end: end.length === 10 ? end : localOf(new Date(end)), description: '', location: place }))]))
  const history = ({ ids, start, end }) => {
    const [from, to] = [momentOf(start, new Date(clock().getTime() - 24 * HOUR)), new Date(Math.min(momentOf(end, clock()), clock()))]
    const moments = Array.from({ length: Math.max(0, Math.floor((to - from) / (HOUR / 6)) + 1) }, (_, i) => new Date(from.getTime() + i * HOUR / 6))
    return Object.fromEntries(list(ids).flatMap((id) => {
      const [meter, one] = [own(METERS, id)?.[1], entities().find(({ entity_id: other }) => other === id)]
      if (meter) return [[id, moments.map((at) => ({ state: String(meter(at)), last_changed: at.toISOString() }))]]
      return one ? [[id, [{ state: one.state, last_changed: from.toISOString() }]]] : []
    }))
  }
  const askService = ({ domain, service, target, data }) => {
    const ids = [...list(Object(target).entity_id), ...list(Object(data).entity_id)]
    const each = (answer) => Object.fromEntries(ids.map((id) => [id, answer(id)]))
    if (`${domain}.${service}` === 'weather.get_forecasts') return each(() => ({ forecast: weatherNow(clock())[Object(data).type === 'hourly' ? 'hourly' : 'daily'] }))
    if (`${domain}.${service}` === 'todo.get_items') return each(() => ({ items: food.groceries.items.map(({ id, text, done }) => ({ uid: id, summary: text, status: done ? 'completed' : 'needs_action' })) }))
    if (`${domain}.${service}` === 'calendar.get_events') { const found = calendar({ ids, start: Object(data).start_date_time, end: Object(data).end_date_time }); return each((id) => ({ events: found[id] ?? [] })) }
    return null
  }
  /** What a service does here. One that does nothing here still succeeds, as at home. */
  const SERVICES = {
    light: { turn_on: (id, data) => dim(id, levelIn(data)), turn_off: (id) => dim(id, 0), toggle: (id) => dim(id, things[id].thing.isOn ? 0 : 100) }, scene: { turn_on: does.start },
    cover: { open_cover: (id) => set(id, { state: 'open', position: 100 }), close_cover: (id) => set(id, { state: 'closed', position: 0 }), set_cover_position: (id, { position }) => set(id, { state: position > 0 ? 'open' : 'closed', position }) },
    climate: { set_temperature: (id, { temperature }) => temperature !== undefined && set(id, { target: temperature }), set_hvac_mode: (id, { hvac_mode: mode }) => (mode === 'auto' ? does.mode(id, 'auto') : set(id, { state: mode, mode: null })), set_preset_mode: (id, { preset_mode: mode }) => own(MODES, mode) && does.mode(id, mode), turn_off: (id) => set(id, { state: 'off' }) },
    fan: { set_preset_mode: (id, { preset_mode: mode }) => does.mode(id, mode), turn_on: (id) => set(id, { isOn: true }), turn_off: (id) => set(id, { isOn: false }) },
    media_player: { turn_on: does.on, turn_off: does.off, media_play: does.play, media_pause: does.pause, media_next_track: does.next, media_play_pause: (id) => does[things[id].thing.state === 'playing' ? 'pause' : 'play'](id), volume_set: (id, { volume_level: volume }) => set(id, { volume: Math.round(volume * 100) }) },
  }
  const callService = ({ domain, service, target, data }) => {
    const wish = { ...Object(data), ...Object(target) }
    const rooms = list(wish.area_id).map((area) => String(area).toLowerCase())
    const isMeant = (id) => domain === 'homeassistant' || domainOf(id) === domain
    const ids = [...list(wish.entity_id).flatMap((id) => (id === 'all' ? Object.keys(things) : id)), ...Object.keys(things).filter((id) => rooms.includes(things[id].thing.area?.toLowerCase().replaceAll(' ', '_')))].filter(isMeant)
    for (const id of ids) {
      if (own(things, id)) own(own(SERVICES, domainOf(id)), service)?.(id, wish)
      else if (own(plain, id) && ['turn_on', 'turn_off', 'toggle'].includes(service)) plain = { ...plain, [id]: { ...plain[id], state: service === 'toggle' ? (plain[id].state === 'on' ? 'off' : 'on') : service.slice(5), changed: clock().toISOString() } }
    }
    if (domain === 'todo' && service === 'add_item') norish.add_grocery({ name: wish.item })
    if (domain === 'todo' && service === 'update_item') for (const { id, text } of food.groceries.items) if ([id, text].includes(wish.item) && wish.status) norish.set_grocery_done({ id, done: wish.status === 'completed' })
    tell()
    return null
  }

  const states = ({ ids, area, kind }) => entities().filter(({ entity_id: id, area: own }) => (!list(ids).length || list(ids).includes(id)) && (area === undefined || own?.toLowerCase() === String(area).toLowerCase()) && (kind === undefined || domainOf(id) === kind)).map(({ words, ...one }) => one)
  return {
    all, entities, act, change,
    /** Calls `read` after each change. Gives a function that ends it. */
    listen: (read) => { readers.add(read); return () => { readers.delete(read) } },
    recipe: recipeFor, plate: plateFor,
    apps: {
      ha: { states, calendar, history, list_events: events, energy_history: (input) => energyHistory(input, clock()), call_service: callService, ask_service: askService },
      norish, calendar: { list_events: events },
    },
  }
}
