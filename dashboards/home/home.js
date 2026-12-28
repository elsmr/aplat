/** Home: what matters at this moment of the day, three things beside it, and the dock. */
import { ageOf, batteryOf, clockOf, dateOf, messageOf } from './things.js'
import { eventsOn } from './time.js'
import { aged, batteryMark, glance, goes, holds, html, icon, leads, old, on, opens, paintAll, pill, plural, ticking, timerName, today } from './parts.js'

const MINUTE = 60_000
const PLACES = 3
const LONG = 20

/** Then tonight's dish is no news any more. */
const isAfterDinner = (part) => ['Evening', 'Night'].includes(part)
const lampsOn = (lamps) => lamps.filter(({ level }) => level > 0)
const dayName = (day, now) => { const days = Math.round((new Date(day.getFullYear(), day.getMonth(), day.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / (24 * 60 * MINUTE)); return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : day.toLocaleDateString('en-GB', { weekday: 'long' }) }

/** The large words, what can be done with them, and the picture when it is about food. Pure. */
export const momentOf = ({ home, says, leaving, timers = [] }, now) => {
  const { part, focus, ground, lamps, moods, mood, isDark, meals } = home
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
  if (focus.isDinner && dinner) return say({ what: dinner.title, picture: dinner.picture ?? null, acts: [dinner.recipe && act(says.food.isCooking ? 'Go on cooking' : 'Start cooking', opens(`Cook:${dinner.recipe}`), 'chef-hat', true)] })
  const isFree = focus.when === ''
  if (part === 'Cooking' && isFree && meals && !meals.tonight) return say({ what: focus.what, acts: [act('Choose a recipe', opens(`Recipes:${now.toLocaleDateString('sv')}`), 'utensils', true)] })

  const on2 = lampsOn(ground)
  if (part === 'Night' && isFree && on2.length && mood !== 'Bed') return say({
    what: `${plural(on2.length, 'lamp')} on`, then: [...new Set(on2.map(({ room }) => home.rooms.find(({ id }) => id === room)?.name))].filter(Boolean).slice(0, 4).join(', '),
    acts: [scene('Bed', 'To bed', true), act('All off', on('setMood', 'Off', 'The lamps stay on'), 'power', !scene('Bed'))],
  })
  const light = isDark && !on2.length && part !== 'Night' && [part === 'Morning' ? 'Morning' : part === 'Evening' ? 'Dining' : 'Cooking'].map((name) => scene(name, 'Lights on', true)).find(Boolean)
  return say({
    label: ['', 'Now', 'Tonight'].includes(focus.when) ? focus.when : `Today at ${focus.when}`, what: focus.what,
    acts: [light, part === 'Morning' && lamps.length > 0 && act('I am leaving', on('leave', 'start', 'The lamps stay on'), 'log-out', !light)],
  })
}

/** "Mushrooms, 4 more" */
const firstOf = ([first = '', ...others]) => (others.length ? `${first}, ${others.length} more` : first)
/** What is worth knowing now, the most important first: `{ sign, title, about, act }`. The weather is not in it: that stands at the top. */
export const glancesOf = ({ home, says, timers, condition, mail = [] }, now, places = PLACES) => {
  const { part, events, focus, groceries, meals } = home
  const known = (sign, title, about, act, oldSince = null) => ({ sign, title, about: oldSince ? ageOf(oldSince, now) : about, act })
  const others = events.filter(({ title, end, start }) => title !== focus.what && (end > now || start > now))
  const nextOne = others.find(({ start, isWhole }) => !isWhole && start > now)
  const whole = eventsOn(others, now).find(({ isWhole }) => isWhole)
  const event = (one) => one && known('calendar-days', one.isWhole ? one.title : `${dayName(one.start, now)} ${clockOf(one.start)}`, one.isWhole ? 'Today' : one.title, leads('Calendar'))
  const buy = groceries && known('shopping-basket', groceries.left ? `${plural(groceries.left, 'thing')} to buy` : 'Nothing to buy', firstOf(groceries.items.filter(({ done }) => !done).map(({ text }) => text)), leads('Groceries'), groceries.oldSince)
  const dinner = meals && (focus.isDinner ? buy : known('utensils', meals.tonight?.title ?? 'No dinner yet', meals.tonight ? 'Tonight' : '', leads('Food'), meals.oldSince))
  /** One that is over is large above. */
  const [timer, ...more] = timers.filter(({ end }) => end > now)
  const clock = timer && known('timer', ticking(timer.end), more.length ? `and ${plural(more.length, 'more timer')}` : timer.name || 'Timer', leads('Clock'))
  const zone = home.zones.find(({ name }) => name.startsWith('bedroom.'))
  const bedroom = zone?.current != null && known('thermometer', `Bedroom ${zone.current}°`, zone.target === null ? 'Heating off' : `Heating ${zone.target}°`, leads(`Heat:${zone.name}`), zone.oldSince)
  const usual = {
    Morning: [event(whole ?? nextOne), dinner], Afternoon: [event(whole), buy, event(nextOne)], Cooking: [buy, event(nextOne)], Evening: [event(nextOne ?? whole), buy], Night: [event(nextOne), bedroom],
  }[part]
  const away = condition.awayName && known('unplug', condition.awayName, 'No answer', leads('Connection'))
  const energy = says.energy && { ...says.energy, ...(home.energy?.oldSince && { about: ageOf(home.energy.oldSince, now) }), act: leads('Energy') }
  /** Without a timer a message has the room of two, with a button of its own. */
  const newest = clock && messageOf(mail, now)
  const message = newest && known('bell', newest.title, newest.when, leads('Messages'))
  const all = [message, clock, away, ...usual].filter(Boolean)
  /** Energy always has a place. */
  return energy ? [...all.slice(0, places - 1), energy] : all.slice(0, places)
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
  const { moods, lamps, ground, meals } = app.home
  const { zone, speaker } = app.says('climate')
  const count = lampsOn(lamps).length
  const icons = [
    moods.length > 0 && ['palette', 'Scenes', 'Scenes'],
    app.home.rooms.length > 0 && ['lightbulb', count ? `${count} on` : 'Off', 'Controls', ground.length > 0 && 'Light:@ground'],
    zone && ['thermometer', zone.current === null ? 'Heating' : `${zone.current}°`, app.home.zones.length > 1 || app.home.air ? 'Climate' : `Heat:${zone.name}`, `Heat:${zone.name}`],
    speaker && ['music', speaker.isOn ? speaker.text : 'Music', 'Music', 'Music'],
    meals && ['utensils', 'Food', 'Food'],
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
        const given = { home: app.home, says: { food: app.says('food'), energy: app.says('energy') }, timers: app.timers, leaving: app.leaving, condition: app.condition, mail: app.mail }
        const { label, what, then, acts, picture, oldSince } = momentOf(given, now)
        const letter = !app.timers.some(({ end }) => end > now) && app.letter()
        const isLong = typeof what === 'string' && what.length > LONG
        return html`<button class="time" ${leads('Clock')} ${holds('Digits')} ${app.says('time').font} data-live="clock">${clockOf(now)}</button><button class="date" ${leads(calendar ? 'Calendar' : 'Clock')} ${today()}>${dateOf(now)}</button>
          ${outside && html`<button class="outside" ${leads('Weather')}><span>${outside.sign && icon(outside.sign, 132)}${outside.degrees !== null && html`<b>${outside.degrees}°</b>`}</span><span>${old(outside.oldSince) || outside.outlook}</span></button>`}
          <section class="moment ${picture && 'pictured'}" ${today()}><p>${label}</p><h1 class="${isLong && 'long'}">${what}</h1><p>${aged(then, oldSince)}</p>${acts.length > 0 && html`<div class="pills">${acts.map(({ text, act, sign, isDark }) => pill(text, act, { sign, isDark }))}</div>`}</section>
          ${picture && html`<canvas class="dish photo"></canvas>`}<div class="line">${!picture && cat(poseOf(app.home, app.leaving, now))}</div>
          <div class="glances" ${today()}>${letter}${glancesOf(given, now, letter ? 1 : PLACES).map(({ sign, title, about, act }) => glance(sign, title, about, act))}</div>`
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
  return html`<div class="read"><header><div><p class="day">${day}</p><p>${date.join(' ')}${power && html`<span class="power">${batteryMark(power, 28)}</span>`}</p></div>
    ${outside && html`<div class="weather"><p>${outside.sign && icon(outside.sign)}${outside.degrees !== null && html`<b>${outside.degrees}°</b>`}</p><p>${outside.outlook}</p>${old(outside.oldSince)}</div>`}</header>
    <section><p>${when}</p><h1>${what}</h1>${old(oldSince)}</section><div class="line">${cat(poseOf(now, null, new Date()))}</div>
    <ul>${factsOf(now, mail).map(([sign, text, since]) => html`<li><b>${sign}</b><span>${text}</span>${old(since)}</li>`)}</ul></div>`
}
