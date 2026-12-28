import { meaningOf, turnOf, watchTurns } from '/kit/turn.js'
import { batteryOf, clockOf, conditionOf, dateOf, homeOf, isClose, levelAt, levelOfAll, levelsFor, messageOf, reasonOf, withWishes } from './things.js'
import { aged, html, icon, old, on, opens, plural, textOf, ticking, today } from './parts.js'
import { VIEWS, answersOf } from './views.js'
import './cat/cat.js'

const { home: source = window.home, aplat = window.aplat } = new URLSearchParams(location.search).has('demo') ? await import('./demo.js') : {}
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
/** A timer that runs asks once more for so long. */
const ASKS = 5000
const PROBLEM_STAYS = 10_000
/** A first finger that turns out to be a gesture within this time did not mean the slider. */
const LATE = 500

let things = {}
/** What was asked and is not there yet: `{ value }` by the name of a light, or by "list item". */
let wishes = {}
/** What each lamp had when it was last on. */
let lastLevels = {}
/** The messages for this screen, the newest first. */
let mail = []
/** What this screen runs on, null while nobody knows. */
let battery = null
/** How the screen and its apps are, null while nobody told. */
let status = null
let home = homeOf({}, new Date())
let condition = conditionOf(null, null, new Date())
let state = {
  isQuick: false, slide: 0, tv: null,
  /** What did not work and why, and where the finger was: `{ title, reason, spot, end }`. */
  problem: null,
  /** Pages on top of the dashboard, the last one is shown. A page is a name, or a name and what it is about: `Room:kitchen`. */
  stack: [],
  /** `{ end, name }`, and the `end` of the one that was asked to stop: that takes a second tap. */
  timers: [], asking: null,
  /** `end` is when everything goes off, `before` the lamps as they were then. */
  leaving: null,
  /** Which part of each long list is shown. */
  turns: {},
}

const between = (low, x, high) => Math.min(high, Math.max(low, x))
const lampsOn = (lamps = home.lamps) => lamps.filter(({ level }) => level > 0).length
const lampsStatus = () => (lampsOn() ? `${plural(lampsOn(), 'lamp')} on` : 'Lights off')
const isGone = () => state.leaving?.before != null
const isOver = ({ end }) => end <= Date.now()
const isAsking = ({ end }) => state.asking?.end === end && Date.now() < state.asking.until
/** Every timer as a button that stops it, on any page. One that still runs asks first. */
const timerChips = () => state.timers.map((timer) => html`<button class="pill dark" ${on('stopTimer', timer.end)}>${icon('timer')}${isOver(timer) ? 'Time is up' : isAsking(timer) ? 'Stop?' : ticking(timer.end)}</button>`)
const isChristmas = () => { const now = new Date(); return now.getMonth() === 11 && [24, 25, 26].includes(now.getDate()) }

/** The first thing that is true decides what the cat does. */
const mood = () => [
  [state.leaving && !isGone(), 'leave'], [isGone() || home.part === 'Night', 'sleep'], [home.part === 'Cooking' && home.meals?.tonight, 'cook'], [home.part === 'Morning', 'stretch'],
  [home.outside?.isWet, 'rain-2'], [home.outside && home.outside.degrees !== null && home.outside.degrees <= 0, 'cold'], [home.outside?.isSunny, 'sun'],
  [home.part === 'Evening', 'wash'], [isChristmas(), 'party'], [true, 'rest-2'],
].find(([isTrue]) => isTrue)[1]
const cat = (pose) => html`<house-cat class="cat" pose="${pose}" still></house-cat>`

