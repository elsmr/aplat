import { ageOf, batteryOf, clockOf, dateOf, homeOf, isClose, isGroup, levelAt, levelOfAll, levelsFor, messageOf, stepsOf, withWishes } from './things.js'
import { icon as drawIcon } from './icons.js'
import './cat/cat.js'

const { home: source = window.home, samples: earlier = [] } = new URLSearchParams(location.search).has('demo') ? await import('./demo.js') : {}
/** The one app to show and nothing else, for a screen that keeps it. */
const asked = new URLSearchParams(location.search).get('page')

const LEAVING = 60_000
/** Something needs a moment to tell what it did. Until then the page shows what was asked. */
const SETTLE = 1000
/** A lamp that brightens slowly says every level on the way. One that never says what was asked shows after this what it has. */
const LAMP_SETTLES = 6000
/** Between two orders to the lamps while a finger moves. More would be refused in a room with many lamps, and the last order is the one that counts. */
const SEND_EVERY = 300
/** After a finger lifts, for as long as it can still turn out to be one of a gesture. */
const SURE_AFTER = 60
/** For a lamp that nobody saw on before. */
const USUAL_LEVEL = 70
const RETRY = 60_000
const PROBLEM_STAYS = 10_000
/** A first finger that turns out to be a gesture within this time did not mean the slider. */
const LATE = 500

let things = {}
/** What was asked and is not there yet: `{ value }` by the name of a light, or by "list item". */
let wishes = {}
/** What each lamp had when it was last on. */
let lastLevels = {}
let samples = earlier
/** The messages for this screen, the newest first. */
let mail = []
/** What this screen runs on, null while nobody knows. */
let battery = null
/** Recipes by id, null while one is on its way. */
let recipes = {}
let home = homeOf({}, new Date())
let state = {
  isQuick: false, slide: 0, tv: null, problem: null,
  /** Pages on top of the dashboard, the last one is shown. A page is a name, or a name and what it is about: `Room:kitchen`. */
  stack: [],
  step: 0, timerEnd: null,
  /** `end` is when everything goes off, `before` the lamps as they were then. */
  leaving: null,
  /** Which part of the groceries is shown, and what was already in the basket when the page opened. That goes last. */
  part: 0, bought: [],
}

