/** Food: tonight, the week, recipes, cooking and groceries. Everything of Norish. */
import { aged, field, holds, html, icon, old, on, opens, option, paintAll, pill, plural, pressed, round, shortOf, tabs, today } from './parts.ts'
import type { Html, Part } from './parts.ts'
import type { Answer, App, Ask, Page, Says, View } from './views.ts'

/** What this page reads of the answers of Norish. */
type Times = { totalMinutes?: number | null, prepMinutes?: number | null, cookMinutes?: number | null }
type Listed<Id = string> = Times & { id: Id, name: string, image?: string | null, servings?: number | null, tags?: readonly { name: string }[] | null }
type Line = { ingredientName: string, amount: number | null, amountMax?: number | null, unit?: string | null, order?: number }
type Step = { step: string, stepIngredients?: readonly { ingredientOrder: number, share?: number | null, order: number }[] | null }
type Recipe = Listed & { images?: readonly { image: string }[] | null, recipeIngredients: readonly Line[], steps: readonly Step[] }
type Found = { recipes: readonly Listed[], nextCursor: number | null }
/** A note has a title and no recipe. */
type Meal = { recipeId: string | null, title?: string | null, recipeName: string | null, recipeImage: string | null, servings: number | null }
export type Planned = Meal & { id: string, version: number, date: string, slot: string }
/** A question with what its answer is. */
type Of<T> = Ask & { readonly gives?: T }
type Got<T> = Omit<Answer, 'answer'> & { answer: T | null }

type Day = ReturnType<typeof weekFrom>[number]
type Use = ReturnType<typeof usesOf>[number]
type Short = { title: string | null, text: string, uses: readonly Use[] }
/** What was done with a recipe on a `day`, which counts for that day only. */
type Cooking = { id: string, step: number, day: string, count: number | null }
type Bought = { day: string, isBusy: boolean, isDone?: boolean, count: number }
type Wished = { meals: readonly Meal[], isBusy: boolean, at?: string | null }
export type State = {
  query: string, search: string, filter: string, at: number, slot: string, people: { id: string, count: number, day: string } | null, cooking: Cooking | null, showsParts: boolean
  added: readonly string[], ticked: readonly string[], bought: Readonly<Record<string, Bought>>, wishes: Readonly<Record<string, Wished | null>>, replaced: Readonly<Record<string, readonly Meal[]>>
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** `day` is as Norish writes it, like 2026-12-28. */
export const weekFrom = (now: Date) => Array.from({ length: 7 }, (_, later) => {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + later)
  const [short, long] = (['short', 'long'] as const).map((weekday) => at.toLocaleDateString('en-GB', { weekday }))
  return { day: at.toLocaleDateString('sv'), short, date: at.getDate(), name: later ? long : 'today' }
})
/** Of Norish, in the order of a day. Dessert is a snack there. */
const SLOTS = ['Breakfast', 'Lunch', 'Dinner', 'Snack']
const CHOICES: Readonly<Record<string, string>> = { Lunch: 'Lunch', Dinner: 'Dinner', Snack: 'Snack or dessert' }
const mealsOn = <One extends Pick<Planned, 'date' | 'slot'>>(planned: readonly One[] | null | undefined, day: string, slot: string) => (planned ?? []).filter((one) => one.date === day && one.slot === slot)
/** A note, like "Pizza at Anna's", only when there is no recipe. */
const leadOf = <One extends Partial<Meal>>(meals: readonly One[]) => meals.find(({ recipeId }) => recipeId) ?? meals[0] ?? null
export const dinnerOn = <One extends Pick<Planned, 'date' | 'slot'> & Partial<Meal>>(planned: readonly One[] | null | undefined, day: string) => leadOf(mealsOn(planned, day, 'Dinner'))
const without = (meals: readonly Meal[], id: string) => meals.filter(({ recipeId }) => recipeId !== id)
const has = (meals: readonly Meal[], id: string) => meals.some(({ recipeId }) => recipeId === id)