/** `[page, sign, what is worth knowing now, since when that is old]`. */
const apps = () => [
  home.rooms.length && ['Rooms', 'lamp', lampsStatus(), home.rooms.map(({ oldSince }) => oldSince).filter(Boolean).toSorted()[0]],
  home.days && ['Days', 'calendar-days', home.calendar ? home.next ?? 'Nothing more today' : home.outside?.outlook, home.calendar?.oldSince],
  home.tvs.length && ['Watch', 'popcorn', shownTv().isOn ? `${shownTv().title ?? shownTv().label} is on` : 'Nothing is on', shownTv().oldSince],
  ...Object.values(made).flatMap((view) => view.apps?.() ?? []),
].filter(Boolean)
const slides = () => ['Home', ...(apps().length ? ['Apps'] : [])]
/** `Recipe:12` is the page `Recipe` about "12". */
const partsOf = (page) => { const [name, ...about] = page.split(':'); return { name, about: about.join(':') || undefined } }
/** The view with a file of its own that has this page, or undefined. */
const viewOf = (name) => Object.values(made).find(({ pages }) => name in pages)
const isOpenable = (page) => {
  const { name, about } = partsOf(page)
  const view = viewOf(name)
  if (view) return view.pages[name].isThere?.(about) ?? true
  if (name === 'Group') return home.groups.isGroup(about)
  if (name === 'Messages') return mail.length > 0
  if (name === 'Status') return condition.rows.length > 0
  if (name === QUICK) return home.lamps.length > 0
  return name === 'Room' ? roomNamed(about) !== undefined : apps().some(([app]) => app === name)
}
const page = () => state.stack.at(-1) ?? slides()[state.slide]
const about = () => partsOf(page()).about
/** The ground floor counts as one large room. */
const GROUND = '@ground'
/** In the stack under a page that was opened from quick settings, so that Back goes there. */
const QUICK = 'Quick'
const groundName = () => home.ground[0]?.floor?.name ?? 'All lamps'
const roomName = (id) => home.rooms.find((one) => one.id === id)?.name
/** The room of each lamp is only worth a word where they are from several. */
const withRooms = (rows) => (new Set(rows.map(({ room }) => room)).size > 1 ? rows.map((one) => ({ ...one, where: roomName(one.room) })) : rows)
const roomNamed = (id) => (id !== GROUND ? home.rooms.find((one) => one.id === id)
  : home.ground.length ? { id, name: groundName(), devices: [], lamps: home.ground, rows: withRooms(home.groups.among(home.ground.map(({ name }) => name)).map(home.lightNamed)) } : undefined)
const group = () => {
  const { label, others } = home.lightNamed(about())
  const rest = others > 0 ? [{ sign: 'lamp', label: `${others} more`, text: 'Not on this page' }] : []
  return { name: label, devices: rest, rows: withRooms(home.groups.inGroup(about()).map(home.lightNamed)) }
}

/** The part of a list that shows, and the buttons beside it that turn it. */
const listed = (name, all, places, draw) => {
  const { turn, first, end, after } = turnOf(all.length, places, state.turns[name])
  return html`${draw(all.slice(first, end))}${all.length > places && html`<div class="turner" data-at="${turn}">${turn > 0 && html`<button data-turn="${name}" data-by="-1" aria-label="Before">${icon('chevron-up', 64)}</button>`}
    ${after > 0 && html`<button class="next" data-turn="${name}" data-by="1"><span>${after}<br>more</span>${icon('chevron-down', 64)}</button>`}</div>`}`
}

const toBuy = () => (home.groceries.left ? `${plural(home.groceries.left, 'thing')} to buy` : 'Nothing to buy')
const shownTv = () => home.tvs.find(({ name }) => name === state.tv) ?? home.tvs.find(({ isOn }) => isOn) ?? home.tvs[0]

const line = (figure) => html`<div class="line">${figure}</div>`
const note = ([sign, text, key, value, end, oldSince]) => html`<button class="note" data-${key}="${value}">${icon(sign)}<span>${text}</span>${end && icon(end)}${old(oldSince)}</button>`
const letter = ({ id, title, when, canOpen }) => {
  const text = html`${icon('bell')}<span>${title}<small>${when}</small></span>`
  return html`<div class="message">${canOpen ? html`<button data-letter="${id}">${text}${icon('chevron-right')}</button>` : html`<div>${text}</div>`}<button data-seen="${id}">Seen</button></div>`
}
/** The newest of several opens all of them. */
const newestLetter = () => {
  const newest = messageOf(mail, new Date())
  return newest && (mail.length === 1 ? letter(newest) : html`<div class="message"><button data-open="Messages">${icon('bell')}<span>${newest.title}<small>${newest.when}</small></span>${icon('chevron-right')}</button></div>`)
}
/** What wants attention on any page, the most important first: most pages have a place for one. */
const messages = () => {
  return [
    ...state.timers.filter(isOver).slice(0, 1).map(({ end }) => ['time-up', html`<button class="note" ${on('stopTimer', end)}>${icon('timer')}<span>Time is up</span>${icon('check')}</button>`]),
    mail.length > 0 && ['message', newestLetter()],
    ...state.timers.filter((one) => !isOver(one)).slice(0, 1).map(({ end }) => ['timer', note(['timer', html`${ticking(end, Math.ceil((end - Date.now()) / 60_000))} min left`, 'open', 'Food'])]),
  ].filter(Boolean)
}
const notes = () => {
  const dinner = home.meals?.tonight
  const usual = [
    condition.away && ['unplug', condition.away, 'open', 'Status'],
    ...home.today.map((title) => ['calendar-days', title, 'open', 'Days', null, home.calendar.oldSince]),
    home.part === 'Morning' && home.outside?.outlook.startsWith('Rain from') && ['umbrella', 'Take an umbrella', 'open', 'Days', null, home.outside.oldSince],
    dinner && home.part !== 'Night' && !home.focus.isDinner && ['utensils', dinner.title, 'open', 'Food', null, home.meals.oldSince],
    home.groceries && home.part !== 'Night' && ['shopping-basket', toBuy(), 'open', 'Food', null, home.groceries.oldSince],
  ].filter(Boolean)
  return html`<div class="notes" ${today()}>${[...messages().map(([, drawn]) => drawn), ...usual.map(note)].slice(0, 3)}</div>`
}