const SAFE = Symbol('safe')
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const textOf = (value) => (Array.isArray(value) ? value.map(textOf).join('') : value === false || value == null ? '' : value[SAFE] ?? String(value).replace(/[&<>"]/g, (one) => ESCAPES[one]))
/** Texts of the home come from anywhere, so everything is escaped except what this made itself. */
const html = (parts, ...values) => ({ [SAFE]: String.raw({ raw: parts }, ...values.map(textOf)) })
const icon = (name, size) => ({ [SAFE]: drawIcon(name, size) })

const plural = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`
const countdown = (end) => { const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }
/** These tell a screen without its server how to go on: what counts, and what is over at the end of the day. */
const ticking = (end, text) => html`<span data-live="countdown" data-end="${new Date(end).toISOString()}">${text}</span>`
const today = () => { const now = new Date(); return html`data-until="${new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString()}"` }
const between = (low, x, high) => Math.min(high, Math.max(low, x))
const hourOf = (at) => at.getHours() + at.getMinutes() / 60
const old = (oldSince, text = '') => { const age = ageOf(oldSince, new Date()); return age && html`<span class="old ${text && 'after'}">${icon('history', 40)}${age}</span>` }
/** A text, and since when it is old if it is. */
const aged = (text, oldSince) => html`${text}${old(oldSince, text)}`

const lampsOn = (lamps = home.lamps) => lamps.filter((lamp) => lamp.level > 0 && !isGroup(lamp)).length
const lampsStatus = () => (lampsOn() ? `${plural(lampsOn(), 'lamp')} on` : 'Lights off')
const isGone = () => state.leaving?.before != null
const isTimeUp = () => state.timerEnd !== null && state.timerEnd <= Date.now()
const timerText = () => (isTimeUp() ? 'Time is up' : ticking(state.timerEnd, countdown(state.timerEnd)))
const recipe = () => recipes[home.meals?.tonight?.recipe] ?? null
const isChristmas = () => { const now = new Date(); return now.getMonth() === 11 && [24, 25, 26].includes(now.getDate()) }

/** The first thing that is true decides what the cat does. */
const mood = () => [
  [state.leaving && !isGone(), 'leave'], [isGone() || home.part === 'Night', 'sleep'], [home.part === 'Cooking' && home.meals?.tonight, 'cook'], [home.part === 'Morning', 'stretch'],
  [home.outside?.isWet, 'rain-2'], [home.outside && home.outside.degrees !== null && home.outside.degrees <= 0, 'cold'], [home.outside?.isSunny, 'sun'],
  [home.part === 'Evening', 'wash'], [isChristmas(), 'party'], [true, 'rest-2'],
].find(([isTrue]) => isTrue)[1]
const cat = (pose) => html`<house-cat class="cat" pose="${pose}" still></house-cat>`

/** Home, and the apps when there are any. */
const apps = () => [
  home.rooms.length && ['Rooms', 'lamp', lampsStatus(), home.rooms.map(({ oldSince }) => oldSince).filter(Boolean).toSorted()[0]],
  home.days && ['Days', 'calendar-days', home.calendar ? home.next ?? 'Nothing more today' : home.outside?.outlook, home.calendar?.oldSince],
  (home.groceries || home.meals) && ['Food', 'utensils', home.meals?.tonight?.title ?? (home.groceries ? toBuy() : 'Nothing planned'), home.meals?.oldSince ?? home.groceries?.oldSince],
  home.tvs.length && ['Watch', 'popcorn', shownTv().isOn ? `${shownTv().title ?? shownTv().label} is on` : 'Nothing is on', shownTv().oldSince],
  home.energy && ['Energy', 'zap', home.energy.sun ? `${home.energy.sun} W from the sun` : home.energy.use !== null ? `${home.energy.use} W in use` : '', home.energy.oldSince],
].filter(Boolean)
const slides = () => ['Home', ...(apps().length ? ['Apps'] : [])]
const isOpenable = (page) => {
  const [name, about] = page.split(':')
  return name === 'Room' ? home.rooms.some(({ id }) => id === about) : name === 'Recipe' ? recipe() !== null : apps().some(([app]) => app === name)
}
const page = () => state.stack.at(-1) ?? slides()[state.slide]
const room = () => home.rooms.find(({ id }) => id === page().split(':')[1])

const toBuy = () => (home.groceries.left ? `${plural(home.groceries.left, 'thing')} to buy` : 'Nothing to buy')
const shownTv = () => home.tvs.find(({ name }) => name === state.tv) ?? home.tvs.find(({ isOn }) => isOn) ?? home.tvs[0]

const line = (figure) => html`<div class="line">${figure}</div>`
const note = ([sign, text, key, value, end, oldSince]) => html`<button class="note" data-${key}="${value}">${icon(sign)}<span>${text}</span>${end && icon(end)}${old(oldSince)}</button>`
const letter = ({ id, title, when, canOpen }) => {
  const about = html`${icon('bell')}<span>${title}<small>${when}</small></span>`
  return html`<div class="message">${canOpen ? html`<button data-letter="${id}">${about}${icon('chevron-right')}</button>` : html`<div>${about}</div>`}<button data-seen="${id}">Seen</button></div>`
}
/** What wants attention on any page, the most important first: most pages have a place for one. */
const messages = () => {
  const newest = messageOf(mail, new Date())
  return [
    state.problem && ['circle-alert', note(['circle-alert', state.problem.text, 'problem', 'off', 'check'])],
    isTimeUp() && ['time-up', note(['timer', 'Time is up', 'timer', 'off', 'check'])],
    newest && ['message', letter(newest)],
    state.timerEnd !== null && !isTimeUp() && ['timer', note(['timer', html`${ticking(state.timerEnd, Math.ceil((state.timerEnd - Date.now()) / 60_000))} min left`, 'open', 'Food'])],
  ].filter(Boolean)
}
const notes = () => {
  const dinner = home.meals?.tonight
  const usual = [
    ...home.today.map((title) => ['calendar-days', title, 'open', 'Days', null, home.calendar.oldSince]),
    home.part === 'Morning' && home.outside?.outlook.startsWith('Rain from') && ['umbrella', 'Take an umbrella', 'open', 'Days', null, home.outside.oldSince],
    dinner && home.part !== 'Night' && (home.focus.isDinner ? recipe() && ['utensils', 'Open the recipe', 'open', 'Recipe'] : ['utensils', dinner.title, 'open', recipe() ? 'Recipe' : 'Food', null, home.meals.oldSince]),
    home.groceries && home.part !== 'Night' && ['shopping-basket', toBuy(), 'open', 'Food', null, home.groceries.oldSince],
  ].filter(Boolean)
  return html`<div class="notes" ${today()}>${[...messages().map(([, drawn]) => drawn), ...usual.map(note)].slice(0, 3)}</div>`
}

const moods = (more) => home.moods.length > 0 && html`<div class="segments moods">${home.moods.map(({ name, icon: sign }) => html`<button data-mood="${name}" aria-pressed="${home.mood === name}">${icon(sign)}${name}</button>`)}${more}</div>`
/** The same row at the bottom of every dashboard. Without lamps it has nothing to do. */
const dock = () => html`${home.lamps.length > 0 && html`<footer>${moods(!state.isQuick && html`<button data-quick="open">${icon('sliders-horizontal')}Adjust</button>`)}
  <button data-leave="start" aria-pressed="${state.leaving !== null}">${icon('log-out')}Leaving</button></footer>`}
  ${!state.isQuick && slides().length > 1 && html`<div class="dots">${slides().map((name, i) => html`<button data-slide-to="${i}" aria-label="${name}" aria-pressed="${i === state.slide}"><i></i></button>`)}</div>`}`

/** In quick settings in words. */
const power = (inWords) => {
  const now = batteryOf(battery)
  return now && html`<span class="power ${now.isLow && 'low'}">${icon(now.sign, 72)}${inWords ? now.words : now.level}</span>`
}

/** The one thing that gets the large place on Home. */
const focus = () => {
  const { when, what, then } = home.focus
  if (isGone()) return { when: '', what: 'See you later', then: lampsOn() ? `${plural(lampsOn(), 'lamp')} still on` : 'All lamps are off', actions: [['I am back', 'leave', 'stop', true]] }
  if (state.leaving) return { when: '', what: html`Leaving in ${ticking(state.leaving.end, countdown(state.leaving.end))}`, then: lampsOn() ? `${plural(lampsOn(), 'lamp')} will go off` : 'All lamps are off', actions: [['Leave now', 'leave', 'now', true], ['Stay', 'leave', 'stop']] }
  if (home.part === 'Night' && lampsOn(home.ground) && home.mood !== 'Bed') {
    const toBed = home.moods.some(({ name }) => name === 'Bed') && ['To bed', 'mood', 'Bed', true]
    return { when, what, then: `${plural(lampsOn(home.ground), 'lamp')} still on${home.ground.length < home.lamps.length ? ' downstairs' : ''}`, actions: [toBed, ['All off', 'mood', 'Off', !toBed]].filter(Boolean) }
  }
  const light = home.moods.find(({ name }) => name === (home.part === 'Cooking' ? 'Cooking' : 'Dining'))
  if (home.part !== 'Night' && home.isDark && light && !lampsOn(home.ground)) return { when: '', what: 'It is dark', then: when ? `${what} ${when === 'Tonight' ? 'tonight' : when === 'Now' ? 'now' : `at ${when}`}` : '', actions: [['Lights on', 'mood', light.name, true]], oldSince: home.focus.oldSince }
  return { ...home.focus, actions: [] }
}
const button = ([text, key, value, isMain]) => html`<button class="${isMain ? 'main' : 'plain'}" data-${key}="${value}">${text}</button>`

const rainBars = (hours, width, height) => html`<svg class="bars" width="${width}" height="${height + 60}" role="img" aria-label="Rain per hour">${hours.map(({ hour, amount }, i) => {
  const step = width / hours.length; const tall = Math.max(4, amount / Math.max(4, ...hours.map((one) => one.amount)) * height)
  return html`<rect x="${i * step}" y="${height - tall}" width="${step - 8}" height="${tall}" rx="${tall > 20 ? 6 : 0}"/>${i % 2 === 0 && html`<text x="${i * step + step / 2 - 4}" y="${height + 50}">${hour}</text>`}`
})}</svg>`

const sky = ({ sign, high, low }) => html`<p class="sky">${sign && icon(sign, 92)}${high !== null && html`<b>${Math.round(high)}°</b>`}${low !== null && html`<span>${Math.round(low)}°</span>`}</p>`
/** The cat sits under the last day, so there is less place. */
const MOST_EVENTS = [4, 4, 4, 1]
const daySection = ({ name, sky: forecast, events }, i) => {
  const shown = events.length > MOST_EVENTS[i] ? events.slice(0, Math.max(1, MOST_EVENTS[i] - 1)) : events
  return html`<section><h2 ${i === 0 && today()}>${name}</h2>${forecast && sky(forecast)}
    <ol>${shown.map(([time, what]) => html`<li><time>${time}</time>${what}</li>`)}</ol>${shown.length < events.length && html`<p class="more">${events.length - shown.length} more</p>`}${i === 0 && old(home.calendar?.oldSince)}</section>`
}

const PLACES = 6
const groceries = () => {
  const { items, canChange, oldSince } = home.groceries
  const sorted = [...items.filter(({ id }) => !state.bought.includes(id)), ...items.filter(({ id }) => state.bought.includes(id))]
  const places = PLACES - (oldSince ? 1 : 0)
  const most = sorted.length > places ? places - 1 : places
  const parts = Math.max(1, Math.ceil(sorted.length / most))
  const first = state.part % parts * most
  return html`<ul class="ticks">${sorted.slice(first, first + most).map(({ id, text, done }) => (canChange
    ? html`<li><button data-tick="${id}" aria-pressed="${done}"><i>${done && icon('check', 48)}</i><span>${text}</span></button></li>`
    : html`<li><p aria-pressed="${done}"><span>${text}</span></p></li>`))}${parts > 1 && html`<li><button data-part="${(state.part + 1) % parts}">${icon('chevron-right', 60)}<span>${sorted.length - most} more</span></button></li>`}${oldSince && html`<li><p>${old(oldSince)}</p></li>`}</ul>`
}
const tonight = () => {
  if (!home.meals) return html`<h1>${toBuy()}</h1>`
  const { tonight: dinner, oldSince } = home.meals
  const about = dinner && [recipe()?.minutes && `${recipe().minutes} minutes`, dinner.people && `for ${dinner.people}`].filter(Boolean).join(', ')
  return html`<p>Tonight</p><h1>${dinner?.title ?? 'Nothing planned'}</h1><p>${aged(about, oldSince)}</p>${recipe()?.steps.length > 0 && html`<button class="plain" data-open="Recipe">${state.step ? 'Continue cooking' : 'Start cooking'}</button>`}`
}

const views = {
  Home: () => { const { when, what, then, actions, oldSince } = focus(); const now = new Date(); return html`
    <header><div><p class="time" data-live="clock">${clockOf(now)}</p><p ${today()}>${dateOf(now)}</p></div>
      ${home.outside && html`<div class="outside"><p>${home.outside.sign && icon(home.outside.sign, 132)}${home.outside.degrees !== null && html`<b>${home.outside.degrees}°</b>`}</p><p>${home.outside.outlook}</p>${old(home.outside.oldSince)}</div>`}</header>
    <section class="focus" ${today()}><p>${when}</p><h1>${what}</h1><p>${aged(then, oldSince)}</p>${actions.length > 0 && html`<div>${actions.map(button)}</div>`}</section>
    ${line(cat(mood()))}${notes()}${power()}` },

  Apps: () => html`<div class="apps">${apps().map(([name, sign, status, oldSince]) => html`<button data-open="${name}">${icon(sign, 112)}<b>${name}</b><span>${status}</span>${old(oldSince)}</button>`)}</div>`,

  Rooms: () => html`<ul class="rows ${home.rooms.length > 4 && 'many'}">${home.rooms.map(({ id, name, status, oldSince }) => html`<li><button data-open="Room:${id}"><b>${name}</b><span>${aged(status, oldSince)}</span>${icon('chevron-right')}</button></li>`)}</ul>${moods()}`,

  Room: () => html`<ul class="devices">${room().lights.map(({ name, label, level, isDimmable, isThere, canChange, oldSince }) => html`<li>${canChange
    ? lamp(name, label, level, isDimmable) : reading('lamp', label, isThere ? (level ? `${level}%` : 'Off') : 'Away', oldSince)}</li>`)}${room().devices.map(({ sign, label, text, oldSince }) => html`<li>${reading(sign, label, text, oldSince)}</li>`)}</ul>`,

  Recipe: () => { const { steps } = recipe(); const { title, text, minutes } = steps[state.step]; return html`<section class="step"><p>Step ${state.step + 1} of ${steps.length}</p>${title && html`<h1>${title}</h1>`}<p>${text}</p>
      ${(minutes > 0 || state.timerEnd !== null) && html`<div>${state.timerEnd === null ? html`<button class="plain" data-timer="${minutes}">${icon('timer')}Start ${minutes} min</button>` : html`<button class="main" data-timer="off">${icon('timer')}${timerText()}</button>`}</div>`}</section>
    ${line(cat('cook'))}<div class="segments steps">${state.step > 0 && html`<button data-step="-1">${icon('chevron-left')}Before</button>`}${state.step === steps.length - 1 ? html`<button data-step="done">${icon('check')}Done</button>` : html`<button data-step="1">Next step${icon('chevron-right')}</button>`}</div>` },

  Days: () => html`<div class="calendar">${home.days.map(daySection)}</div>
    ${line(cat('rain-2'))}${home.rain && html`<section class="hourly"><div><h2>Rain</h2><p>${home.rain.text}</p>${old(home.rain.oldSince)}</div>${rainBars(home.rain.hours, 1180, 170)}</section>`}`,

  Food: () => html`<header><div class="tonight" ${today()}>${tonight()}</div>
      ${home.meals && html`<ol class="week">${home.meals.week.map(([day, dish]) => html`<li><time>${day}</time><span>${dish}</span></li>`)}</ol>`}</header>
    ${line(cat('cook'))}${home.groceries && groceries()}
    <div class="segments timers"><b>${icon('timer')}${state.timerEnd !== null && timerText()}</b>${state.timerEnd === null ? [5, 10, 20, 45].map((m) => html`<button data-timer="${m}">${m} min</button>`) : html`<button data-timer="off">Stop</button>`}</div>`,

  Watch: () => { const tv = shownTv(); return html`<section class="focus"><p>${aged(tv.isOn ? `${tv.isPaused ? 'Paused' : 'Playing'} on ${tv.label} TV` : '', tv.oldSince)}</p><h1>${tv.isOn ? tv.title ?? 'Something without a name' : 'Nothing is on'}</h1></section>${line(cat('rest-2'))}
    ${home.tvs.length > 1 && html`<div class="cast"><div class="segments">${home.tvs.map(({ name, label }) => html`<button data-tv="${name}" aria-pressed="${name === tv.name}">${icon('tv')}${label}</button>`)}</div></div>`}` },

  Energy: () => { const { sun, use, periods, oldSince } = home.energy; const isMade = sun > 0
    const about = isMade ? [use !== null && `The house uses ${use} W`, use !== null && sun > use && `${sun - use} W goes to the grid`] : [sun === 0 && 'From the grid']
    return html`
    <header><div class="tonight"><p>${isMade ? 'From the sun, now' : sun === 0 && 'No sun now'}</p><h1>${isMade ? `${sun} W` : use !== null && `${use} W in use`}</h1><p>${aged(about.filter(Boolean).join(', '), oldSince)}</p></div></header>
    ${(sun !== null || use !== null) && html`${chart()}<div class="hours">${[0, 6, 12, 18].map((h) => html`<span style="left:${h / 24 * 100}%">${h}</span>`)}</div>`}${line(hourOf(new Date()) < 17 && cat('sun'))}
    <dl>${periods.map(({ name, lines, oldSince: since }) => html`<div><dt>${name}</dt>${lines.map((text) => html`<dd>${text}</dd>`)}${old(since)}</div>`)}</dl>` },
}

/** A smaller screen than the page was made for has no touch and gets a new picture only now and then. */
const isOnlyRead = () => innerWidth < 1872 || innerHeight < 1404
/** In letters, of what there is to buy. */
const MOST_TO_BUY = 24
const shopping = () => {
  const names = home.groceries.items.filter(({ done }) => !done).map(({ text }) => text)
  const shown = names.filter((_, i) => names.slice(0, i + 1).join(', ').length <= MOST_TO_BUY)
  if (!shown.length) return toBuy()
  return `${shown.join(', ')}${shown.length < names.length ? ` and ${names.length - shown.length} more` : ''}`
}
/** The most important first: what does not fit on the screen is left out. */
const facts = () => {
  const { focus: { what, isDinner }, calendar, days, meals, groceries: list } = home
  const newest = messageOf(mail, new Date())
  const planned = (calendar ? days : []).flatMap(({ name, events }, i) => events.map(([time, title]) => ({ title, name, isToday: i === 0, isWhole: time === 'All day', time })))
  const events = planned.filter(({ title }, i) => title !== what && planned.findIndex((other) => other.title === title) === i)
    .map(({ title, name, isToday, isWhole, time }) => (isToday ? [isWhole ? name : time, title] : [name.slice(0, 3), isWhole ? title : `${time} ${title}`]))
  return [
    newest && [icon('bell'), [newest.title, newest.text].filter(Boolean).join(': ')],
    meals?.tonight && !isDinner && home.part !== 'Night' && [icon('utensils'), meals.tonight.title, meals.oldSince],
    list?.left > 0 && [icon('shopping-basket'), shopping(), list.oldSince],
    ...events.slice(0, 3),
  ].filter(Boolean)
}
/** Everything on one page without buttons, with the day in the place of the time. */
const onlyRead = () => {
  const { focus: { when, what, oldSince }, outside } = home
  const [day, ...date] = dateOf(new Date()).split(' ')
  return html`<div class="read"><header><div><p class="day">${day}</p><p>${date.join(' ')}${power()}</p></div>
    ${outside && html`<div class="weather"><p>${outside.sign && icon(outside.sign)}${outside.degrees !== null && html`<b>${outside.degrees}°</b>`}</p><p>${outside.outlook}</p>${old(outside.oldSince)}</div>`}</header>
    <section><p>${when}</p><h1>${what}</h1>${old(oldSince)}</section>${line(cat(mood()))}
    <ul>${facts().map(([sign, text, since]) => html`<li><b>${sign}</b><span>${text}</span>${old(since)}</li>`)}</ul></div>`
}

/** Without a level that can be chosen it has only the switch. */
const lamp = (target, label, level, isDimmable) => html`<button class="switch" role="switch" aria-checked="${level > 0}" aria-label="${label}" data-lamp="${target}"><i></i></button><b>${label}</b>
  ${isDimmable ? html`<div class="slide" data-slide="${target}" role="slider" tabindex="0" aria-label="${label} brightness" aria-valuenow="${level}" aria-valuemin="0" aria-valuemax="100" style="--level:${level}%"><div class="track"><i></i></div></div><output>${level ? `${level}%` : 'Off'}</output>` : html`<output>${level ? 'On' : 'Off'}</output>`}`
const reading = (sign, label, text, oldSince) => html`${icon(sign, 64)}<b>${label}</b><p>${aged(text, oldSince)}</p>`

/** The first rooms, and the way to the others. Covers the page whole: a page cut in two looks broken on e-ink. */
const quick = () => {
  const rooms = home.rooms.map(({ id, name, lights }) => ({ id, name, lamps: lights.filter(({ canChange }) => canChange) })).filter(({ lamps }) => lamps.length)
  return html`<section class="quick" role="dialog" aria-label="Quick settings"><ul class="devices">${rooms.slice(0, 3).map(({ id, name, lamps }) => html`<li>${lamp(id, name, levelOfAll(lamps), lamps.some(({ isDimmable }) => isDimmable))}</li>`)}</ul>
  <div class="choices"><button class="plain" data-open="Rooms">${icon('lamp')}All rooms</button><button class="plain" data-quick="close">${icon('check')}Done</button></div>${dock()}${power(true)}</section>`
}

/** The day so far, as far as the page was open. */
const chart = () => {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const { sun, use: used, oldSince } = home.energy
  const all = [...samples, ...(oldSince ? [] : [{ at: now.getTime(), sun, use: used }])].filter(({ at }) => at >= start).map((one) => ({ ...one, hour: (one.at - start) / 3_600_000 }))
  /** A hole in what we know stays a hole. */
  const runs = all.reduce((made, one) => (made.length && one.hour - made.at(-1).at(-1).hour < 0.25 ? [...made.slice(0, -1), [...made.at(-1), one]] : [...made, [one]]), [])
  const most = Math.max(1200, ...all.flatMap(({ sun, use }) => [sun, use]))
  const [x, y] = [(hour) => (hour / 24 * 1648).toFixed(1), (watts) => (330 - watts / most * 320).toFixed(1)]
  const path = (key) => (run) => run.filter((one) => one[key] !== null).map((one, i) => `${i ? 'L' : 'M'}${x(one.hour)} ${y(one[key])}`).join('')
  const made = runs.filter((run) => run.some(({ sun }) => sun > 0)).map((run) => run.filter(({ sun }, i) => sun > 0 || run[i + 1]?.sun > 0 || run[i - 1]?.sun > 0))
  const use = runs.map(path('use')).join('')
  return html`<svg class="chart" viewBox="0 0 1648 332" role="img" aria-label="Sun and use today"><pattern id="sunny" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M0 9L9 0" stroke="#000" stroke-width="2.6"/></pattern>
    ${made.map((run) => html`<path d="${path('sun')(run)}L${x(run.at(-1).hour)} 330L${x(run[0].hour)} 330Z" fill="url(#sunny)"/><path d="${path('sun')(run)}" fill="none" stroke="#000" stroke-width="4"/>`)}
    <path d="${use}" fill="none" stroke="#fff" stroke-width="16"/><path d="${use}" fill="none" stroke="#000" stroke-width="6" stroke-linejoin="round"/>
    ${!oldSince && used !== null && html`<circle cx="${x(all.at(-1).hour)}" cy="${y(used)}" r="13" stroke="#fff" stroke-width="6"/>`}</svg>`
}

const screen = document.querySelector('#screen')
let shown = ''
let held = null
let isPressed = false

/** Draws only what differs, and never while a finger is on a button: a button that is replaced is not clicked. */
const draw = () => {
  if (isPressed && held === null) return
  home = homeOf(withWishes(things, wishes), new Date())
  state = { ...state, stack: (asked ? [asked] : state.stack).filter(isOpenable), slide: Math.min(state.slide, slides().length - 1), isQuick: state.isQuick && home.lamps.length > 0, step: Math.min(state.step, (recipe()?.steps.length ?? Infinity) - 1) }
  const [name] = page().split(':')
  const message = messages().find(([about]) => !['timer', 'time-up'].includes(about) || !['Food', 'Recipe'].includes(name))?.[1]
  const frame = state.stack.length
    ? html`<header class="bar"><button data-back>${icon('arrow-left', 64)}Back</button><h2>${name === 'Recipe' ? home.meals.tonight.title : name === 'Room' ? room().name : name}</h2>${message}</header>`
    : html`${dock()}${name !== 'Home' && message}`
  const kind = state.isQuick ? 'on-quick dashboard' : `on-${name.toLowerCase()} ${state.stack.length ? 'stacked' : 'dashboard'}`
  const next = textOf(isOnlyRead() ? onlyRead() : html`<div class="${kind}">${state.isQuick ? html`${quick()}${message}` : html`<div class="page">${views[name]()}</div>${frame}`}</div>`)
  if (next !== shown) screen.innerHTML = next
  shown = next
}
const set = (change) => { state = { ...state, ...change }; draw() }
const failed = (text) => set({ problem: { text, end: Date.now() + PROBLEM_STAYS } })

/** Shows it at once and asks for it. Resolves with false when it failed and nothing newer was asked. */
const wish = async (key, value, ask, settle = SETTLE) => {
  const made = { value }
  const drop = () => { if (wishes[key] === made) wishes = Object.fromEntries(Object.entries(wishes).filter(([other]) => other !== key)) }
  wishes = { ...wishes, [key]: made }
  try {
    await ask()
    made.isDone = true
    setTimeout(() => { drop(); draw() }, settle)
    return true
  } catch {
    const isNewest = wishes[key] === made
    drop()
    return !isNewest
  }
}
/** Takes levels by the name of the lamp. `isSure` asks also for what the lamp has already, as far as we know. */
const dim = async (levels, isSure = false) => {
  const changed = home.lamps.filter(({ name, level }) => name in levels && (isSure || levels[name] !== level))
  const asked = changed.map(({ name }) => wish(name, levels[name], () => source.act(name, 'dim', levels[name]), LAMP_SETTLES))
  draw()
  const refused = (await Promise.all(asked)).flatMap((isRight, i) => (isRight ? [] : [changed[i].label]))
  if (refused.length) failed(`${refused.length > 1 ? plural(refused.length, 'lamp') : refused[0]} did not change`)
}
const tick = async (id) => {
  const { text, done } = home.groceries.items.find((item) => item.id === id)
  const asked = wish(`groceries ${id}`, !done, () => source.act('groceries', 'tick', { item: id, done: !done }))
  draw()
  if (!await asked) failed(`${text} did not change`)
}
/** `target` is the name of a lamp, or a room for all its lamps. */
const lampsOf = (target) => home.lamps.filter(({ name }) => name === target || name.split('.')[0] === target)
const isOneLamp = (target) => home.lamps.some(({ name }) => name === target)
const levelsAt = (target, level) => (isOneLamp(target) ? { [target]: level } : levelsFor(lampsOf(target), level))
/** Of a group only when it is asked for by name: its level is the middle of its lamps, and would make them all the same. */
const levelsNow = (target) => Object.fromEntries(home.lamps.filter((lamp) => (target && isOneLamp(target) ? lamp.name === target : !isGroup(lamp) && (!target || lampsOf(target).includes(lamp)))).map(({ name, level }) => [name, level]))
const levelOf = (target) => (isOneLamp(target) ? lampsOf(target)[0].level : levelOfAll(lampsOf(target)))
/** All off, or each as it was when it was last on. */
const turnOver = (target) => dim(levelOf(target) ? levelsAt(target, 0) : Object.fromEntries(Object.keys(levelsAt(target, 100)).map((name) => [name, lastLevels[name] ?? (lampsOf(name)[0].isDimmable ? USUAL_LEVEL : 100)])))
const setMood = async (name) => {
  const mood = home.moods.find((one) => one.name === name)
  if (!mood?.scene) return dim(mood?.levels ?? {})
  const { key } = mood.scene
  const asked = wish(key, new Date().toISOString(), () => source.act(key, 'start', true))
  draw()
  if (!await asked) failed(`${name} did not start`)
}

const leave = (what) => {
  if (what === 'start') return set({ stack: [], slide: 0, isQuick: false, leaving: { end: Date.now() + LEAVING, before: null } })
  if (what === 'now') {
    set({ leaving: { ...state.leaving, before: levelsNow() } })
    return dim(levelsFor(home.lamps, 0))
  }
  const before = state.leaving?.before
  set({ leaving: null })
  if (before) dim(before)
}
const openPage = (name) => set({ isQuick: false, stack: [...state.stack, name], ...(name === 'Food' && { part: 0, bought: home.groceries?.items.filter(({ done }) => done).map(({ id }) => id) ?? [] }) })
const turn = (by) => set({ slide: (state.slide + by + slides().length) % slides().length })
const back = () => set({ isQuick: false, stack: state.isQuick ? state.stack : state.stack.slice(0, -1) })
/** The three buttons on top of the device. */
const press = { left: () => (state.stack.length || state.isQuick ? back() : turn(-1)), right: () => !state.stack.length && !state.isQuick && turn(1) }

/** What a sure gesture of two or more fingers does. Every one of them can also be done with a button. */
const gesture = ({ direction }) => {
  if (state.isQuick) { if (direction === 'up') set({ isQuick: false }); return }
  if (direction === 'down') return set({ isQuick: true })
  if (state.stack.length) { if (direction === 'right') back(); return }
  if (direction === 'left' || direction === 'right') turn(direction === 'left' ? 1 : -1)
}
addEventListener('gesture', ({ detail }) => gesture(detail))
/** What a slider changed before it turned out that the finger was the first of a gesture. */
let undo = null
/** For the next order while a finger moves, and for the last one after it lifted. */
let sending = null
const stopSending = () => { clearTimeout(sending); sending = null }
addEventListener('fingers', ({ detail }) => {
  if (detail.phase !== 'start') return
  held = null
  stopSending()
  if (undo && performance.now() - undo.at < LATE) {
    wishes = undo.wishes
    if (undo.isSent) dim(undo.levels, true)
    else draw()
  }
  undo = null
})

/** Orders on the way may fail: the last one tells. */
const sendOnTheWay = () => {
  sending = null
  if (!held) return
  undo = { ...undo, isSent: true }
  for (const [name, level] of Object.entries(levelsAt(held.target, held.level))) source.act(name, 'dim', level).catch(() => {})
}
const drag = ({ clientX }) => {
  const line = screen.querySelector(`[data-slide="${held.target}"] .track`)?.getBoundingClientRect()
  const level = line && levelAt(clientX, line)
  if (!line || level === held.level) return
  held = { ...held, level }
  wishes = { ...wishes, ...Object.fromEntries(Object.entries(levelsAt(held.target, level)).map(([name, value]) => [name, { value }])) }
  draw()
  sending ??= setTimeout(sendOnTheWay, SEND_EVERY)
}
document.addEventListener('pointerdown', (event) => {
  isPressed = true
  const slide = event.target.closest('[data-slide]')
  if (!slide) return
  event.preventDefault()
  held = { target: slide.dataset.slide, level: null }
  undo = { at: performance.now(), levels: levelsNow(held.target), wishes, isSent: false }
  drag(event)
})
document.addEventListener('pointermove', (event) => held && drag(event))
for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, () => {
  if (held && held.level !== null) {
    const { target, level } = held
    stopSending()
    sending = setTimeout(() => { sending = null; dim(levelsAt(target, level), true) }, SURE_AFTER)
  }
  held = null
  isPressed = false
  setTimeout(draw)
})
document.addEventListener('click', ({ target }) => {
  const d = target.closest('button')?.dataset
  if (!d) return
  if (d.quick) set({ isQuick: d.quick === 'open' })
  if (d.open) openPage(d.open)
  if ('back' in d) back()
  if (d.slideTo) set({ slide: Number(d.slideTo) })
  if (d.step) set(d.step === 'done' ? { step: 0, timerEnd: null, stack: state.stack.slice(0, -1) } : { step: state.step + Number(d.step), timerEnd: null })
  if (d.mood) setMood(d.mood)
  if (d.lamp) turnOver(d.lamp)
  if (d.tick) tick(d.tick)
  if (d.part) set({ part: Number(d.part) })
  if (d.timer) set({ timerEnd: d.timer === 'off' ? null : Date.now() + Number(d.timer) * 60_000 })
  if (d.tv) set({ tv: d.tv })
  if (d.leave) leave(d.leave)
  if (d.problem) set({ problem: null })
  if (d.letter) source.messages.open(d.letter)
  if (d.seen) source.messages.seen(d.seen)
})
document.addEventListener('keydown', ({ key, target }) => {
  const slide = target.closest?.('[data-slide]')?.dataset.slide
  if (slide && ['ArrowUp', 'ArrowDown'].includes(key)) { dim(levelsAt(slide, between(0, levelOf(slide) + (key === 'ArrowUp' ? 5 : -5), 100))); screen.querySelector(`[data-slide="${slide}"]`).focus() }
  press[{ ArrowLeft: 'left', ArrowRight: 'right' }[key]]?.()
})

const fetchRecipe = async () => {
  const id = home.meals?.tonight?.recipe
  if (!id || home.meals.oldSince || id in recipes) return
  recipes = { ...recipes, [id]: null }
  try {
    const { steps, minutes } = await source.ask('meals', 'recipe', id)
    recipes = { ...recipes, [id]: { steps: stepsOf(steps), minutes } }
    draw()
  } catch {
    setTimeout(() => { recipes = Object.fromEntries(Object.entries(recipes).filter(([other]) => other !== id)) }, RETRY)
  }
}
/** One sample in a minute, only of what is right. */
const sample = () => {
  const { sun, use, oldSince } = home.energy ?? { oldSince: true }
  const at = Date.now()
  if (oldSince || at - (samples.at(-1)?.at ?? 0) < 60_000) return
  samples = [...samples.filter((one) => new Date(one.at).getDate() === new Date(at).getDate()), { at, sun, use }]
}
setInterval(() => {
  if (state.leaving && !isGone() && state.leaving.end <= Date.now()) leave('now')
  if (state.problem?.end <= Date.now()) set({ problem: null })
  draw()
  sample()
  fetchRecipe()
}, 1000)

source?.listen((newest) => {
  things = newest.things
  const isThere = ([name, { value, isDone }]) => isDone && things[name]?.kind === 'light' && isClose(things[name].level, value)
  wishes = Object.fromEntries(Object.entries(wishes).filter((one) => !isThere(one)))
  lastLevels = { ...lastLevels, ...Object.fromEntries(Object.entries(things).filter(([name, { kind, level }]) => kind === 'light' && level > 0 && !(name in wishes)).map(([name, { level }]) => [name, level])) }
  draw()
  fetchRecipe()
})
source?.messages?.listen((newest) => {
  mail = newest
  draw()
})
source?.battery?.listen((newest) => {
  battery = newest
  draw()
})
draw()
