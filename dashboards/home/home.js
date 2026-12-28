/** Home: what matters at this moment of the day, three things beside it, and the dock. */
import { DINNER, ageOf, batteryOf, clockOf, dateOf, dinnerAt, messageOf } from './things.js'
import { eventsOn } from './time.js'
import { aged, glance, goes, holds, html, icon, leads, old, on, opens, paintAll, pill, plural, shortOf, textOf, ticking, timerName, today } from './parts.js'

const MINUTE = 60_000
const PLACES = 3
/** In W. With so much more than the house uses, a machine can run on it. */
const SPARE = 300
const LONG = 24

/** Then tonight's dish is no news any more. */
const isAfterDinner = (part) => ['Evening', 'Night'].includes(part)
const lampsOn = (lamps) => lamps.filter(({ level }) => level > 0)
const dayName = (day, now) => { const days = Math.round((new Date(day.getFullYear(), day.getMonth(), day.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / (24 * 60 * MINUTE)); return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : day.toLocaleDateString('en-GB', { weekday: 'long' }) }

/** "25 min, for 4. Start at 18:35 to eat at 19:00" */
const howToCook = ({ minutes, people }, now, eatAt, isCooking) => {
  const about = [minutes && `${minutes} min`, people && `${minutes ? 'for' : 'For'} ${people}`].filter(Boolean).join(', ')
  if (!minutes || isCooking || now > dinnerAt(now, eatAt)) return about
  const start = new Date(dinnerAt(now, eatAt) - minutes * MINUTE)
  return `${about}. ${start > now ? `Start at ${clockOf(start)} to eat at ${clockOf(dinnerAt(now, eatAt))}` : `Start now to eat at ${clockOf(new Date(now.getTime() + minutes * MINUTE))}`}`
}
const LABELS = { Morning: 'Today', Afternoon: 'This afternoon', Cooking: 'Today', Evening: 'This evening', Night: 'Tonight' }

/** The large words, what can be done with them, and the picture when it is about food. Pure. */
export const momentOf = ({ home, says, leaving, timers = [], eatAt = DINNER }, now) => {
  const { part, focus, ground, lamps, moods, mood, isDark, energy, meals } = home
  const act = (text, does, sign, isDark2 = false) => ({ text, act: does, sign, isDark: isDark2 })
  const scene = (name, text, isMain) => { const one = moods.find((each) => each.name === name); return one && mood !== name && act(text ?? name, on('setMood', name, `${name} did not start`), one.icon, isMain) }
  const base = { label: '', what: '', then: '', acts: [], picture: null, oldSince: focus.oldSince }
  const say = (more) => { const one = { ...base, ...more }; return { ...one, acts: one.acts.filter(Boolean).slice(0, 2) } }
  const off = () => (lampsOn(lamps).length ? `${plural(lampsOn(lamps).length, 'lamp')} ${leaving?.before ? 'still on' : 'will go off'}` : 'All lamps are off')

  if (leaving?.before) return say({ what: 'See you later', then: off(), oldSince: null, acts: [act('I am back', on('leave', 'stop'), 'house', true)] })
  if (leaving) return say({ what: html`Leaving in ${ticking(leaving.end)}`, then: off(), oldSince: null, acts: [act('Leave now', on('leave', 'now', 'The lamps stay on'), 'log-out', true), act('Stay', on('leave', 'stop'), 'house')] })

  const [over, ...alsoOver] = timers.filter(({ end }) => end <= now)
  if (over) return say({ label: 'Time is up', what: timerName(over), then: alsoOver.length ? `and ${alsoOver.map(timerName).join(', ')}` : '', oldSince: null, acts: [act('Stop', on('stopTimer', over.end, 'The timer did not stop'), 'timer', true), says.food?.isCooking && act('Go on cooking', opens(`Cook:${says.food.dinner.recipe}`), 'chef-hat')] })

  const dinner = says.food?.dinner ?? null
  const cook = dinner?.recipe && act(says.food.isCooking ? 'Go on cooking' : 'Start cooking', opens(`Cook:${dinner.recipe}`), 'chef-hat', true)
  if (focus.isDinner && dinner) return say({
    label: 'Tonight', what: dinner.title, then: (part === 'Cooking' && howToCook(dinner, now, eatAt, says.food.isCooking)) || focus.then, picture: dinner.picture ?? null,
    acts: [cook, part === 'Cooking' ? scene('Cooking', 'Cooking light') : part === 'Morning' ? act('I am leaving', on('leave', 'start'), 'log-out') : null, scene('Dining')],
  })
  const isFree = focus.when === ''
  if (part === 'Cooking' && isFree && meals && !meals.tonight) return say({ label: 'Tonight', what: 'No dinner planned', then: focus.then, acts: [act('Choose a recipe', opens(`Recipes:${now.toLocaleDateString('sv')}`), 'utensils', true), scene('Cooking', 'Cooking light')] })

  const on2 = lampsOn(ground)
  if (part === 'Night' && isFree && on2.length && mood !== 'Bed') return say({
    label: 'Before you go to bed', what: on2.length === 1 ? '1 lamp is still on' : `${on2.length} lamps are still on`, then: [...new Set(on2.map(({ room }) => home.rooms.find(({ id }) => id === room)?.name))].filter(Boolean).slice(0, 4).join(', '),
    acts: [scene('Bed', 'To bed', true), act('All off', on('setMood', 'Off', 'The lamps stay on'), 'power', !scene('Bed'))],
  })
  const spare = energy && !energy.oldSince && energy.sun !== null && energy.use !== null ? energy.sun - energy.use : 0
  if (part === 'Afternoon' && isFree && spare > SPARE) return say({ label: 'Nothing planned until tonight', what: `The sun gives ${energy.sun} W`, then: 'A good moment for the washing', oldSince: null, acts: [act('See energy', opens('Energy'), 'zap', true)] })

  const light = isDark && !on2.length && part !== 'Night' ? ['Morning', part === 'Evening' ? 'Dining' : 'Cooking'].filter((name) => part === 'Morning' || name !== 'Morning').map((name) => scene(name, 'Lights on', true)).find(Boolean) : null
  const label = focus.when === 'Now' ? 'Now' : focus.when ? `Today at ${focus.when}` : LABELS[part]
  return say({
    label: focus.what.startsWith('Good ') ? '' : label, what: focus.what, then: focus.then,
    acts: [light, part === 'Morning' && lamps.length > 0 && act('I am leaving', on('leave', 'start', 'The lamps stay on'), 'log-out', !light), ...(part === 'Evening' ? [scene('TV', 'TV', !light), scene('Dining', 'Dining', !light && !scene('TV'))] : [])],
  })
}

/** "Mushrooms, 4 more" */
const firstOf = ([first = '', ...others]) => (others.length ? `${first}, ${others.length} more` : first)
/** Three things that are worth knowing now, the most important first: `{ sign, title, about, act }`. An appointment that is in `said` already is not said again. */
export const glancesOf = ({ home, says, timers, condition }, now, said = '') => {
  const { part, events, focus, groceries, meals } = home
  const known = (sign, title, about, act, oldSince = null) => ({ sign, title, about: oldSince ? ageOf(oldSince, now) : about, act })
  const told = (view, page, oldSince) => says[view]?.title && { ...says[view], ...(oldSince && { about: ageOf(oldSince, now) }), act: leads(page) }
  const others = events.filter(({ title, end, start }) => title !== focus.what && !said.includes(textOf(title)) && (end > now || start > now))
  const nextOne = others.find(({ start, isWhole }) => !isWhole && start > now)
  const whole = eventsOn(others, now).find(({ isWhole }) => isWhole)
  const event = (one) => one && known('calendar-days', one.isWhole ? one.title : `${dayName(one.start, now)} ${clockOf(one.start)}`, one.isWhole ? 'Today' : one.title, leads('Calendar'))
  const buy = groceries && known('shopping-basket', groceries.left ? `${plural(groceries.left, 'thing')} to buy` : 'Nothing to buy', firstOf(groceries.items.filter(({ done }) => !done).map(({ text }) => text)), leads('Groceries'), groceries.oldSince)
  const dinner = meals && (focus.isDinner ? buy : known('utensils', meals.tonight?.title ?? 'No dinner yet', !meals.tonight ? 'Choose a recipe' : groceries?.left ? `${plural(groceries.left, 'thing')} to buy` : 'Tonight', leads('Food'), meals.oldSince))
  /** One that is over is large above. */
  const [timer, ...more] = timers.filter(({ end }) => end > now)
  const clock = timer && known('timer', ticking(timer.end), more.length ? `and ${plural(more.length, 'more timer')}` : timer.name || 'Timer', leads('Clock'))
  const zone = home.zones.find(({ name }) => name.startsWith('bedroom.'))
  const bedroom = zone?.current != null && known('thermometer', `Bedroom ${zone.current}°`, zone.target === null ? 'Heating is off' : `Goes to ${zone.target}°`, leads(`Heat:${zone.name}`), zone.oldSince)
  /** The corner above says it already when it is the same. */
  const weather = says.weather?.title !== home.outside?.outlook && told('weather', 'Weather', home.outside?.oldSince)
  const energy = told('energy', 'Energy', home.energy?.oldSince)
  const usual = {
    Morning: [weather, event(whole ?? nextOne), dinner, energy], Afternoon: [weather, event(whole), buy, event(nextOne), energy],
    Cooking: [buy, event(nextOne), weather, energy], Evening: [event(nextOne ?? whole), weather, energy, buy], Night: [event(nextOne), weather, bedroom, energy],
  }[part]
  const away = condition.away && known('unplug', condition.awayName, 'No answer', leads('Status'))
  return [away, clock, ...usual].filter(Boolean).slice(0, PLACES)
}

/** The first thing that is true decides what the cat does. */
const poseOf = (home, leaving, now) => [
  [leaving && !leaving.before, 'leave'], [leaving?.before || home.part === 'Night', 'sleep'], [home.part === 'Cooking' && home.meals?.tonight, 'cook'], [home.part === 'Morning', 'stretch'],
  [home.outside?.isWet, 'rain-2'], [home.outside && home.outside.degrees !== null && home.outside.degrees <= 0, 'cold'], [home.outside?.isSunny, 'sun'],
  [home.part === 'Evening', 'wash'], [now.getMonth() === 11 && [24, 25, 26].includes(now.getDate()), 'party'], [true, 'rest-2'],
].find(([isTrue]) => isTrue)[1]
const cat = (pose) => html`<house-cat class="cat" pose="${pose}" still></house-cat>`

/** The same row below Home and the large apps. */
export const dock = (app) => {
  const { moods, mood, lamps, ground, meals, part } = app.home
  const { zone, speaker } = app.says('climate')
  const count = lampsOn(lamps).length
  /** The lamps say already that all is off. */
  const scene = moods.find(({ name }) => name === mood && name !== 'Off')
  const icons = [
    moods.length > 0 && [scene?.icon ?? 'sparkles', scene?.name ?? 'Scenes', 'Scenes'],
    app.home.rooms.length > 0 && ['lightbulb', count ? `${count} on` : 'Off', 'Controls', ground.length > 0 && 'Light:@ground'],
    zone && ['thermometer', zone.current === null ? 'Heating' : `${zone.current}°`, app.home.zones.length > 1 || app.home.air ? 'Climate' : `Heat:${zone.name}`, `Heat:${zone.name}`],
    speaker && ['music', speaker.isPlaying ? 'Playing' : speaker.isOn ? 'Paused' : 'Music', 'Music', 'Music'],
    meals && ['utensils', meals.tonight && !isAfterDinner(part) ? shortOf(meals.tonight.title) : 'Food', 'Food'],
    ['layout-grid', 'Apps', 'Apps', 'Quick'],
  ].filter(Boolean)
  return html`<nav class="dock">${icons.map(([sign, text, page, held]) => html`<button ${goes(page)} ${held && holds(held)}>${icon(sign, 80)}<span>${text}</span></button>`)}</nav>`
}

export const home = (app) => ({
  pages: {
    Home: {
      hasDock: true, hasTimers: true,
      drawn: (page) => paintAll(page, '.dish', [app.says('food')?.dinner?.picture], app.aplat?.screen?.shades),
      draw: () => {
        const now = new Date()
        const { outside, calendar } = app.home
        const given = { home: app.home, says: { food: app.says('food'), weather: app.says('weather'), energy: app.says('energy') }, timers: app.timers, leaving: app.leaving, condition: app.condition, eatAt: app.choices.dinner }
        const moment = momentOf(given, now)
        const { label, what, then, acts, picture, oldSince } = moment
        const letter = app.letter()
        const isLong = typeof what === 'string' && what.length > LONG
        return html`<button class="time" ${leads('Clock')} data-live="clock">${clockOf(now)}</button><button class="date" ${leads(calendar ? 'Calendar' : 'Clock')} ${today()}>${dateOf(now)}</button>
          ${outside && html`<button class="outside" ${leads('Weather')}><span>${outside.sign && icon(outside.sign, 132)}${outside.degrees !== null && html`<b>${outside.degrees}°</b>`}</span><span>${old(outside.oldSince) || outside.outlook}</span></button>`}
          <section class="moment ${picture && 'pictured'}" ${today()}><p>${label}</p><h1 class="${isLong && 'long'}">${what}</h1><p>${aged(then, oldSince)}</p>${acts.length > 0 && html`<div class="pills">${acts.map(({ text, act, sign, isDark }) => pill(text, act, { sign, isDark }))}</div>`}</section>
          ${picture && html`<canvas class="dish photo"></canvas>`}<div class="line">${!picture && cat(poseOf(app.home, app.leaving, now))}</div>
          <div class="glances" ${today()}>${letter}${glancesOf(given, now, textOf([moment.what, ' ', moment.then])).slice(0, letter ? 1 : PLACES).map(({ sign, title, about, act }) => glance(sign, title, about, act))}</div>`
      },
    },
  },
})

/** In letters, of what there is to buy. */
const MOST_TO_BUY = 24
const shopping = ({ items, left }) => {
  const names = items.filter(({ done }) => !done).map(({ text }) => text)
  const shown = names.filter((_, i) => names.slice(0, i + 1).join(', ').length <= MOST_TO_BUY)
  if (!shown.length) return `${plural(left, 'thing')} to buy`
  return `${shown.join(', ')}${shown.length < names.length ? ` and ${names.length - shown.length} more` : ''}`
}
/** The most important first: what does not fit on the screen is left out. */
const factsOf = ({ focus: { what, isDinner }, calendar, days, meals, groceries: list, part }, mail) => {
  const newest = messageOf(mail, new Date())
  const planned = (calendar ? days : []).flatMap(({ name, events }, i) => events.map(([time, title]) => ({ title, name, isToday: i === 0, isWhole: time === 'All day', time })))
  const events = planned.filter(({ title }, i) => title !== what && planned.findIndex((other) => other.title === title) === i)
    .map(({ title, name, isToday, isWhole, time }) => (isToday ? [isWhole ? name : time, title] : [name.slice(0, 3), isWhole ? title : `${time} ${title}`]))
  return [
    newest && [icon('bell'), [newest.title, newest.text].filter(Boolean).join(': ')],
    meals?.tonight && !isDinner && !isAfterDinner(part) && [icon('utensils'), meals.tonight.title, meals.oldSince],
    list?.left > 0 && [icon('shopping-basket'), shopping(list), list.oldSince],
    ...events.slice(0, 3),
  ].filter(Boolean)
}
/** For a small screen without touch that gets a new picture only now and then: everything on one page, with the day in the place of the time. */
export const onlyRead = ({ home: now, mail, battery }) => {
  const { focus: { when, what, oldSince }, outside } = now
  const [day, ...date] = dateOf(new Date()).split(' ')
  const power = batteryOf(battery)
  return html`<div class="read"><header><div><p class="day">${day}</p><p>${date.join(' ')}${power && html`<span class="power ${power.isLow && 'low'}">${icon(power.sign, 72)}${power.level}</span>`}</p></div>
    ${outside && html`<div class="weather"><p>${outside.sign && icon(outside.sign)}${outside.degrees !== null && html`<b>${outside.degrees}°</b>`}</p><p>${outside.outlook}</p>${old(outside.oldSince)}</div>`}</header>
    <section><p>${when}</p><h1>${what}</h1>${old(oldSince)}</section><div class="line">${cat(poseOf(now, null, new Date()))}</div>
    <ul>${factsOf(now, mail).map(([sign, text, since]) => html`<li><b>${sign}</b><span>${text}</span>${old(since)}</li>`)}</ul></div>`
}