const moods = (more) => home.moods.length > 0 && html`<div class="segments moods">${home.moods.map(({ name, icon: sign }) => html`<button data-mood="${name}" data-fails="${name} did not start" aria-pressed="${home.mood === name}">${icon(sign)}${name}</button>`)}${more}</div>`
/** The same row at the bottom of every dashboard. Without lamps it has nothing to do. */
const dock = () => html`${home.lamps.length > 0 && html`<footer>${moods(!state.isQuick && html`<button data-quick="open" data-fails="Quick settings did not open">${icon('sliders-horizontal')}Adjust</button>`)}
  <button data-leave="start" data-fails="The lamps stay on" aria-pressed="${state.leaving !== null}">${icon('log-out')}Leaving</button></footer>`}
  ${!state.isQuick && !aplat?.pages && slides().length > 1 && html`<div class="dots">${slides().map((name, i) => html`<button data-slide-to="${i}" aria-label="${name}" aria-pressed="${i === state.slide}"><i></i></button>`)}</div>`}`

/** On a page that is only read. */
const power = () => {
  const now = batteryOf(battery)
  return now && html`<span class="power ${now.isLow && 'low'}">${icon(now.sign, 72)}${now.level}</span>`
}
/** What is worth knowing now, in the same place on every page. Nothing when all is well. */
const corner = () => condition.signs.length > 0 && html`<button class="corner" data-open="Status" aria-label="Screen and apps">${condition.signs.map(([sign, text]) => html`<span>${icon(sign, 60)}${text}</span>`)}</button>`
/** What did not work, at the finger that asked for it. */
const problem = () => {
  if (!state.problem) return ''
  const { title, reason, spot: { x, top, bottom } } = state.problem
  const isBelow = top < 420
  const side = x < 936 ? `left:${between(80, x - 160, 900)}px` : `right:${between(80, 1872 - x - 160, 900)}px`
  return html`<button class="problem ${isBelow ? 'below' : 'above'}" data-problem="off" style="${side};${isBelow ? `top:${bottom + 30}px` : `bottom:${1404 - top + 30}px`}">${icon('circle-alert', 72)}<span><b>${title}</b>${reason}</span></button>
    <i class="tip ${isBelow ? 'below' : 'above'}" style="left:${between(130, x, 1742) - 24}px;${isBelow ? `top:${bottom + 8}px` : `bottom:${1404 - top + 8}px`}"></i>`
}