/** Of a list and of a whole recipe. */
export const minutesOf = ({ totalMinutes, prepMinutes, cookMinutes }: Times) => totalMinutes || (prepMinutes ?? 0) + (cookMinutes ?? 0) || null
export const lengthOf = (minutes: number | null | undefined) => (!minutes ? '' : minutes < 100 ? `${minutes} min` : [`${Math.floor(minutes / 60)} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' '))

const ALL = 'All'
const QUICK = 'Under 30 min'
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const tagsOf = ({ tags }: Pick<Listed, 'tags'>) => (tags ?? []).map(({ name }) => name)
/** What most recipes are called, so it is in the words of this kitchen. What does not fit on the line is not seen. */
export const filtersOf = (recipes: readonly Pick<Listed, 'tags'>[]) => {
  const counts = recipes.flatMap(tagsOf).reduce<Readonly<Record<string, number>>>((all, tag) => ({ ...all, [tag]: (all[tag] ?? 0) + 1 }), {})
  return [ALL, QUICK, ...Object.entries(counts).filter(([, count]) => count > 1).toSorted(([, a], [, b]) => b - a).slice(0, 8).map(([tag]) => tag)]
}
const fits = (filter: string) => (recipe: Times & Pick<Listed, 'tags'>) => filter === ALL || (filter === QUICK ? (minutesOf(recipe) ?? Infinity) <= 30 : tagsOf(recipe).includes(filter))
/** First what has the words in its name, then in its tags. `others` are those that Norish found, in the ingredients. */
export const hitsIn = <One extends Listed<unknown>>(recipes: readonly One[], query: string, filter = ALL, others: readonly One[] = []) => {
  const words = plain(query).split(/\s+/)
  const has = (text: string) => words.every((word) => plain(text).includes(word))
  const named = recipes.filter(({ name }) => has(name))
  const tagged = recipes.filter((one) => !named.includes(one) && has(`${one.name} ${tagsOf(one).join(' ')}`))
  const known = [...named, ...tagged]
  return [...known, ...others.filter(({ id }) => !known.some((one) => one.id === id))].filter(fits(filter))
}

const UNITS: Readonly<Record<string, string | undefined>> = { gram: 'g', kilogram: 'kg', milliliter: 'ml', centiliter: 'cl', deciliter: 'dl', liter: 'l', tablespoon: 'tbsp', teaspoon: 'tsp', ounce: 'oz', pound: 'lb', centimeter: 'cm', piece: '' }
const MANY: Readonly<Record<string, string | undefined>> = { ...Object.fromEntries(['bottle', 'can', 'clove', 'cup', 'fillet', 'handful', 'head', 'package', 'sheet', 'sprig', 'stalk'].map((unit) => [unit, `${unit}s`])), bunch: 'bunches', leaf: 'leaves', pinch: 'pinches' }
const unitOf = (unit: string | null | undefined, amount: number) => UNITS[unit ?? ''] ?? (amount > 1 ? MANY[unit ?? ''] : null) ?? unit?.replaceAll('_', ' ')
const PARTS: readonly (readonly [size: number, sign: string])[] = [[1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']]
export const amountOf = (value: number) => {
  const whole = Math.floor(value)
  const part = value < 20 && PARTS.find(([size]) => Math.abs(value - whole - size) < 0.01)?.[1]
  const exact = value < 1 ? 100 : value < 20 ? 10 : 1
  return part ? `${whole || ''}${part}` : String(Math.round(value * exact) / exact)
}
/** Nobody takes a third of an egg. As it stands in the recipe it stays. */
const COUNTED = ['piece', 'bottle', 'can', 'clove', 'fillet', 'head', 'leaf', 'package', 'sheet', 'sprig', 'stalk', 'bunch']
export const amountFor = (amount: number, unit: string | null | undefined, times: number) => (times !== 1 && (!unit || COUNTED.includes(unit)) ? Math.max(0.5, Math.round(amount * times * 2) / 2) : amount * times)
/** Without what stands between brackets, which is often longer than the name. */
export const briefOf = (name: string) => name.replace(/\([^()]*\)/g, '').replace(/\([^()]*\)/g, '').replace(/\s+/g, ' ').replace(/ ([,.;])/g, '$1').trim() || name
const isTitle = ({ ingredientName }: Line) => ingredientName.startsWith('#')
const untitled = (text: string) => text.replace(/^#+\s*/, '')
const amountIn = ({ amount, amountMax, unit }: Line, times: number) => {
  const amounts = [...new Set([amount, amountMax].flatMap((one) => (one ? [amountOf(amountFor(one, unit, times))] : [])))].join('–')
  return amounts && [amounts, unitOf(unit, amountFor(amountMax ?? amount ?? 0, unit, times))].filter(Boolean).join(' ')
}
const ingredient = (times: number, nameOf: (name: string) => string) => (line: Line) => (isTitle(line) ? html`<li class="part">${untitled(line.ingredientName)}</li>` : html`<li><b>${amountIn(line, times)}</b><span>${nameOf(line.ingredientName)}</span></li>`)

/** How a shop sells it. Two spoons of oil are a bottle of oil. */
const SOLD = ['gram', 'kilogram', 'milliliter', 'centiliter', 'deciliter', 'liter', 'piece', 'bunch', 'can', 'bottle', 'package', 'head']
/** What goes on the list of groceries for so many people. */
export const shoppingFor = ({ recipeIngredients: lines }: Pick<Recipe, 'recipeIngredients'>, times = 1) => lines.filter((line) => !isTitle(line)).map(({ ingredientName, amount, amountMax, unit }) => {
  const isSold = Boolean(amount) && (!unit || SOLD.includes(unit))
  return { name: coreOf(ingredientName), amount: isSold ? Math.round(amountFor(amountMax ?? amount ?? 0, unit, times) * 100) / 100 : null, unit: isSold ? unit ?? null : null }
}).filter(({ name }) => name)

/** Without how it is cut: "butter, soft" is butter. */
const coreOf = (name: string) => briefOf(name).split(/[,;]/)[0].trim()
const wordsIn = (text: string): readonly string[] => plain(text).match(/\p{L}{3,}/gu) ?? []
/** One leek or more. Short words only as they are, else "red" would be in "reduce". */
const isSame = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 3 && (a.startsWith(b) || b.startsWith(a)))
const isIn = (text: string) => ({ line }: Use) => wordsIn(coreOf(line.ingredientName)).some((word) => wordsIn(text).some((other) => isSame(word, other)))
/** What Norish says that a step needs: `{ line, share }`, the line of the recipe and which part of its amount. */
const usesOf = ({ stepIngredients }: Step, lines: readonly Line[]) => (stepIngredients ?? []).toSorted((a, b) => a.order - b.order)
  .flatMap(({ ingredientOrder, share }) => { const line = lines.find(({ order }) => order === ingredientOrder); return line && !isTitle(line) ? [{ line, share: share ?? 1 }] : [] })

/** In letters, what can be read from the stove. */
const MOST_FOR_STEP = 340
const joined = (parts: readonly string[]) => parts.reduce<readonly string[]>((all, part) => (all.length && all[all.length - 1].length + part.length < MOST_FOR_STEP ? [...all.slice(0, -1), `${all.at(-1)} ${part}`] : [...all, part]), [])
/** A long step becomes a few short ones, cut between sentences, each with the ingredients that it names. The first also has those that none of them names. A step that is only a title comes above those after it. Norish writes a link to another recipe as [name](id:...). */
export const stepsOf = ({ steps, recipeIngredients: lines = [] }: Pick<Recipe, 'steps'> & Partial<Recipe>) => steps.map((one) => ({ text: one.step.replace(/\[([^\]]*)\]\(id:[^)]*\)/g, '$1').trim(), uses: usesOf(one, lines) })).filter(({ text }) => text).reduce<{ title: string | null, all: readonly Short[] }>(({ title, all }, { text, uses }) => {
  if (text.startsWith('#')) return { title: untitled(text), all }
  const sentences = text.split(/(?<=[.!?]\)?)\s+(?=[\p{Lu}(])/u).flatMap((one) => (one.length > MOST_FOR_STEP ? joined(one.split(/\s+/)) : [one]))
  const parts = joined(sentences)
  const isNamed = (use: Use) => parts.some((part) => isIn(part)(use))
  return { title, all: [...all, ...parts.map((part, i) => ({ title, text: part, uses: uses.filter((use) => isIn(part)(use) || (i === 0 && !isNamed(use))) }))] }
}, { title: null, all: [] }).all
/** Longer than this is waiting, not cooking. */
const LONGEST = 12 * 60
const TIME = /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|à|to|tot|or|of)\s*\d+(?:[.,]\d+)?)?\s*(?:(min(?:uten|uut|utes?)?)|h(?:ours?|rs?)?|u(?:ur|ren)?)(?!\p{L})/giu
/** In minutes, the shortest of "8 to 10 minutes": one looks again then. */
export const timesIn = (text: string) => [...new Set([...text.matchAll(TIME)].map(([, count, isMinutes]) => Math.round(Number(count.replace(',', '.')) * (isMinutes ? 1 : 60))))].filter((one) => one > 0 && one <= LONGEST).slice(0, 3)

/** Whether a line of the list, like "2 l oat milk", is about this. "Milk" is something else. */
const isAbout = (name: string) => ({ text }: { text: string }) => plain(text).endsWith(plain(name)) && /^(\d\S*\s+(\S+\s+)?)?$/.test(plain(text).slice(0, -plain(name).length).trimStart())
/** While someone types, what was added just now comes first, also when the list does not have it yet. */
export const groceriesNow = <One extends { text: string }>(items: readonly One[], added: readonly string[]) => {
  const first = added.map((name) => items.find(isAbout(name)) ?? { id: null, text: name, done: false })
  return [...first, ...items.filter((one) => !first.includes(one))]
}
/** What was in the basket when someone came goes last. What is ticked now stays in its place, under the finger. */
export const boughtLast = <One extends { id: string }>(items: readonly One[], ticked: readonly string[]) => [...items.filter(({ id }) => !ticked.includes(id)), ...items.filter(({ id }) => ticked.includes(id))]
/** Two when they fit beside each other, like in "3 things to buy". */
const firstOf = ([first, second]: readonly string[]) => (!first ? '' : second && first.length + second.length < 18 ? `${first}, ${second}` : first)

const HOUR = 3600
const DAY = 24 * HOUR
/** As many as Norish gives at once. */
const AT_ONCE = 200
const MOST_LISTS = 5
/** In ms without a letter: then it is worth a request. */
const STOPPED = 500
/** What is asked. With `true` at the end it is kept, and not asked again after every change in Norish. */
const ASK = {
  planned: ([{ day: from }, ...later]: readonly Day[]): Of<readonly Planned[]> => ['norish', 'get_planned_recipes', { from, to: later.at(-1)?.day }, 600],
  list: (cursor: number): Of<Found> => ['norish', 'search_recipes', { limit: AT_ONCE, cursor }, HOUR, true],
  search: (search: string): Of<Found> => ['norish', 'search_recipes', { search, limit: 50 }, HOUR, true],
  recipe: (id: string): Of<Recipe> => ['norish', 'get_recipe', { id }, DAY, true],
  picture: (path: string): Of<string> => ['norish', 'get_picture', { path }, 30 * DAY, true],
}
const MOST_PEOPLE = 24
/** What was kept can be from another version of this page. `count` is null for a recipe that does not say for how many it is. */
const isCooking = ({ id, step, day, count }: Readonly<Record<keyof Cooking, unknown>>) => typeof id === 'string' && Number.isInteger(step) && Number(step) >= 0 && typeof day === 'string' && (count === null || (Number.isFinite(count) && Number(count) > 0))
/** Photos that come together, so that the screen changes once for them. */
const TOGETHER = 10
/** How many recipes can be in view, with a row that is cut. */
const IN_VIEW = 12
const IN_VIEW_TYPING = 6
/** In ms without scrolling. */
const STANDS = 250
/** From large to small, for a step that has to fit. */
const SIZES = [84, 76, 64, 56, 48, 40]

/** What a view gives and gets is in `views.ts`. A page about a recipe has its id, and the day when it is chosen for one: `Recipe:12 2026-12-29`. */
export const food = (app: App<State>): View<State, Says['food']> => {
  let settling: ReturnType<typeof setTimeout> | null = null
  /** Where the list of recipes stands, for who comes back to it. */
  let place: { name: string | null | undefined, top: number } = { name: null, top: 0 }
  let standing: ReturnType<typeof setTimeout> | undefined
  /** What Apps looks for, and since when. */
  let looking = { text: '', since: 0 }

  const answerTo = <T>(ask: Of<T>): Got<T> => app.answer(ask)
  const call = (action: string, input: object) => app.aplat!.call('norish', action, input)
  const week = () => weekFrom(new Date())
  const planned = () => answerTo(ASK.planned(week()))
  /** A change shows at once, and until the plan came again after it. */
  const wishFor = (day: string, slot: string) => { const wish = app.my.wishes[`${day} ${slot}`]; return wish && (wish.isBusy || wish.at === planned().at) ? wish : null }
  const mealsFor = (day: string, slot: string): readonly Meal[] => wishFor(day, slot)?.meals ?? mealsOn(planned().answer, day, slot)
  const dinnerFor = (day: string) => leadOf(mealsFor(day, 'Dinner'))
  const nameOf = ({ recipeName, title }: Meal) => recipeName ?? title ?? ''

  const lists = () => {
    const more = (cursor: number, left: number): readonly Got<Found>[] => { const list = answerTo(ASK.list(cursor)); return [list, ...(list.answer?.nextCursor && left > 1 ? more(list.answer.nextCursor, left - 1) : [])] }
    return more(0, MOST_LISTS)
  }
  const recipes = () => lists().flatMap(({ answer }) => answer?.recipes ?? [])
  const names = () => recipes().map(({ name }) => name)
  /** What is known of a recipe before it is there itself: its name, picture and time. */
  const known = (id: string) => {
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
    if (!planned().answer && !wishFor(day, 'Dinner')) { const meal = app.home.meals?.tonight ?? null; return meal && { title: meal.title, recipe: meal.recipe, people: meal.people, image: meal.picture } }
    const dinner = dinnerFor(day)
    return dinner && { title: nameOf(dinner), recipe: dinner.recipeId, people: dinner.servings, image: dinner.recipeImage }
  }

  const search = () => plain(app.my.search)
  const hits = () => hitsIn(recipes(), app.my.query, app.my.filter, search() && search() === plain(app.my.query) ? answerTo(ASK.search(search())).answer?.recipes : [])
  const isTyping = (name: string) => Boolean(app.isTyping(name))
  /** `at` is the first in view. */
  const hitsNow = () => {
    const first = Math.floor(app.my.at / TOGETHER) * TOGETHER
    const last = app.my.at + (isTyping('recipes') ? IN_VIEW_TYPING : IN_VIEW)
    return { shown: hits(), isInView: (i: number) => i >= first && i < last, isTogether: (i: number) => (other: number) => Math.floor(i / TOGETHER) === Math.floor(other / TOGETHER) }
  }
  const peopleFor = (id: string) => { const own = ofToday(app.my.people); return own?.id === id ? own.count : (cooking()?.id === id && cooking()?.count) || known(id).servings }
  const timesFor = (id: string) => { const { servings } = known(id); return servings ? (peopleFor(id) ?? 0) / servings : 1 }

  const picture = (path: string | null | undefined) => (path ? answerTo(ASK.picture(path)) : null)
  /** One that fails is tried again every quarter of an hour. Following it would cost a request every minute, of the 500 an hour that all of us have together. */
  const isWorthAsking = (path: string) => !picture(path)?.problem || new Date().getMinutes() % 15 === 0
  /** All at once, so that the screen changes once. */
  const pictured = (images: readonly (string | null | undefined)[]) => {
    const isWaiting = images.some((path) => { const now = picture(path); return now && !now.answer && !now.problem })
    return (path: string | null | undefined) => (!isWaiting && picture(path)?.answer ? html`<canvas class="photo" data-photo="${path}"></canvas>` : html`<i class="photo">${icon('utensils', 96)}</i>`)
  }
  const ingredients = (id: string, nameOf = (name: string) => name) => html`<ul class="parts" data-scroll="ingredients ${id}">${(answerTo(ASK.recipe(id)).answer?.recipeIngredients ?? []).map(ingredient(timesFor(id), nameOf))}</ul>`
  /** While something is not there, or why it does not come. */
  const waiting = ({ problem }: Pick<Answer, 'problem'>, what: string) => html`<p><b>${problem ? `${what} did not come` : 'One moment'}</b></p>${problem && html`<p>${problem}</p>`}`

  /** What someone was doing yesterday is over: this page can stay open for weeks. */
  const ofToday = <One extends { day: string }>(one: One | null | undefined) => (one?.day === week()[0].day ? one : null)
  const cooking = () => ofToday(app.my.cooking)
  /** Kept, with for how many it is, so that a page that starts again in the middle of it goes on at the same step. */
  const cookNow = (id: string, step: number) => {
    const now = { id, step, day: week()[0].day, count: peopleFor(id) }
    void app.keep?.('cooking', now)
    app.set({ cooking: now, showsParts: false })
  }
  const cookText = (id: string) => (cooking()?.id === id ? 'Go on cooking' : 'Start cooking')
  const cook = (id: string) => pill(cookText(id), html`${opens(`Cook:${id}`)} data-fails="The steps did not open"`, { sign: 'chef-hat', isDark: true })
  const aboutOf = (about: string): { id: string, day?: string } => { const [id, day] = about.split(' '); return { id, day } }
  const dayName = (day: string) => week().find((one) => one.day === day)?.name ?? 'that day'

  const asMeal = (id: string): Meal => { const { name, image, servings } = known(id); return { recipeId: id, recipeName: name, recipeImage: image, servings } }
  /** A second tap gives back what it is instead of. */
  const aboutDay = (day: string, id: string) => {
    const meals = mealsFor(day, app.my.slot)
    const before = app.my.slot === 'Dinner' && has(meals, id) && leadOf(app.my.replaced[day] ?? [])
    return before ? `Instead of ${nameOf(before)}` : meals.map(nameOf).join(', ')
  }
  /** Makes `meals` what is planned then. Takes off what was there only when the new one is planned. Notes stay: nobody could put them back. */
  const plan = async (day: string, slot: string, meals: readonly Meal[]) => {
    if (wishFor(day, slot)) return
    if (!planned().answer) throw new Error('The plan of this week is not there yet.')
    const before = mealsOn(planned().answer, day, slot)
    const wish = { meals, isBusy: true }
    const say = (one: Wished | null) => app.set({ wishes: { ...app.my.wishes, [`${day} ${slot}`]: one } })
    say(wish)
    try {
      for (const { recipeId } of meals) if (recipeId && !has(before, recipeId)) await call('plan_recipe', { recipeId, date: day, slot })
      for (const { id, version, recipeId } of before) if (recipeId && !has(meals, recipeId)) await call('unplan_recipe', { id, version })
      say({ ...wish, isBusy: false, at: planned().at })
    } catch (error) {
      say(null)
      throw error
    }
  }
  const slots = () => tabs(Object.keys(CHOICES), app.my.slot, (slot) => on('slot', slot), (slot) => CHOICES[slot])
  const stopSettling = () => { clearTimeout(settling ?? undefined); settling = null }
  const find = (query: string) => {
    stopSettling()
    app.set({ query, at: 0 })
    settling = setTimeout(() => { settling = null; app.set({ search: query }) }, STOPPED)
  }
  const pageNow = () => aboutOf(app.page.about ?? '')

  const chooses = (day: string) => html`${opens(`Recipes:${day}`)} data-fails="The recipes did not open"`
  const meal = (one: Meal, words: Part, look: string) => (one.recipeId ? html`<button class="${look}" ${opens(`Recipe:${one.recipeId}`)} ${holds(`Plan:${one.recipeId}`)} data-fails="The recipe did not open">${words}</button>` : html`<p class="${look}">${words}</p>`)
  const weekRow = ({ day, short, name }: Day) => {
    const lead = dinnerFor(day)
    const others = SLOTS.flatMap((slot) => mealsFor(day, slot).filter((one) => one !== lead).map((one) => ({ ...one, slot })))
    if (!lead && !others.length) return html`<button class="planned" ${chooses(day)}><b>${short}</b><i>${icon('plus', 56)}</i></button>`
    return html`<div class="planned ${others.length > 0 && 'more'}">${lead ? meal(lead, html`<b>${short}</b><span class="${nameOf(lead).length > 30 && 'small'}">${nameOf(lead)}</span>`, 'lead') : html`<b>${short}</b>`}
      <button class="add" aria-label="Add to ${name}" ${chooses(day)}>${icon('plus', 56)}</button>${others.length > 0 && html`<div class="others">${others.map((one) => meal(one, `${one.slot}: ${nameOf(one)}`, 'other'))}</div>`}</div>`
  }
  const hit = (photo: (path: string | null | undefined) => Html, day: string) => ({ id, name, image, ...recipe }: Listed) => html`<button class="hit" ${opens(`Recipe:${[id, day].filter(Boolean).join(' ')}`)} ${!day && holds(`Plan:${id}`)} data-fails="The recipe did not open">${photo(image)}<span><b>${name}</b><small>${lengthOf(minutesOf(recipe))}</small></span></button>`

  const paintPhotos = (page: Element) => paintAll(page, 'canvas[data-photo]', [...page.querySelectorAll<HTMLElement>('canvas[data-photo]')].map(({ dataset }) => picture(dataset.photo)?.answer), app.aplat?.screen?.shades)
  /** Draws what came into view, when the list stands still. */
  const followList = (page: Element) => {
    const list = page.querySelector<HTMLElement>('.hits')
    if (!list) return
    const { scroll: name } = list.dataset
    if (place.name === name) list.scrollTop = place.top
    list.onscroll = () => {
      if (!list.isConnected) return
      place = { name, top: list.scrollTop }
      clearTimeout(standing)
      standing = setTimeout(() => {
        if (!list.isConnected) return
        const row = Math.floor(list.scrollTop / list.scrollHeight * Math.ceil(list.children.length / 2))
        if (row * 2 !== app.my.at) app.set({ at: row * 2 })
      }, STANDS)
    }
  }
  const fitStep = (page: Element) => {
    const step = page.querySelector<HTMLElement>('.step')
    if (step) SIZES.some((size) => { step.style.fontSize = `${size}px`; return step.offsetHeight <= Number(step.parentElement?.clientHeight) })
  }
  /** The field goes along from page to page with what was typed in it. */
  const freshField = ({ ownerDocument }: Element) => {
    const input = ownerDocument.querySelector<HTMLInputElement>('input[name=recipes]')
    if (!input) return
    if (input !== ownerDocument.activeElement) input.value = app.page.name === 'Recipes' ? app.my.query : ''
  }

  const isThere = () => app.home.meals !== null
  const pages: Readonly<Record<string, Page>> = {
    Food: {
      isThere, keepsAside: true,
      aside: () => field('recipes', { hint: 'Search recipes', sign: 'search', type: 'search', words: names() }),
      draw: () => {
        const dinner = tonight()
        const { answer, problem, at } = planned()
        const isKnown = answer || week().some(({ day }) => SLOTS.some((slot) => wishFor(day, slot)))
        const label = html`<p>${aged('Tonight', app.home.meals?.oldSince)}</p>`
        return html`<section class="tonight" ${today()}>${dinner ? html`${dinner.recipe ? html`<button ${opens(`Recipe:${dinner.recipe}`)} data-fails="The recipe did not open">${pictured([dinner.image])(dinner.image)}</button>` : pictured([])(null)}
            ${label}<h2>${dinner.title}</h2>${dinner.recipe && cook(dinner.recipe)}`
          : html`<house-cat class="cat" pose="rest-2" still></house-cat>${label}<h2>No dinner planned</h2>${pill('Choose a recipe', chooses(week()[0].day), { sign: 'utensils', isDark: true })}`}</section>
          <section class="week" data-scroll="week" ${today()}>${problem && answer && old(at)}${isKnown ? week().map(weekRow) : waiting({ problem }, 'The plan')}</section>
          <div class="acts">${app.home.groceries && pill(app.home.groceries.left ? `${app.home.groceries.left} to buy` : 'Groceries', html`${opens('Groceries')} data-fails="Groceries did not open"`, { sign: 'shopping-basket' })}${pill('All recipes', html`${opens('Recipes')} data-fails="The recipes did not open"`)}</div>`
      },
      drawn: (page) => { freshField(page); void paintPhotos(page) },
    },
    Recipes: {
      isThere,
      title: (day) => (day ? capital(dayName(day)) : 'Recipes'),
      opened: () => { stopSettling(); place = { name: null, top: 0 }; app.set({ query: '', search: '', filter: ALL, at: 0 }) },
      draw: (day) => {
        const { shown, isInView, isTogether } = hitsNow()
        const [first] = lists()
        const isBusy = settling || (search() && !answerTo(ASK.search(search())).answer && !answerTo(ASK.search(search())).problem)
        const photo = (i: number) => pictured(!isInView(i) ? [] : shown.filter((_, other) => isInView(other) && isTogether(i)(other)).map(({ image }) => image))
        return html`${field('recipes', { hint: 'Search recipes', sign: 'search', type: 'search', value: app.my.query, words: names() })}
          ${!isTyping('recipes') && html`<div class="filters">${filtersOf(recipes()).map((one) => html`<button class="pill" ${on('filter', one)} ${pressed(app.my.filter === one)}>${capital(one)}</button>`)}</div>`}
          <div class="hits ${isTyping('recipes') && 'typing'}" data-scroll="recipes ${app.my.filter} ${plain(app.my.query)}">${shown.length ? shown.map((one, i) => hit(photo(i), day)(one)) : html`<div>${!first.answer ? waiting(first, 'The recipes') : html`<h2>${isBusy ? 'One moment' : 'Nothing found'}</h2>`}</div>`}</div>`
      },
      drawn: (page) => { freshField(page); followList(page); void paintPhotos(page) },
    },
    Recipe: {
      isThere,
      title: (about) => known(aboutOf(about).id).name || 'Recipe',
      opened: (about) => { const { day } = aboutOf(about); if (day) app.set({ slot: !dinnerFor(day) ? 'Dinner' : mealsFor(day, 'Lunch').length ? 'Snack' : 'Lunch' }) },
      draw: (about) => {
        const { id, day } = aboutOf(about)
        const { image, minutes } = known(id)
        const { answer, problem } = answerTo(ASK.recipe(id))
        const people = peopleFor(id)
        const buying = ofToday(app.my.bought[id])
        const buy = () => (buying?.isDone ? pill('On the list', html`${opens('Groceries')} data-fails="Groceries did not open"`, { sign: 'shopping-basket' })
          : pill(buying?.isBusy ? 'Adding…' : 'Add to groceries', on('buy', id, 'Not all of it is on the list'), { sign: 'shopping-basket' }))
        return html`<div class="look">${pictured([image])(image)}<div><p>${people && html`<b>For ${people}</b><br>`}${(answer || minutes) && lengthOf(minutes)}</p>${people && html`<div class="people">${round('minus', 'For fewer people', on('people', -1))}${round('plus', 'For more people', on('people', 1))}</div>`}</div></div>
          <div class="what">${answer ? ingredients(id, briefOf) : waiting({ problem }, 'The recipe')}</div>
          <div class="acts">${day ? html`${pill(`Plan for ${dayName(day)}`, on('planHere', about, `This is not planned for ${dayName(day)}`), { sign: 'calendar-plus', isDark: true })}${slots()}`
            : html`${Number(answer?.steps.length) > 0 && cook(id)}${pill('Plan', html`${opens(`Plan:${id}`)} data-fails="The plan did not open"`, { sign: 'calendar-plus' })}${answer && app.home.groceries && buy()}`}</div>`
      },
      drawn: paintPhotos,
    },
    Plan: {
      isThere,
      title: (id) => known(id).name || 'Plan',
      opened: (id) => app.set({ replaced: {}, slot: Object.keys(CHOICES).find((slot) => week().some(({ day }) => has(mealsFor(day, slot), id))) ?? 'Dinner' }),
      draw: (id) => html`${slots()}<div class="choice">${planned().answer ? week().map(({ day, short, date }) => option(`${short} ${date}`, aboutDay(day, id), has(mealsFor(day, app.my.slot), id), on('plan', day, 'The plan did not change'))) : waiting(planned(), 'The plan')}</div>`,
    },
    Cook: {
      isThere, hasTimers: true, back: ['x', 'Stop'],
      title: (id) => known(id).name || 'Cooking',
      opened: (id) => cookNow(id, cooking()?.id === id ? cooking()?.step ?? 0 : 0),
      draw: (id) => {
        const whole = answerTo(ASK.recipe(id))
        if (!whole.answer) return html`<div class="text">${waiting(whole, 'The recipe')}</div>`
        const steps = stepsOf(whole.answer)
        const at = Math.min(cooking()?.step ?? 0, Math.max(0, steps.length - 1))
        const { title, text, uses } = steps[at] ?? { title: null, text: 'This recipe has no steps.', uses: [] }
        const isLast = at >= steps.length - 1
        const timers = app.timerChips()
        const times = timesIn(text)
        const isFull = timers.length + times.length > 3
        const hasTimers = timers.length + times.length > 0
        return html`<ol class="progress">${steps.map((_, i) => html`<li class="${i <= at && 'full'}"></li>`)}</ol>
          <div class="where"><p><b>Step ${at + 1} of ${Math.max(1, steps.length)}</b>${title}</p>${pill(app.my.showsParts ? 'Back to the step' : 'Ingredients', on('parts'))}</div>
          <div class="text ${hasTimers && 'less'}">${app.my.showsParts ? ingredients(id) : html`<div class="words"><p class="step">${text}</p></div>${uses.length > 0 && html`<ul class="uses">${uses.map(({ line, share }) => html`<li><b>${amountIn(line, timesFor(id) * share)}</b>${coreOf(line.ingredientName)}</li>`)}</ul>`}`}</div>
          ${hasTimers && html`<div class="timers">${timers}${times.slice(0, Math.max(1, 5 - timers.length)).map((minutes) => pill(`${isFull ? '' : 'Start '}${lengthOf(minutes)}`, on('timer', minutes), { sign: 'timer' }))}</div>`}
          <div class="steps">${at > 0 && html`<button ${on('step', at - 1)}>${icon('chevron-left', 72)}Before</button>`}${isLast ? html`<button class="next" ${on('done')}>Done${icon('check', 80)}</button>` : html`<button class="next" ${on('step', at + 1)}>Next step${icon('chevron-right', 80)}</button>`}</div>`
      },
      drawn: fitStep,
    },
    Groceries: {
      isThere: () => app.home.groceries !== null,
      opened: () => app.set({ added: [], ticked: (app.home.groceries?.items ?? []).filter(({ done }) => done).map(({ id }) => id) }),
      aside: () => old(app.home.groceries?.oldSince),
      draw: () => {
        const items = boughtLast(app.home.groceries?.items ?? [], app.my.ticked)
        const isNow = isTyping('groceries')
        const recipe = tonight()?.recipe
        const dinner = recipe && answerTo(ASK.recipe(recipe)).answer
        const missing = (dinner ? shoppingFor(dinner) : []).map(({ name }) => name).filter((name) => !items.some(isAbout(name)))
        const words = [...new Set([...missing, ...items.filter(({ done }) => done).map(({ text }) => text)])]
        return html`${field('groceries', { hint: 'Add something', sign: 'plus', act: 'Add', isMany: true, words })}
          <div class="list ${isNow && 'typing'}" data-scroll="groceries">${(isNow ? groceriesNow(items, app.my.added) : items).map(({ id, text, done }) => option(text, '', done, id && on('tick', id, `${text.slice(0, 20)} did not change`), { isBox: true }))}</div>${!items.length && !app.my.added.length && html`<h2 class="none">Nothing to buy</h2>`}`
      },
    },
  }

  const picturesNow = () => {
    const { name } = app.page
    const id = pageNow().id
    if (name === 'Recipes') { const { shown, isInView } = hitsNow(); return settling ? [] : shown.filter((_, i) => isInView(i)).map(({ image }) => image) }
    if (name === 'Recipe') return [known(id).image]
    if (name === 'Apps' && looking.text && Date.now() - looking.since > STOPPED) return hitsIn(recipes(), looking.text).slice(0, 6).map(({ image }) => image)
    return []
  }
  return {
    pages, thing: 'meals',
    state: { query: '', search: '', filter: ALL, at: 0, slot: 'Dinner', people: null, cooking: app.kept?.('cooking', isCooking) ?? null, showsParts: false, added: [], ticked: [], bought: {}, wishes: {}, replaced: {} },
    apps: () => [app.home.meals && ['Food', 'utensils'] as const, app.home.groceries && ['Groceries', 'shopping-basket'] as const].filter((one) => one !== null),
    says: () => {
      const dinner = tonight()
      const names = (app.home.groceries?.items ?? []).filter(({ done }) => !done).map(({ text }) => text)
      return {
        dinner: dinner && { title: dinner.title, recipe: dinner.recipe, people: dinner.people, minutes: dinner.recipe ? known(dinner.recipe).minutes : null, picture: picture(dinner.image)?.answer ?? null },
        isCooking: Boolean(dinner?.recipe) && cooking()?.id === dinner?.recipe,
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
        ...['Food', 'Recipes', 'Apps'].includes(name) ? all.map((_, i) => ASK.list(i ? all[i - 1].answer?.nextCursor ?? 0 : 0)) : [],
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
        app.set({ query: text, search: text, at: 0 })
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
      filter: (filter) => app.set({ filter, at: 0 }),
      slot: (slot) => app.set({ slot }),
      people: (by) => { const { id } = pageNow(); app.set({ people: { id, count: Math.min(MOST_PEOPLE, Math.max(1, (peopleFor(id) ?? 0) + Number(by))), day: week()[0].day } }) },
      parts: () => app.set({ showsParts: !app.my.showsParts }),
      step: (at) => cookNow(pageNow().id, Number(at)),
      done: () => { void app.keep?.('cooking', null); app.set({ cooking: null }); app.back() },
      timer: (minutes) => app.addTimer(minutes, `${shortOf(known(pageNow().id).name)}, step ${(cooking()?.step ?? 0) + 1}`),
      /** Goes back at once to where the day was chosen. When it fails, the reason comes there. */
      planHere: (about) => {
        const { id, day = '' } = aboutOf(about)
        const isPlanned = plan(day, app.my.slot, [...without(mealsFor(day, app.my.slot), id), asMeal(id)])
        app.back()
        if (app.page.name === 'Recipes') app.back()
        return isPlanned
      },
      /** One dinner a day, and as much else as someone wants. A second tap on a day gives back what was there. */
      plan: (day) => {
        const { id } = pageNow()
        const { slot, replaced } = app.my
        const now = mealsFor(day, slot)
        if (wishFor(day, slot)) return
        const isDinner = slot === 'Dinner'
        if (has(now, id)) return plan(day, slot, (isDinner && replaced[day]) || without(now, id))
        if (isDinner) app.set({ replaced: { ...replaced, [day]: now } })
        return plan(day, slot, [...now.filter(({ recipeId }) => !isDinner || !recipeId), asMeal(id)])
      },
      /** One by one, as Norish wants it. What went well is not added again when someone tries again. */
      buy: async (id) => {
        const { isBusy, count = 0 } = ofToday(app.my.bought[id]) ?? {}
        if (isBusy) return
        const say = (one: Omit<Bought, 'day'>) => app.set({ bought: { ...app.my.bought, [id]: { ...one, day: week()[0].day } } })
        const things = shoppingFor(answerTo(ASK.recipe(id)).answer!, timesFor(id))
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
        const { done } = app.home.groceries!.items.find((one) => one.id === id)!
        return app.wish(`groceries ${id}`, !done, () => app.source!.act('groceries', 'tick', { item: id, done: !done }))
      },
    },
  }
}
