/** Food: tonight, the week, recipes, cooking and groceries. Everything of Norish. */
import { aged, field, holds, html, icon, old, on, opens, option, pager, paintAll, pill, plural, pressed, round, shortOf, textOf, today } from './parts.js'

const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** `day` is as Norish writes it, like 2026-12-28. */
export const weekFrom = (now) => Array.from({ length: 7 }, (_, later) => {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + later)
  const [short, long] = ['short', 'long'].map((weekday) => at.toLocaleDateString('en-GB', { weekday }))
  return { day: at.toLocaleDateString('sv'), short, date: at.getDate(), name: later ? long : 'tonight' }
})
const dinnersOn = (planned, day) => (planned ?? []).filter((one) => one.date === day && one.slot === 'Dinner')
/** A note, like "Pizza at Anna's", only when there is no recipe. */
export const dinnerOn = (planned, day) => { const all = dinnersOn(planned, day); return all.find(({ recipeId }) => recipeId) ?? all[0] ?? null }

/** Of a list and of a whole recipe. */
export const minutesOf = ({ totalMinutes, prepMinutes, cookMinutes }) => totalMinutes || (prepMinutes ?? 0) + (cookMinutes ?? 0) || null
export const lengthOf = (minutes) => (!minutes ? 'No time given' : minutes < 100 ? `${minutes} min` : [`${Math.floor(minutes / 60)} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' '))

const ALL = 'All'
const QUICK = 'Under 30 min'
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)
const tagsOf = ({ tags }) => (tags ?? []).map(({ name }) => name)
/** What most recipes are called, so it is in the words of this kitchen. What does not fit on the line is not seen. */
export const filtersOf = (recipes) => {
  const counts = recipes.flatMap(tagsOf).reduce((all, tag) => ({ ...all, [tag]: (all[tag] ?? 0) + 1 }), {})
  return [ALL, QUICK, ...Object.entries(counts).filter(([, count]) => count > 1).toSorted(([, a], [, b]) => b - a).slice(0, 8).map(([tag]) => tag)]
}
const fits = (filter) => (recipe) => filter === ALL || (filter === QUICK ? minutesOf(recipe) !== null && minutesOf(recipe) <= 30 : tagsOf(recipe).includes(filter))
/** First what has the words in its name, then in its tags. `others` are those that Norish found, in the ingredients. */
export const hitsIn = (recipes, query, filter = ALL, others = []) => {
  const words = plain(query).split(/\s+/)
  const has = (text) => words.every((word) => plain(text).includes(word))
  const named = recipes.filter(({ name }) => has(name))
  const tagged = recipes.filter((one) => !named.includes(one) && has(`${one.name} ${tagsOf(one).join(' ')}`))
  const known = [...named, ...tagged]
  return [...known, ...others.filter(({ id }) => !known.some((one) => one.id === id))].filter(fits(filter))
}

const UNITS = { gram: 'g', kilogram: 'kg', milliliter: 'ml', centiliter: 'cl', deciliter: 'dl', liter: 'l', tablespoon: 'tbsp', teaspoon: 'tsp', ounce: 'oz', pound: 'lb', centimeter: 'cm', piece: '' }
const MANY = { ...Object.fromEntries(['bottle', 'can', 'clove', 'cup', 'fillet', 'handful', 'head', 'package', 'sheet', 'sprig', 'stalk'].map((unit) => [unit, `${unit}s`])), bunch: 'bunches', leaf: 'leaves', pinch: 'pinches' }
const unitOf = (unit, amount) => UNITS[unit] ?? (amount > 1 ? MANY[unit] : null) ?? unit?.replaceAll('_', ' ')
const PARTS = [[1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']]
export const amountOf = (value) => {
  const whole = Math.floor(value)
  const part = value < 20 && PARTS.find(([size]) => Math.abs(value - whole - size) < 0.01)?.[1]
  const exact = value < 1 ? 100 : value < 20 ? 10 : 1
  return part ? `${whole || ''}${part}` : String(Math.round(value * exact) / exact)
}
/** Nobody takes a third of an egg. As it stands in the recipe it stays. */
const COUNTED = ['piece', 'bottle', 'can', 'clove', 'fillet', 'head', 'leaf', 'package', 'sheet', 'sprig', 'stalk', 'bunch']
export const amountFor = (amount, unit, times) => (times !== 1 && (!unit || COUNTED.includes(unit)) ? Math.max(0.5, Math.round(amount * times * 2) / 2) : amount * times)
/** Without what stands between brackets, which is often longer than the name. */
export const briefOf = (name) => name.replace(/\([^()]*\)/g, '').replace(/\([^()]*\)/g, '').replace(/\s+/g, ' ').replace(/ ([,.;])/g, '$1').trim() || name
const isTitle = ({ ingredientName }) => ingredientName.startsWith('#')
const untitled = (text) => text.replace(/^#+\s*/, '')
const ingredient = (line, times, isBrief) => {
  const { ingredientName: name, amount, amountMax, unit } = line
  if (isTitle(line)) return html`<p class="part">${untitled(name)}</p>`
  const amounts = [...new Set([amount, amountMax].filter(Boolean).map((one) => amountOf(amountFor(one, unit, times))))].join('–')
  return html`<p>${amounts && html`<b>${amounts} ${unitOf(unit, amountFor(amountMax ?? amount, unit, times))}</b> `}${isBrief ? briefOf(name) : name}</p>`
}

/** How a shop sells it. Two spoons of oil are a bottle of oil. */
const SOLD = ['gram', 'kilogram', 'milliliter', 'centiliter', 'deciliter', 'liter', 'piece', 'bunch', 'can', 'bottle', 'package', 'head']
/** What goes on the list of groceries for so many people. */
export const shoppingFor = ({ recipeIngredients: lines }, times = 1) => lines.filter((line) => !isTitle(line)).map(({ ingredientName, amount, amountMax, unit }) => {
  const isSold = Boolean(amount) && (!unit || SOLD.includes(unit))
  return { name: briefOf(ingredientName).split(/[,;]/)[0].trim(), amount: isSold ? Math.round(amountFor(amountMax ?? amount, unit, times) * 100) / 100 : null, unit: isSold ? unit ?? null : null }
}).filter(({ name }) => name)

/** In letters, what can be read from the stove. */
const MOST_FOR_STEP = 340
const joined = (parts) => parts.reduce((all, part) => (all.length && all.at(-1).length + part.length < MOST_FOR_STEP ? [...all.slice(0, -1), `${all.at(-1)} ${part}`] : [...all, part]), [])
/** A long step becomes a few short ones, cut between sentences. A step that is only a title comes above those after it. Norish writes a link to another recipe as [name](id:...). */
export const stepsOf = ({ steps }) => steps.map(({ step }) => step.replace(/\[([^\]]*)\]\(id:[^)]*\)/g, '$1').trim()).filter(Boolean).reduce(({ title, all }, text) => {
  if (text.startsWith('#')) return { title: untitled(text), all }
  const sentences = text.split(/(?<=[.!?]\)?)\s+(?=[\p{Lu}(])/u).flatMap((one) => (one.length > MOST_FOR_STEP ? joined(one.split(/\s+/)) : [one]))
  return { title, all: [...all, ...joined(sentences).map((one) => ({ title, text: one }))] }
}, { title: null, all: [] }).all
/** Longer than this is waiting, not cooking. */
const LONGEST = 12 * 60
const TIME = /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|à|to|tot|or|of)\s*\d+(?:[.,]\d+)?)?\s*(?:(min(?:uten|uut|utes?)?)|h(?:ours?|rs?)?|u(?:ur|ren)?)(?!\p{L})/giu
/** In minutes, the shortest of "8 to 10 minutes": one looks again then. */
export const timesIn = (text) => [...new Set([...text.matchAll(TIME)].map(([, count, isMinutes]) => Math.round(Number(count.replace(',', '.')) * (isMinutes ? 1 : 60))))].filter((one) => one > 0 && one <= LONGEST).slice(0, 3)

/** Whether a line of the list, like "2 l oat milk", is about this. "Milk" is something else. */
const isAbout = (name) => ({ text }) => plain(text).endsWith(plain(name)) && /^(\d\S*\s+(\S+\s+)?)?$/.test(plain(text).slice(0, -plain(name).length).trimStart())
/** While someone types, what was added just now comes first, also when the list does not have it yet. */
export const groceriesNow = (items, added) => {
  const first = added.map((name) => items.find(isAbout(name)) ?? { id: null, text: name, done: false })
  return [...first, ...items.filter((one) => !first.includes(one))]
}
/** What was in the basket when someone came goes last. What is ticked now stays in its place, under the finger. */
export const boughtLast = (items, ticked) => [...items.filter(({ id }) => !ticked.includes(id)), ...items.filter(({ id }) => ticked.includes(id))]
/** Two when they fit beside each other, like in "3 things to buy". */
const firstOf = ([first, second]) => (!first ? '' : second && first.length + second.length < 18 ? `${first}, ${second}` : first)

const HOUR = 3600
const DAY = 24 * HOUR
/** As many as Norish gives at once. */
const AT_ONCE = 200
const MOST_LISTS = 5
/** In ms without a letter: then it is worth a request. */
const STOPPED = 500
/** What is asked. With `true` at the end it is kept, and not asked again after every change in Norish. */
const ASK = {
  planned: ([{ day: from }, ...later]) => ['norish', 'get_planned_recipes', { from, to: later.at(-1).day }, 600],
  list: (cursor) => ['norish', 'search_recipes', { limit: AT_ONCE, cursor }, HOUR, true],
  search: (search) => ['norish', 'search_recipes', { search, limit: 50 }, HOUR, true],
  recipe: (id) => ['norish', 'get_recipe', { id }, DAY, true],
  picture: (path) => ['norish', 'get_picture', { path }, 30 * DAY, true],
}
const MOST_PEOPLE = 24
/** What was kept can be from another version of this page. `count` is null for a recipe that does not say for how many it is. */
const isCooking = ({ id, step, day, count }) => typeof id === 'string' && Number.isInteger(step) && step >= 0 && typeof day === 'string' && (count === null || (Number.isFinite(count) && count > 0))
const ON_PAGE = { recipes: 8, groceries: 14 }
const WHILE_TYPING = { recipes: 4, groceries: 6 }
/** From large to small, for a step that has to fit. */
const SIZES = [80, 72, 64, 58, 52, 48, 44, 40]
const COLUMN_GAP = 40

/** The part of a list that shows. */
const partOf = (all, most, at) => {
  const count = Math.max(1, Math.ceil(all.length / most))
  const now = Math.min(at, count - 1)
  return { at: now, count, shown: all.slice(now * most, (now + 1) * most) }
}

/** What a view gives and gets is in `views.js`. A page about a recipe has its id, and the day when it is chosen for one: `Recipe:12 2026-12-29`. */
export const food = (app) => {
  let settling = null
  /** What Apps looks for, and since when. */
  let looking = { text: '', since: 0 }

  const answerTo = (ask) => app.answer(ask)
  const call = (action, input) => app.aplat.call('norish', action, input)
  const week = () => weekFrom(new Date())
  const planned = () => answerTo(ASK.planned(week()))
  /** A change shows at once, and until the plan came again after it. */
  const wishFor = (day) => { const wish = app.my.wishes[day]; return wish && (wish.isBusy || wish.at === planned().at) ? wish : null }
  const dinnerFor = (day) => { const wish = wishFor(day); return wish ? wish.dinner : dinnerOn(planned().answer, day) }
  const nameOf = ({ recipeName, title }) => recipeName ?? title

  const lists = () => {
    const more = (cursor, left) => { const list = answerTo(ASK.list(cursor)); return [list, ...(list.answer?.nextCursor && left > 1 ? more(list.answer.nextCursor, left - 1) : [])] }
    return more(0, MOST_LISTS)
  }
  const recipes = () => lists().flatMap(({ answer }) => answer?.recipes ?? [])
  const names = () => recipes().map(({ name }) => name)
  const total = () => lists()[0].answer?.total
  /** What is known of a recipe before it is there itself: its name, picture and time. */
  const known = (id) => {
    const whole = answerTo(ASK.recipe(id)).answer
    const row = planned().answer?.find((one) => one.recipeId === id)
    const listed = recipes().find((one) => one.id === id)
    const meal = app.home.meals?.tonight?.recipe === id ? app.home.meals.tonight : null
    return {
      name: whole?.name ?? listed?.name ?? row?.recipeName ?? meal?.title ?? '', image: listed?.image ?? row?.recipeImage ?? whole?.images?.[0]?.image ?? meal?.picture ?? null,
      servings: whole?.servings ?? listed?.servings ?? row?.servings ?? meal?.people ?? null, minutes: minutesOf(whole ?? {}) ?? minutesOf(listed ?? {}),
    }
  }
  const tonight = () => {
    const [{ day }] = week()
    if (!planned().answer && !wishFor(day)) { const meal = app.home.meals?.tonight; return meal && { title: meal.title, recipe: meal.recipe, people: meal.people, image: meal.picture } }
    const dinner = dinnerFor(day)
    return dinner && { title: nameOf(dinner), recipe: dinner.recipeId, people: dinner.servings, image: dinner.recipeImage }
  }

  const search = () => plain(app.my.search)
  const hits = () => hitsIn(recipes(), app.my.query, app.my.filter, search() && search() === plain(app.my.query) ? answerTo(ASK.search(search())).answer?.recipes : [])
  const isTyping = (name) => Boolean(app.isTyping(name))
  const hitsNow = () => partOf(hits(), (isTyping('recipes') ? WHILE_TYPING : ON_PAGE).recipes, isTyping('recipes') ? 0 : app.my.part)
  const peopleFor = (id) => (app.my.people?.id === id ? app.my.people.count : cooking()?.id === id && cooking().count ? cooking().count : known(id).servings)
  const timesFor = (id) => { const { servings } = known(id); return servings ? peopleFor(id) / servings : 1 }

  const picture = (path) => (path ? answerTo(ASK.picture(path)) : null)
  /** One that fails is tried again every quarter of an hour. Following it would cost a request every minute, of the 500 an hour that all of us have together. */
  const isWorthAsking = (path) => !picture(path)?.problem || new Date().getMinutes() % 15 === 0
  /** All at once, so that the screen changes once. */
  const pictured = (images) => {
    const isWaiting = images.some((path) => { const now = picture(path); return now && !now.answer && !now.problem })
    return (path) => (!isWaiting && picture(path)?.answer ? html`<canvas class="photo" data-photo="${path}"></canvas>` : html`<i class="photo">${icon('utensils', 96)}</i>`)
  }
  const ingredients = (id, isBrief) => {
    const lines = answerTo(ASK.recipe(id)).answer?.recipeIngredients ?? []
    return html`<div class="parts ${lines.length > 8 && 'many'}" data-at="${app.my.sheet}">${lines.map((line) => ingredient(line, timesFor(id), isBrief))}</div>`
  }
  /** While something is not there, or why it does not come. */
  const waiting = ({ problem }, what) => html`<p><b>${problem ? `${what} did not come` : 'One moment'}</b></p>${problem && html`<p>${problem}</p>`}`

  /** What someone was doing yesterday is over: this page can stay open for weeks. */
  const ofToday = (one) => (one?.day === week()[0].day ? one : null)
  const cooking = () => ofToday(app.my.cooking)
  /** Kept, with for how many it is, so that a page that starts again in the middle of it goes on at the same step. */
  const cookNow = (id, step) => {
    const now = { id, step, day: week()[0].day, count: peopleFor(id) }
    app.keep?.('cooking', now)
    app.set({ cooking: now, showsParts: false, sheet: 0 })
  }
  const cookText = (id) => (cooking()?.id === id ? 'Go on cooking' : 'Start cooking')
  const cook = (id) => pill(cookText(id), html`${opens(`Cook:${id}`)} data-fails="The steps did not open"`, { sign: 'chef-hat', isDark: true })
  const aboutOf = (about) => { const [id, day] = about.split(' '); return { id, day } }
  const dayName = (day) => week().find((one) => one.day === day)?.name ?? 'that day'

  const asDinner = (id) => { const { name, image, servings } = known(id); return { recipeId: id, recipeName: name, recipeImage: image, servings } }
  /** A second tap gives back what it is instead of. */
  const aboutDay = (day, dinner, id) => { const before = dinner?.recipeId === id && app.my.replaced[day]; return before ? `Instead of ${nameOf(before)}` : dinner ? nameOf(dinner) : 'Nothing planned' }
  /** Takes off what was there only when the new one is planned. Notes stay: nobody could put them back. */
  const plan = async (day, dinner) => {
    if (wishFor(day)) return
    if (!planned().answer) throw new Error('The plan of this week is not there yet.')
    const before = dinnersOn(planned().answer, day).filter(({ recipeId }) => recipeId)
    const note = dinnersOn(planned().answer, day).find(({ recipeId }) => !recipeId) ?? null
    const wish = { dinner: dinner ?? note, isBusy: true }
    const say = (one) => app.set({ wishes: { ...app.my.wishes, [day]: one } })
    say(wish)
    try {
      if (dinner) await call('plan_recipe', { recipeId: dinner.recipeId, date: day, slot: 'Dinner' })
      for (const { id, version } of before) await call('unplan_recipe', { id, version })
      say({ ...wish, isBusy: false, at: planned().at })
    } catch (error) {
      say(null)
      throw error
    }
  }
  const stopSettling = () => { clearTimeout(settling); settling = null }
  const find = (query) => {
    stopSettling()
    app.set({ query, part: 0 })
    settling = setTimeout(() => { settling = null; app.set({ search: query }) }, STOPPED)
  }
  const pageNow = () => (app.page.about ? aboutOf(app.page.about) : {})

  const heading = (day) => html`<b>${day.short}</b>`
  const weekRow = (one) => {
    const dinner = dinnerFor(one.day)
    if (!dinner?.recipeId) return html`<button class="planned" ${opens(`Recipes:${one.day}`)} data-fails="The recipes did not open">${heading(one)}${dinner ? html`<span>${nameOf(dinner)}</span>` : html`${icon('plus', 44)}<span>Plan something</span>`}</button>`
    return html`<button class="planned" ${opens(`Recipe:${dinner.recipeId}`)} ${holds(`Plan:${dinner.recipeId}`)} data-fails="The recipe did not open">${heading(one)}<span class="${nameOf(dinner).length > 30 && 'small'}">${nameOf(dinner)}</span></button>`
  }
  const hit = (photo, day) => ({ id, name, image, ...recipe }) => html`<button class="hit" ${opens(`Recipe:${[id, day].filter(Boolean).join(' ')}`)} ${!day && holds(`Plan:${id}`)} data-fails="The recipe did not open">${photo(image)}<span><b>${name}</b><small>${lengthOf(minutesOf(recipe))}</small></span></button>`

  const paintPhotos = (page) => paintAll(page, 'canvas[data-photo]', [...page.querySelectorAll('canvas[data-photo]')].map(({ dataset }) => picture(dataset.photo)?.answer), app.aplat?.screen?.shades)
  /** Columns that do not fit turn, with a pager in `.sheets`. An empty column at the end lets the last one come first. */
  const turnParts = (page) => {
    const parts = page.querySelector('.parts')
    if (!parts) return
    const wide = parts.clientWidth + COLUMN_GAP
    const count = Math.ceil((parts.scrollWidth - 8) / wide)
    const at = Math.min(app.my.sheet, count - 1)
    parts.scrollLeft = at * wide
    if (parts.scrollLeft < at * wide) {
      parts.insertAdjacentHTML('beforeend', '<p class="end"></p>')
      parts.scrollLeft = at * wide
    }
    page.querySelector('.sheets').innerHTML = textOf(pager(at, count, (to) => on('sheet', to)))
  }
  const fitStep = (page) => {
    const step = page.querySelector('.step')
    if (step) SIZES.some((size) => { step.style.fontSize = `${size}px`; return step.offsetHeight <= step.parentElement.clientHeight })
  }
  const hint = () => (app.page.name === 'Recipes' ? 'Name, ingredient or kitchen' : total() ? `Search ${plural(total(), 'recipe')}` : 'Search recipes')
  /** The field goes along from page to page with what was typed in it. */
  const freshField = ({ ownerDocument }) => {
    const input = ownerDocument.querySelector('input[name=recipes]')
    if (!input) return
    input.placeholder = hint()
    if (input !== ownerDocument.activeElement) input.value = app.page.name === 'Recipes' ? app.my.query : ''
  }

  const isThere = () => app.home.meals !== null
  const pages = {
    Food: {
      isThere,
      aside: () => field('recipes', { hint: hint(), sign: 'search', type: 'search', words: names() }),
      draw: () => {
        const dinner = tonight()
        const { answer, problem, at } = planned()
        const minutes = dinner?.recipe && known(dinner.recipe).minutes
        const isKnown = answer || week().some(({ day }) => wishFor(day))
        return html`<section class="tonight" ${today()}>${dinner ? html`${dinner.recipe ? html`<button ${opens(`Recipe:${dinner.recipe}`)} data-fails="The recipe did not open">${pictured([dinner.image])(dinner.image)}</button>` : pictured([])(null)}
            <p>Tonight</p><h2>${dinner.title}</h2><p>${aged(capital([minutes && lengthOf(minutes), dinner.people && `for ${dinner.people}`].filter(Boolean).join(', ')), app.home.meals.oldSince)}</p>${dinner.recipe && cook(dinner.recipe)}`
          : html`<house-cat class="cat" pose="rest-2" still></house-cat><p>Tonight</p><h2>No dinner planned</h2><p>${old(app.home.meals.oldSince)}</p>${pill('Choose a recipe', html`${opens(`Recipes:${week()[0].day}`)} data-fails="The recipes did not open"`, { sign: 'utensils', isDark: true })}`}</section>
          <section class="week" ${today()}><h2>This week${problem && answer && old(at, ' ')}</h2>${isKnown ? week().map(weekRow) : waiting({ problem }, 'The plan')}</section>
          <div class="acts">${app.home.groceries && pill(app.home.groceries.left ? `${app.home.groceries.left} to buy` : 'Groceries', html`${opens('Groceries')} data-fails="Groceries did not open"`, { sign: 'shopping-basket' })}${pill('All recipes', html`${opens('Recipes')} data-fails="The recipes did not open"`)}</div>`
      },
      drawn: (page) => { freshField(page); paintPhotos(page) },
    },
    Recipes: {
      isThere,
      title: (day) => (day ? `Recipe for ${dayName(day)}` : 'Recipes'),
      opened: () => { stopSettling(); app.set({ query: '', search: '', filter: ALL, part: 0 }) },
      draw: (day) => {
        const { shown, at, count } = hitsNow()
        const [first] = lists()
        const isBusy = settling || (search() && !answerTo(ASK.search(search())).answer && !answerTo(ASK.search(search())).problem)
        const photo = pictured(shown.map(({ image }) => image))
        return html`${field('recipes', { hint: hint(), sign: 'search', type: 'search', value: app.my.query, words: names() })}
          ${!isTyping('recipes') && html`<div class="filters">${filtersOf(recipes()).map((one) => html`<button class="pill" ${on('filter', one)} ${pressed(app.my.filter === one)}>${capital(one)}</button>`)}</div>`}
          <div class="hits ${isTyping('recipes') && 'typing'}">${shown.length ? shown.map(hit(photo, day)) : html`<div>${!first.answer ? waiting(first, 'The recipes') : html`<h2>${isBusy ? 'One moment' : 'Nothing found'}</h2>`}</div>`}</div>
          ${!isTyping('recipes') && html`<div class="turn">${pager(at, count, (to) => on('part', to))}</div>`}`
      },
      drawn: (page) => { freshField(page); paintPhotos(page) },
    },
    Recipe: {
      isThere,
      opened: () => app.set({ sheet: 0 }),
      draw: (about) => {
        const { id, day } = aboutOf(about)
        const { name, image, minutes } = known(id)
        const { answer, problem } = answerTo(ASK.recipe(id))
        const people = peopleFor(id)
        const buying = ofToday(app.my.bought[id])
        const buy = () => (buying?.isDone ? pill('On the list', html`${opens('Groceries')} data-fails="Groceries did not open"`, { sign: 'shopping-basket' })
          : pill(buying?.isBusy ? 'Adding…' : 'Add to groceries', on('buy', id, 'Not all of it is on the list'), { sign: 'shopping-basket' }))
        return html`<div class="look">${pictured([image])(image)}<div><p>${people && html`<b>For ${people}</b><br>`}${(answer || minutes) && lengthOf(minutes)}</p>${people && html`<div class="people">${round('minus', 'For fewer people', on('people', -1))}${round('plus', 'For more people', on('people', 1))}</div>`}</div></div>
          <div class="what"><h1 class="${name.length > 32 && 'small'}">${name}</h1>${answer ? ingredients(id, true) : waiting({ problem }, 'The recipe')}</div><div class="sheets"></div>
          <div class="acts">${day ? pill(`Plan for ${dayName(day)}`, on('planHere', about, `This is not planned for ${dayName(day)}`), { sign: 'calendar-plus', isDark: true })
            : html`${answer?.steps.length > 0 && cook(id)}${pill('Plan', html`${opens(`Plan:${id}`)} data-fails="The plan did not open"`, { sign: 'calendar-plus' })}${answer && app.home.groceries && buy()}`}</div>`
      },
      drawn: (page) => { turnParts(page); paintPhotos(page) },
    },
    Plan: {
      isThere,
      opened: () => app.set({ replaced: {} }),
      draw: (id) => html`<div class="choice"><h2>${known(id).name}</h2>${planned().answer ? week().map(({ day, short, date }) => { const dinner = dinnerFor(day); return option(`${short} ${date}`, aboutDay(day, dinner, id), dinner?.recipeId === id, on('plan', day, 'The plan did not change')) }) : waiting(planned(), 'The plan')}</div>`,
    },
    Cook: {
      isThere, hasTimers: true, back: ['x', 'Stop'],
      title: (id) => known(id).name || 'Cooking',
      opened: (id) => cookNow(id, cooking()?.id === id ? cooking().step : 0),
      draw: (id) => {
        const whole = answerTo(ASK.recipe(id))
        if (!whole.answer) return html`<div class="text">${waiting(whole, 'The recipe')}</div>`
        const steps = stepsOf(whole.answer)
        const at = Math.min(cooking()?.step ?? 0, Math.max(0, steps.length - 1))
        const { title, text } = steps[at] ?? { title: null, text: 'This recipe has no steps.' }
        const isLast = at >= steps.length - 1
        const timers = app.timerChips()
        const times = timesIn(text)
        const isFull = timers.length + times.length > 3
        const hasTimers = timers.length + times.length > 0
        return html`<ol class="progress">${steps.map((_, i) => html`<li class="${i <= at && 'full'}"></li>`)}</ol>
          <div class="where"><p><b>Step ${at + 1} of ${Math.max(1, steps.length)}</b>${title}</p><div class="sheets"></div>${pill(app.my.showsParts ? 'Back to the step' : 'Ingredients', on('parts'))}</div>
          <div class="text ${hasTimers && 'less'}">${app.my.showsParts ? ingredients(id, false) : html`<p class="step">${text}</p>`}</div>
          ${hasTimers && html`<div class="timers">${timers}${times.slice(0, Math.max(1, 5 - timers.length)).map((minutes) => pill(`${isFull ? '' : 'Start '}${lengthOf(minutes)}`, on('timer', minutes), { sign: 'timer' }))}</div>`}
          <div class="steps">${at > 0 && html`<button ${on('step', at - 1)}>${icon('chevron-left', 72)}Before</button>`}${isLast ? html`<button class="next" ${on('done')}>Done${icon('check', 80)}</button>` : html`<button class="next" ${on('step', at + 1)}>Next step${icon('chevron-right', 80)}</button>`}</div>`
      },
      drawn: (page) => { turnParts(page); fitStep(page) },
    },
    Groceries: {
      isThere: () => app.home.groceries !== null,
      opened: () => app.set({ added: [], shelf: 0, ticked: app.home.groceries.items.filter(({ done }) => done).map(({ id }) => id) }),
      aside: () => old(app.home.groceries.oldSince),
      draw: () => {
        const items = boughtLast(app.home.groceries.items, app.my.ticked)
        const isNow = isTyping('groceries')
        const { shown, at, count } = partOf(isNow ? groceriesNow(items, app.my.added) : items, (isNow ? WHILE_TYPING : ON_PAGE).groceries, isNow ? 0 : app.my.shelf)
        const dinner = tonight()?.recipe && answerTo(ASK.recipe(tonight().recipe)).answer
        const missing = (dinner ? shoppingFor(dinner) : []).map(({ name }) => name).filter((name) => !items.some(isAbout(name)))
        const words = [...new Set([...missing, ...items.filter(({ done }) => done).map(({ text }) => text)])]
        return html`${field('groceries', { hint: 'Add something', sign: 'plus', act: 'Add', isMany: true, words })}
          <div class="list">${shown.map(({ id, text, done }) => option(text, '', done, id && on('tick', id, `${text.slice(0, 20)} did not change`), { isBox: true }))}</div>${!items.length && !app.my.added.length && html`<h2 class="none">Nothing to buy</h2>`}
          ${!isNow && html`<div class="turn">${pager(at, count, (to) => on('shelf', to))}</div>`}`
      },
    },
  }

  const picturesNow = () => {
    const { name } = app.page
    const id = pageNow().id
    if (name === 'Recipes') return settling ? [] : hitsNow().shown.map(({ image }) => image)
    if (name === 'Recipe') return [known(id).image]
    if (name === 'Apps' && looking.text && Date.now() - looking.since > STOPPED) return hitsIn(recipes(), looking.text).slice(0, 6).map(({ image }) => image)
    return []
  }
  return {
    pages, thing: 'meals',
    state: { query: '', search: '', filter: ALL, part: 0, people: null, cooking: app.kept?.('cooking', isCooking) ?? null, showsParts: false, sheet: 0, shelf: 0, added: [], ticked: [], bought: {}, wishes: {}, replaced: {} },
    apps: () => [app.home.meals && ['Food', 'utensils'], app.home.groceries && ['Groceries', 'shopping-basket']].filter(Boolean),
    says: () => {
      const dinner = tonight()
      const names = (app.home.groceries?.items ?? []).filter(({ done }) => !done).map(({ text }) => text)
      return {
        dinner: dinner && { title: dinner.title, recipe: dinner.recipe, people: dinner.people, minutes: dinner.recipe ? known(dinner.recipe).minutes : null, picture: picture(dinner.image)?.answer ?? null },
        isCooking: Boolean(dinner?.recipe) && cooking()?.id === dinner.recipe,
        toBuy: names.length ? [`${plural(names.length, 'thing')} to buy`, firstOf(names)] : ['Nothing to buy', 'The list is empty'],
      }
    },
    finds: (text) => {
      if (text !== looking.text) looking = { text, since: Date.now() }
      return !plain(text) ? [] : hitsIn(recipes(), text).slice(0, 6).map(({ id, name, image, ...recipe }) => ({ sign: 'utensils', picture: picture(image)?.answer ?? null, title: name, about: lengthOf(minutesOf(recipe)), act: opens(`Recipe:${id}`) }))
    },
    asks: () => {
      if (!app.home.meals) return []
      const { name } = app.page
      const dinner = tonight()
      const about = ['Recipe', 'Plan', 'Cook'].includes(name) ? pageNow().id : null
      const all = lists()
      return [
        ASK.planned(week()),
        ...['Food', 'Recipes', 'Apps'].includes(name) ? all.map((_, i) => ASK.list(i ? all[i - 1].answer.nextCursor : 0)) : [],
        name === 'Recipes' && search() && ASK.search(search()),
        ...[...new Set([dinner?.recipe, about])].map((id) => id && ASK.recipe(id)),
        ...[...new Set([dinner?.image, ...picturesNow()])].map((path) => path && isWorthAsking(path) && ASK.picture(path)),
      ]
    },
    focused: { recipes: () => { if (app.page.name === 'Food') app.open('Recipes') } },
    typed: {
      recipes: (text) => {
        if (app.page.name === 'Food') app.open('Recipes')
        find(text)
      },
    },
    fails: { groceries: (name) => `${name} is not on the list` },
    entered: {
      recipes: (text) => {
        stopSettling()
        app.set({ query: text, search: text, part: 0 })
      },
      groceries: async (name) => {
        const without = () => app.my.added.filter((one) => one !== name)
        app.set({ added: [name, ...without()] })
        try {
          await call('add_grocery', { name })
        } catch (error) {
          app.set({ added: without() })
          throw error
        }
      },
    },
    does: {
      filter: (filter) => app.set({ filter, part: 0 }),
      part: (at) => app.set({ part: Number(at) }),
      sheet: (at) => app.set({ sheet: Number(at) }),
      shelf: (at) => app.set({ shelf: Number(at) }),
      people: (by) => { const { id } = pageNow(); app.set({ people: { id, count: Math.min(MOST_PEOPLE, Math.max(1, peopleFor(id) + Number(by))) }, sheet: 0 }) },
      parts: () => app.set({ showsParts: !app.my.showsParts, sheet: 0 }),
      step: (at) => cookNow(pageNow().id, Number(at)),
      done: () => { app.keep?.('cooking', null); app.set({ cooking: null }); app.back() },
      timer: (minutes) => app.addTimer(minutes, `${shortOf(known(pageNow().id).name)}, step ${(cooking()?.step ?? 0) + 1}`),
      /** Goes back at once to where the day was chosen. When it fails, the reason comes there. */
      planHere: (about) => {
        const { id, day } = aboutOf(about)
        const isPlanned = plan(day, asDinner(id))
        app.back()
        if (app.page.name === 'Recipes') app.back()
        return isPlanned
      },
      /** A second tap on a day gives back what was there. */
      plan: (day) => {
        const { id } = pageNow()
        const now = dinnerFor(day)
        if (wishFor(day)) return
        if (now?.recipeId === id) return plan(day, app.my.replaced[day] ?? null)
        app.set({ replaced: { ...app.my.replaced, [day]: now?.recipeId ? now : null } })
        return plan(day, asDinner(id))
      },
      /** One by one, as Norish wants it. What went well is not added again when someone tries again. */
      buy: async (id) => {
        const { isBusy, count = 0 } = ofToday(app.my.bought[id]) ?? {}
        if (isBusy) return
        const say = (one) => app.set({ bought: { ...app.my.bought, [id]: { ...one, day: week()[0].day } } })
        const things = shoppingFor(answerTo(ASK.recipe(id)).answer, timesFor(id))
        say({ isBusy: true, count })
        for (const [i, thing] of things.entries()) {
          if (i < count) continue
          try {
            await call('add_grocery', thing)
          } catch (error) {
            say({ isBusy: false, count: i })
            throw error
          }
        }
        say({ isBusy: false, isDone: true, count: things.length })
      },
      tick: (id) => {
        const { done } = app.home.groceries.items.find((one) => one.id === id)
        return app.wish(`groceries ${id}`, !done, () => app.source.act('groceries', 'tick', { item: id, done: !done }))
      },
    },
  }
}