/** The one thing that gets the large place on Home. */
const focus = () => {
  const { when, what, then } = home.focus
  if (isGone()) return { when: '', what: 'See you later', then: lampsOn() ? `${plural(lampsOn(), 'lamp')} still on` : 'All lamps are off', actions: [['I am back', 'leave', 'stop', true]] }
  if (state.leaving) return { when: '', what: html`Leaving in ${ticking(state.leaving.end)}`, then: lampsOn() ? `${plural(lampsOn(), 'lamp')} will go off` : 'All lamps are off', actions: [['Leave now', 'leave', 'now', true], ['Stay', 'leave', 'stop']] }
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

const views = {
  Home: () => { const { when, what, then, actions, oldSince } = focus(); const now = new Date(); return html`
    <header><div><p class="time" data-live="clock">${clockOf(now)}</p><p ${today()}>${dateOf(now)}</p></div>
      ${home.outside && html`<div class="outside"><p>${home.outside.sign && icon(home.outside.sign, 132)}${home.outside.degrees !== null && html`<b>${home.outside.degrees}°</b>`}</p><p>${home.outside.outlook}</p>${old(home.outside.oldSince)}</div>`}</header>
    <section class="focus" ${today()}><p>${when}</p><h1>${what}</h1><p>${aged(then, oldSince)}</p>${actions.length > 0 && html`<div>${actions.map(button)}</div>`}</section>
    ${line(cat(mood()))}${notes()}` },

  Apps: () => html`<div class="grid">${apps().map(([name, sign]) => html`<button ${opens(name)} data-fails="${name} did not open"><i>${icon(sign, 96)}</i>${name}</button>`)}</div>`,

  Rooms: () => html`<div class="long" data-turns="Rooms">${listed('Rooms', home.rooms, 7, (shown) => html`<ul class="devices rooms">${shown.map(roomRow)}</ul>`)}</div>`,
  Room: () => lights(roomNamed(about())),
  Group: () => lights(group()),
  Messages: () => html`<div class="long" data-turns="Messages">${listed('Messages', mail, 6, (shown) => html`<ul class="letters">${shown.map((one) => html`<li>${letter(messageOf([one], new Date()))}</li>`)}</ul>`)}</div>`,
  Status: () => html`<div class="long" data-turns="Status">${listed('Status', condition.rows, 7, (shown) => html`<ul class="devices">${shown.map(([sign, label, text]) => html`<li>${reading(sign, label, text)}</li>`)}</ul>`)}</div>`,

  Days: () => html`<div class="calendar">${home.days.map(daySection)}</div>
    ${line(cat('rain-2'))}${home.rain && html`<section class="hourly"><div><h2>Rain</h2><p>${home.rain.text}</p>${old(home.rain.oldSince)}</div>${rainBars(home.rain.hours, 1180, 170)}</section>`}`,

  Watch: () => { const tv = shownTv(); return html`<section class="focus"><p>${aged(tv.isOn ? `${tv.isPaused ? 'Paused' : 'Playing'} on ${tv.label} TV` : '', tv.oldSince)}</p><h1>${tv.isOn ? tv.title ?? 'Something without a name' : 'Nothing is on'}</h1></section>${line(cat('rest-2'))}
    ${home.tvs.length > 1 && html`<div class="cast"><div class="segments">${home.tvs.map(({ name, label }) => html`<button data-tv="${name}" aria-pressed="${name === tv.name}">${icon('tv')}${label}</button>`)}</div></div>`}` },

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

/**
 * One lamp, or several under one name. With `opens` its name shows what is in it, and a finger that stays on the switch does that too.
 * Without a level that can be chosen it has only the switch.
 */
const lamp = ({ target, label, level, isDimmable, about: small, opens }) => {
  const words = html`<b>${label}</b>${small && html`<small>${small}</small>`}`
  const toggle = html`role="switch" aria-checked="${level > 0}" data-lamp="${target}" data-fails="${label} did not change"`
  return html`${opens ? html`<button class="lamp only" aria-label="${label}" ${toggle} data-hold="${opens}"><i class="switch"><i></i></i></button><button class="into" data-open="${opens}" data-hold="${opens}" data-fails="${label} did not open"><span>${words}</span>${icon('chevron-right', 40)}</button>`
    : html`<button class="lamp" ${toggle}><i class="switch"><i></i></i><span>${words}</span></button>`}
  ${isDimmable && html`<div class="slide" data-slide="${target}" data-fails="${label} did not change" role="slider" tabindex="0" aria-label="${label} brightness" aria-valuenow="${level}" aria-valuemin="0" aria-valuemax="100" style="--level:${level}%"><div class="track"><i></i></div></div>`}<output>${!level ? 'Off' : isDimmable ? `${level}%` : 'On'}</output>`
}
const reading = (sign, label, text) => html`${icon(sign, 64)}<b>${label}</b><p>${text}</p>`
/** What is in a room or group: its groups and the lamps that are in none of them. */
const lights = ({ rows: all, devices }) => {
  const rows = [
    ...all.map((light) => (!light.canChange ? reading('lamp', light.label, !light.isThere ? 'Does not answer' : light.level ? `${light.level}%` : 'Off')
      : lamp({ target: light.name, ...light, about: light.isGroup ? plural(light.count, 'lamp') : light.where, opens: light.isGroup && `Group:${light.name}` }))),
    ...devices.map(({ sign, label, text }) => reading(sign, label, text)),
  ]
  return html`<div class="long" data-turns="${page()}">${listed(page(), rows, 7, (shown) => html`<ul class="devices">${shown.map((row) => html`<li>${row}</li>`)}</ul>`)}</div>`
}
/** A room with lamps, or only what else there is to know of it. */
const roomRow = ({ id, name, lamps, status: text }) => {
  const own = lamps.filter(({ canChange }) => canChange)
  return html`<li>${own.length > 0 && html`<button class="lamp only" role="switch" aria-checked="${levelOf(id) > 0}" aria-label="${name}" data-lamp="${id}" data-fails="${name} did not change" data-hold="Room:${id}"><i class="switch"><i></i></i></button>`}
    <button class="room" data-open="Room:${id}" data-fails="${name} did not open" data-hold="Room:${id}"><b>${name}</b><span>${text}</span>${icon('chevron-right')}</button></li>`
}

const tile = (sign, title, text, does) => html`<button ${does}>${icon(sign, 64)}<b>${title}</b><span>${text}</span></button>`
const TILE = html`data-open="Status"`
/** Covers the page whole: a page cut in two looks broken on e-ink. */
const quick = () => {
  const { wifi, power: now, apps: all } = condition
  const isOnGround = ({ lamps }) => lamps.some(({ name }) => home.ground.some((one) => one.name === name))
  const row = ({ id, name, lamps }) => {
    const own = lamps.filter(({ canChange }) => canChange)
    return lamp({ target: id, label: name, level: levelOf(id), isDimmable: own.some(({ isDimmable }) => isDimmable), about: plural(own.length, 'lamp'), opens: `Room:${id}` })
  }
  const rooms = home.rooms.filter(({ lamps }) => lamps.some(({ canChange }) => canChange)).toSorted((a, b) => isOnGround(b) - isOnGround(a))
  const rows = [rooms.length > 1 && roomNamed(GROUND), ...rooms].filter(Boolean)
  return html`<section class="quick" role="dialog" aria-label="Quick settings"><div class="tiles">${wifi && tile(wifi.sign, wifi.name, wifi.text, TILE)}${now && tile(now.sign, now.level || 'Power', now.words, TILE)}${all && tile(all.sign, all.name, all.text, TILE)}
    ${aplat?.clean && tile('brush-cleaning', 'Clean', 'Flashes once', html`data-clean="now"`)}</div>
  <div class="long" data-turns="quick">${listed('quick', rows, 4, (shown) => html`<ul class="devices">${shown.map((one) => html`<li>${row(one)}</li>`)}</ul>`)}</div>${dock()}</section>`
}

const screen = document.querySelector('#screen')
let shown = ''
/** How many dashboard pages there are and which one shows, as the server knows it. */
let told = ''
let held = null
let isPressed = false

/** An `input` stays the same one, with what was typed, and the keyboard with it. */
const replace = (next) => {
  const typed = [...screen.querySelectorAll('input[name]')]
  const focused = document.activeElement
  screen.innerHTML = next
  typed.forEach((one) => screen.querySelector(`input[name="${CSS.escape(one.name)}"]`)?.replaceWith(one))
  if (typed.includes(focused)) focused.focus()
}
/** Draws only what differs, and never while a finger is on a button: a button that is replaced is not clicked. */
const draw = () => {
  if (isPressed && held === null) return
  home = homeOf(withWishes(things, wishes), new Date())
  condition = conditionOf(status, battery, new Date())
  state = { ...state, stack: (asked ? [asked] : state.stack).filter(isOpenable), slide: Math.min(state.slide, slides().length - 1), isQuick: state.isQuick && home.lamps.length > 0 }
  if (state.stack.at(-1) === QUICK) state = { ...state, isQuick: true, stack: state.stack.slice(0, -1) }
  const { name, about: what } = partsOf(page())
  const own = !state.isQuick && viewOf(name)?.pages[name]
  heard.ask(Object.values(made).flatMap((view) => Object.values(view.asks?.() ?? {})))
  const isLights = ['Rooms', 'Room', 'Group'].includes(name) || state.isQuick
  const since = isLights && old(home.rooms.map(({ oldSince }) => oldSince).filter(Boolean).toSorted()[0])
  const title = own?.title?.(what) ?? { Room: () => roomNamed(about()).name, Group: () => group().name, Status: () => 'Screen and apps' }[name]?.() ?? name
  const message = name !== 'Messages' && messages().find(([kind]) => !['timer', 'time-up'].includes(kind) || !own?.hasTimers)?.[1]
  const bar = (text) => html`<header class="bar"><button data-back>${icon(own?.back?.[0] ?? 'arrow-left', 64)}${own?.back?.[1] ?? 'Back'}</button><h2>${text}</h2>${since}${message || own?.aside?.(what)}</header>`
  const frame = state.stack.length ? bar(title)
    : html`${dock()}${name !== 'Home' && message}`
  const kind = state.isQuick ? 'on-quick dashboard' : `on-${name.toLowerCase()} ${own ? 'own' : ''} ${state.stack.length ? 'stacked' : 'dashboard'}`
  const next = textOf(isOnlyRead() ? onlyRead() : html`<div class="${kind}">${state.isQuick ? html`${quick()}${bar('Quick settings')}` : html`<div class="page">${own ? own.draw(what) : views[name]()}</div>${frame}`}${corner()}${problem()}</div>`)
  if (next !== shown) {
    replace(next)
    sayOnce()
    own?.drawn?.(screen.querySelector('.page'), what)
  }
  shown = next
  const [count, at] = [slides().length, state.stack.length || state.isQuick ? null : state.slide]
  if (told !== `${count} ${at}`) aplat?.pages?.(count, at, (to) => set({ slide: to, stack: [], isQuick: false }))
  told = `${count} ${at}`
}
/** What is old since the same moment comes from the same app, and once is enough. */
const sayOnce = () => {
  const all = [...screen.querySelectorAll('.old')]
  all.filter(({ textContent: text }, i) => all.findIndex((other) => other.textContent === text) < i).forEach((one) => one.remove())
}
const set = (change) => { state = { ...state, ...change }; draw() }
/** Where the last finger landed, and how high the thing under it is. */
let touched = { x: 936, top: 1092, bottom: 1292 }
/** `error` is what the home said, `thing` what it was about. */
const failed = (title, error, thing, spot) => set({ problem: { title, reason: reasonOf(error, thing, status), spot, end: Date.now() + PROBLEM_STAYS } })

/** Shows it at once and asks for it. Fails with the reason when nothing newer was asked meanwhile. */
const wish = async (key, value, ask, settle = SETTLE) => {
  const made = { value }
  const drop = () => { if (wishes[key] === made) wishes = Object.fromEntries(Object.entries(wishes).filter(([other]) => other !== key)) }
  wishes = { ...wishes, [key]: made }
  draw()
  try {
    await ask()
    made.isDone = true
    setTimeout(() => { drop(); draw() }, settle)
  } catch (error) {
    const isNewest = wishes[key] === made
    drop()
    if (isNewest) throw error
  }
}
/** Takes levels by the name of the lamp. `isSure` asks also for what the lamp has already, as far as we know. So does one that nobody heard of for a while. `who` is for the words when it fails. */
const dim = async (levels, isSure = false, who = null) => {
  const spot = touched
  const changed = Object.keys(levels).map(home.lightNamed).filter(({ name, level, oldSince }) => (isSure || oldSince || levels[name] !== level))
  const asked = changed.map(({ name }) => wish(name, levels[name], () => source.act(name, 'dim', levels[name]), LAMP_SETTLES))
  const refused = (await Promise.allSettled(asked)).flatMap(({ reason }, i) => (reason ? [{ ...changed[i], error: reason.message }] : []))
  if (refused.length) failed(`${refused.length === 1 ? refused[0].label : who && refused.length === changed.length ? who : plural(refused.length, 'lamp')} did not change`, refused[0].error, refused[0].name, spot)
}
/** What gets one order for this `target`: the lamp or group with that name, or the group that is a whole room. Null for a room or floor with several. */
const oneFor = (target) => (home.lightNamed(target) ? target : home.rooms.find(({ id }) => id === target)?.group ?? null)
/** Every single lamp of a lamp, group, room or floor, once. */
const lampsOf = (target) => {
  const one = oneFor(target)
  const names = one && home.groups.lampsIn(one)
  return target === GROUND ? home.ground : home.lamps.filter(({ name, room }) => (names ? names.includes(name) : room === target))
}
const levelsAt = (target, level) => (oneFor(target) ? { [oneFor(target)]: level } : levelsFor(lampsOf(target), level))
const levelsNow = (lamps) => Object.fromEntries(lamps.map(({ name, level }) => [name, level]))
const levelOf = (target) => (oneFor(target) ? home.lightNamed(oneFor(target)).level : levelOfAll(lampsOf(target)))
/** All off, or each as it was when it was last on. */
const nameOf = (target) => roomNamed(target)?.name ?? null
const turnOver = (target) => dim(levelOf(target) ? levelsAt(target, 0) : Object.fromEntries(Object.keys(levelsAt(target, 100)).map((name) => [name, lastLevels[name] ?? (home.lightNamed(name).isDimmable ? USUAL_LEVEL : 100)])), false, nameOf(target))
const setMood = async (name) => {
  const mood = home.moods.find((one) => one.name === name)
  if (!mood?.scene) return dim(mood?.levels ?? {})
  const [{ key }, spot] = [mood.scene, touched]
  try {
    await wish(key, new Date().toISOString(), () => source.act(key, 'start', true))
  } catch ({ message }) { failed(`${name} did not start`, message, key, spot) }
}

const leave = (what) => {
  if (what === 'start') return set({ stack: [], slide: 0, isQuick: false, leaving: { end: Date.now() + LEAVING, before: null } })
  if (what === 'now') {
    set({ leaving: { ...state.leaving, before: levelsNow(home.lamps) } })
    return dim({ ...levelsFor(home.lamps, 0), ...Object.fromEntries(home.groups.withOthers.map((name) => [name, 0])) })
  }
  const before = state.leaving?.before
  set({ leaving: null })
  if (before) dim(before)
}
const openPage = (page) => {
  const { name, about } = partsOf(page)
  state = { ...state, isQuick: false, stack: [...state.stack, ...(state.isQuick ? [QUICK] : []), page], turns: { ...state.turns, [page]: 0 } }
  viewOf(name)?.pages[name].opened?.(about)
  draw()
}
/** What a button does on every page. */
const does = {
  addTimer: (minutes, name = '') => set({ timers: [...state.timers, { end: Date.now() + Number(minutes) * 60_000, name }].toSorted((a, b) => a.end - b.end) }),
  stopTimer: (at) => {
    const end = Number(at)
    const timer = state.timers.find((one) => one.end === end)
    if (!timer) return
    if (isOver(timer) || isAsking(timer)) set({ timers: state.timers.filter((one) => one !== timer), asking: null })
    else set({ asking: { end, until: Date.now() + ASKS } })
  },
}
/** Says at the finger what did not work. */
const trying = async (work, title, thing) => {
  const spot = touched
  try {
    await work()
  } catch (error) {
    console.error(error)
    failed(title, error.message, thing, spot)
  }
}
/** With `data-do`. The page that shows goes before what every page has. */
const doIt = ({ do: name, arg, fails }) => {
  const view = viewOf(partsOf(page()).name)
  return trying(() => (view?.does?.[name] ?? does[name])(arg), fails ?? 'That did not work', view?.thing)
}
const turn = (by) => set({ slide: (state.slide + by + slides().length) % slides().length })
const back = () => set({ isQuick: false, stack: state.isQuick ? state.stack : state.stack.slice(0, -1) })
const turnList = (name, by) => {
  const turner = screen.querySelector(`[data-turns="${name}"] .turner`)
  if (!turner?.querySelector(`[data-by="${by}"]`)) return
  isPressed = false
  set({ turns: { ...state.turns, [name]: Number(turner.dataset.at) + by } })
}
watchTurns(turnList)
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
const slideTo = (clientX) => {
  const line = screen.querySelector(`[data-slide="${held.target}"] .track`)?.getBoundingClientRect()
  const level = line && levelAt(clientX, line)
  if (!line || level === held.level) return
  held = { ...held, level }
  wishes = { ...wishes, ...Object.fromEntries(Object.entries(levelsAt(held.target, level)).map(([name, value]) => [name, { value }])) }
  draw()
  touched = { ...touched, x: clientX }
  sending ??= setTimeout(sendOnTheWay, SEND_EVERY)
}
/** A slider follows only a finger that goes sideways: up or down turns the list that it is in. */
const drag = ({ clientX, clientY }) => {
  const meaning = held.isSure ? 'line' : meaningOf(clientX - held.x, clientY - held.y)
  if (!meaning) return
  if (meaning !== 'line') { held = null; return }
  held = { ...held, isSure: true }
  slideTo(clientX)
}

document.addEventListener('hold', ({ detail }) => {
  isPressed = false
  openPage(detail)
})
document.addEventListener('pointerdown', (event) => {
  isPressed = true
  const thing = event.target.closest('button, [data-slide], .field')
  if (thing) touched = { x: event.clientX, top: thing.getBoundingClientRect().top, bottom: thing.getBoundingClientRect().bottom }
  const slide = event.target.closest('[data-slide]')
  if (!slide) return
  event.preventDefault()
  held = { target: slide.dataset.slide, level: null, isSure: false, x: event.clientX, y: event.clientY }
  undo = { at: performance.now(), levels: levelsNow(lampsOf(held.target)), wishes, isSent: false }
})
document.addEventListener('pointermove', (event) => { if (held) drag(event) })
for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, ({ clientX }) => {
  /** A finger that was taken away lifts outside the page. */
  if (held && !held.isSure && clientX >= 0) slideTo(held.x)
  if (held && held.level !== null) {
    const { target, level } = held
    stopSending()
    sending = setTimeout(() => { sending = null; dim(levelsAt(target, level), true, nameOf(target)) }, SURE_AFTER)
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
  if (d.do) doIt(d)
  if (d.mood) setMood(d.mood)
  if (d.lamp) turnOver(d.lamp)
  if (d.turn) turnList(d.turn, Number(d.by))
  if (d.clean) aplat.clean()
  if (d.tv) set({ tv: d.tv })
  if (d.leave) leave(d.leave)
  if (d.problem) set({ problem: null })
  if (d.letter) source.messages.open(d.letter)
  if (d.seen) source.messages.seen(d.seen)
})
document.addEventListener('keydown', ({ key, target }) => {
  if (target.matches?.('input')) return
  const slide = target.closest?.('[data-slide]')?.dataset.slide
  if (slide && ['ArrowUp', 'ArrowDown'].includes(key)) { dim(levelsAt(slide, between(0, levelOf(slide) + (key === 'ArrowUp' ? 5 : -5), 100))); screen.querySelector(`[data-slide="${slide}"]`).focus() }
  press[{ ArrowLeft: 'left', ArrowRight: 'right' }[key]]?.()
})

const typed = (name) => viewOf(partsOf(page()).name)?.typed?.[name]
document.addEventListener('input', ({ target }) => typed(target.name)?.(target.value))
/** The black key of a field. It closes the keyboard, unless the field is for one thing after another. */
document.addEventListener('keydown', (event) => {
  const { key, target } = event
  if (key !== 'Enter' || !target.matches('input[name]')) return
  const text = target.value.trim()
  if ('many' in target.dataset) {
    event.preventDefault()
    target.value = ''
  }
  const view = viewOf(partsOf(page()).name)
  if (text) trying(() => view?.entered?.[target.name]?.(text), `${text} did not work`, view?.thing)
})
/** A page has less room while there is a keyboard. */
for (const one of ['focusin', 'focusout']) document.addEventListener(one, () => setTimeout(draw))

setInterval(() => {
  if (state.leaving && !isGone() && state.leaving.end <= Date.now()) leave('now')
  if (state.problem?.end <= Date.now()) set({ problem: null })
  draw()
}, 1000)

/** What a view gets, see `views.js`. `home`, `my`, `page` and `timers` are always the newest, so read them where they are needed. */
const appFor = (name) => ({
  source, aplat, wish, timerChips, isTyping: (field) => document.activeElement?.name === field,
  addTimer: does.addTimer,
  get home() { return home },
  get page() { return partsOf(page()) },
  get timers() { return state.timers },
  get my() { return state[name] },
  set: (change) => set({ [name]: { ...state[name], ...change } }),
  open: openPage, back,
  answer: (key) => heard.answerTo(made[name].asks?.()[key]),
})
const heard = answersOf(aplat, () => setTimeout(draw))
const made = Object.fromEntries(Object.entries(VIEWS).map(([name, make]) => [name, make(appFor(name))]))
state = { ...Object.fromEntries(Object.entries(made).map(([name, view]) => [name, view.state ?? {}])), ...state }

source?.listen((newest) => {
  things = newest.things
  const isThere = ([name, { value, isDone }]) => isDone && things[name]?.kind === 'light' && isClose(things[name].level, value)
  wishes = Object.fromEntries(Object.entries(wishes).filter((one) => !isThere(one)))
  lastLevels = { ...lastLevels, ...Object.fromEntries(Object.entries(things).filter(([name, { kind, level }]) => kind === 'light' && level > 0 && !(name in wishes)).map(([name, { level }]) => [name, level])) }
  draw()
})
source?.messages?.listen((newest) => {
  mail = newest
  draw()
})
aplat?.status?.listen((newest) => {
  status = newest
  draw()
})
source?.battery?.listen((newest) => {
  battery = newest
  draw()
})
draw()
