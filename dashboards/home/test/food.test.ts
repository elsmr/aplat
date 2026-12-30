import assert from 'node:assert/strict'
import { test } from 'node:test'
import { html, textOf } from '../parts.ts'
import { foodActions } from '@elsmr/aplat-kit/demo/food'
import { amountOf, boughtLast, briefOf, dinnerOn, filtersOf, food, groceriesNow, hitsIn, lengthOf, shoppingFor, stepsOf, timesIn, weekFrom } from '../food.ts'
import type { Item, Meal } from '/kit/aplat.d.ts'
import type { Planned, State } from '../food.ts'
import type { Answer, App, Ask, Says, View } from '../views.ts'

type Things = { meals: { meals: readonly Meal[] }, groceries: { items: readonly Omit<Item, 'group'>[] } }
/** Norish as the view knows it: the name of an action, and an answer that can be anything. */
type Norish = Readonly<Record<string, (input: any) => any>>
type Input = { name?: string }
/** What the view uses of the page. */
type Pretend = Pick<App<State>, 'timerChips' | 'isTyping' | 'addTimer' | 'kept' | 'keep' | 'set' | 'open' | 'back'> & {
  my: State, timers: readonly { end: number | string, name?: string }[], answer(ask: Ask): Answer, aplat: { call(connection: string, action: string, input: Input): Promise<unknown> }
  readonly home: { meals: { tonight: null, oldSince: null }, groceries: { items: Things['groceries']['items'], left: number, oldSince: null } }, readonly page: App['page']
}
/** Food has all that a view can have, and what a test asks is always a list. */
type Food = Omit<Required<View<State, Says['food']>>, 'asks' | 'does'> & { asks(): readonly (Ask | false | null | undefined | '')[], does: Readonly<Record<string, (arg?: string) => unknown>> }

const [today, tomorrow, thirdDay, , fifthDay] = weekFrom(new Date()).map(({ day }) => day)
const settled = () => new Promise((resolve) => { setTimeout(resolve) })

/** The view with the pretend kitchen and without a page. `refuses` names what Norish does not do. */
const open = ({ meals = [], items = [], refuses = [], isAway = false, pocket = {} }: { meals?: Things['meals']['meals'], items?: Things['groceries']['items'], refuses?: readonly string[], isAway?: boolean, pocket?: Record<string, unknown> } = {}) => {
  const things: Things = { meals: { meals }, groceries: { items } }
  const norish: Norish = foodActions({ get: (name: keyof Things) => things[name], change: <Name extends keyof Things>(name: Name, fields: Partial<Things[Name]>) => { things[name] = { ...things[name], ...fields } } })
  const asked: [action: string, input: Input][] = []
  let answers: Readonly<Record<string, Answer>> = {}
  let stack = ['Food']
  let typing: string | null = null
  const app: Pretend = {
    my: {} as State, timers: [], timerChips: () => app.timers.map(() => html`chip`), isTyping: (name) => name === typing, addTimer: (minutes, name) => { app.timers = [...app.timers, { end: minutes, name }] },
    get home() { return { meals: things.meals && { tonight: null, oldSince: null }, groceries: { items: things.groceries.items, left: things.groceries.items.length, oldSince: null } } },
    get page() { const [name, ...about] = stack[stack.length - 1].split(':'); return { name, about: about.join(':') || undefined } },
    kept: (name, isRight) => (pocket[name] && isRight?.(pocket[name]) ? pocket[name] : null), keep: async (name, value) => { pocket[name] = value },
    set: (change) => { app.my = { ...app.my, ...change } },
    open: (page) => { stack = [...stack, page]; view.pages[app.page.name].opened?.(app.page.about ?? '') },
    back: () => { stack = stack.slice(0, -1) },
    answer: (ask) => answers[JSON.stringify(ask)] ?? { answer: null, problem: null, at: null },
    aplat: { call: async (_, action, input) => {
      asked.push([action, input])
      if (refuses.includes(action)) throw new Error('No.')
      return norish[action](input)
    } },
  }
  const view = food(app as App<State>) as Food
  app.my = view.state
  /** Everything that is asked now gets an answer, until there is nothing new to ask. */
  const hear = (isAgain = true) => {
    const news = view.asks().filter((ask) => !!ask).filter((ask) => (isAgain && !ask[4]) || !(JSON.stringify(ask) in answers))
    if (!news.length) return
    answers = { ...answers, ...Object.fromEntries(news.map((ask) => [JSON.stringify(ask), isAway ? { answer: null, problem: 'Norish is away.', at: null } : { answer: norish[ask[1]](ask[2]), problem: null, at: String(Math.random()) }])) }
    hear(false)
  }
  hear()
  return {
    app, view, asked, hear, type: (name: string) => { typing = name },
    draw: () => textOf(view.pages[app.page.name].draw(app.page.about ?? '')),
    planned: (): (string | null)[][] => norish.get_planned_recipes({ from: today, to: '9999' }).map(({ date, recipeId }: Planned) => [date, recipeId]),
  }
}

test('amounts and times read as in a cookbook', () => {
  assert.deepEqual([0.3333333, 1.5, 0.9999999, 2.25, 0.2, 333.33, 12].map(amountOf), ['⅓', '1½', '1', '2¼', '0.2', '333', '12'])
  assert.deepEqual([25, 90, 120, 135, null].map(lengthOf), ['25 min', '90 min', '2 h', '2 h 15 min', ''])
  assert.equal(briefOf('red wine (a full one (like Merlot)), warm'), 'red wine, warm')
})

test('a step says which timers it needs', () => {
  assert.deepEqual(timesIn('Stir 8 to 10 minutes, then 5–7 min.'), [8, 5])
  assert.deepEqual(timesIn('Laat 2,5 uur sudderen, roer elke 30 minuten.'), [150, 30])
  assert.deepEqual(timesIn('Leave it for 24 hours. Use 3 hams, 2 minted leaves and an oven of 200 degrees.'), [])
})

test('long steps are cut between sentences, and a title stands above what belongs to it', () => {
  const steps = stepsOf({ steps: [{ step: '# Sauce' }, { step: 'Make the [stock](id:12).' }, { step: `${'Stir it well and then wait. '.repeat(20)}` }, { step: 'word '.repeat(200) }] })
  assert.deepEqual(steps[0], { title: 'Sauce', text: 'Make the stock.', uses: [] })
  assert.ok(steps.length > 5 && steps.every(({ title, text }) => title === 'Sauce' && text.length <= 340))
})

test('the shop gets what it sells: no spoons, no titles, for as many people as asked', () => {
  const line = (ingredientName: string, amount: number | null, unit: string | null, amountMax: number | null = null) => ({ ingredientName, amount, amountMax, unit })
  assert.deepEqual(shoppingFor({ recipeIngredients: [line('# Dough', null, null), line('flour, sifted', 250, 'gram'), line('olive oil', 2, 'tablespoon'), line('eggs (large)', 1, null, 2), line('salt', null, null)] }, 1.5),
    [{ name: 'flour', amount: 375, unit: 'gram' }, { name: 'olive oil', amount: null, unit: null }, { name: 'eggs', amount: 3, unit: null }, { name: 'salt', amount: null, unit: null }])
})

test('a recipe is found by name first, then by tag, then by what Norish found, without accents', () => {
  const recipe = (id: number, name: string, minutes?: number | null, ...tags: readonly string[]) => ({ id, name, totalMinutes: minutes, tags: tags.map((tag) => ({ name: tag })) })
  const all = [recipe(1, 'Noodles', 20, 'fish'), recipe(2, 'Fish pie', null, 'oven'), recipe(3, 'Crème', 50, 'oven')]
  const idsOf = (...given: Parameters<typeof hitsIn>) => hitsIn(...given).map(({ id }) => id)
  assert.deepEqual(idsOf(all, 'fish', 'All', [recipe(2, 'Fish pie'), recipe(9, 'Soup', 10)]), [2, 1, 9])
  assert.deepEqual([idsOf(all, 'creme'), idsOf(all, '', 'Under 30 min'), idsOf(all, '', 'oven')], [[3], [1], [2, 3]])
  assert.deepEqual(filtersOf(all), ['All', 'Under 30 min', 'oven'])
})

test('a note is dinner only when there is no recipe', () => {
  const [note, recipe] = [{ date: 'a', slot: 'Dinner', title: 'Pizza' }, { date: 'a', slot: 'Dinner', recipeId: 'x' }]
  assert.deepEqual([dinnerOn([note, recipe], 'a'), dinnerOn([note], 'a'), dinnerOn([{ ...recipe, slot: 'Lunch' }], 'a'), dinnerOn(null, 'a')], [recipe, note, null, null])
})

test('what was added just now comes first, once', () => {
  const items = [{ id: '1', text: 'Oat milk' }, { id: '2', text: '2 l milk' }]
  assert.deepEqual(groceriesNow(items, ['Milk', 'Tea']).map(({ id, text }) => [id, text]), [['2', '2 l milk'], [null, 'Tea'], ['1', 'Oat milk']])
  assert.equal(groceriesNow(items.slice(0, 1), ['Milk'])[0].id, null)
})

test('every page draws with everything there, with nothing there and with Norish away', () => {
  for (const kitchen of [open(), open({ isAway: true })]) {
    for (const page of ['Food', 'Recipes', `Recipes:${today}`, 'Recipe:risotto', `Recipe:soup ${tomorrow}`, 'Plan:soup', 'Cook:risotto', 'Groceries']) {
      kitchen.app.open(page)
      assert.ok(kitchen.draw())
      kitchen.hear()
      assert.doesNotMatch(kitchen.draw(), /undefined|NaN|null|\[object/, page)
      assert.deepEqual(kitchen.view.asks().filter((ask) => !!ask).filter((ask) => !ask[4]).map(([, action]) => action), ['get_planned_recipes'], 'only the plan is asked again after a change')
    }
  }
  assert.match(open({ isAway: true }).draw(), /The plan did not come.*Norish is away/s)
})

test('a day gets another dinner, and a second tap gives back the first', async () => {
  const { app, view, asked, hear, planned, draw } = open()
  app.open('Plan:carbonara')
  hear()
  const isDone = view.does.plan(thirdDay)
  assert.match(draw(), /aria-pressed="true".*Instead of Leek soup<\/small>/s)
  void view.does.plan(thirdDay)
  await isDone
  assert.deepEqual(asked.map(([action]) => action), ['plan_recipe', 'unplan_recipe'])
  hear()
  assert.deepEqual(planned()[1], [thirdDay, 'carbonara'])
  await view.does.plan(thirdDay)
  hear()
  assert.deepEqual(planned()[1], [thirdDay, 'soup'])
})

test('a dinner that cannot be planned leaves the one that was there', async () => {
  const { app, view, planned, draw } = open({ refuses: ['plan_recipe'] })
  app.open('Plan:carbonara')
  await assert.rejects(async () => view.does.plan(thirdDay), /No\./)
  assert.deepEqual(planned()[1], [thirdDay, 'soup'])
  assert.match(draw(), /Leek soup<\/small>/)
})

test('a day with a dinner gets more, and what is taken off is only that', async () => {
  const { app, view, hear, planned, draw } = open()
  const onFifth = () => planned().filter(([day]) => day === fifthDay).map(([, id]) => id)
  assert.match(draw(), /Lentil curry.*Lunch: Frittata with courgette.*Snack: Pancakes/s)
  app.open(`Recipe:soup ${fifthDay}`)
  hear()
  assert.equal(app.my.slot, 'Snack', 'dinner and lunch are there already')
  await view.does.planHere(app.page.about ?? '')
  hear()
  assert.deepEqual(onFifth(), ['curry', 'frittata', 'pancakes', 'soup'])
  app.open('Plan:pancakes')
  assert.equal(app.my.slot, 'Snack', 'where it is planned')
  await view.does.plan(fifthDay)
  assert.deepEqual(onFifth(), ['curry', 'frittata', 'soup'])
  app.open(`Recipe:pancakes ${tomorrow}`)
  assert.equal(app.my.slot, 'Dinner')
})

test('a step has its ingredients, for as many people as chosen', () => {
  const { app, view, hear, draw } = open()
  const uses = () => [...draw().matchAll(/<li><b>([^<]*)<\/b>([^<]*)<\/li>/g)].map(([, amount, name]) => `${amount} ${name}`)
  app.open('Recipe:risotto')
  hear()
  assert.match(draw(), /<b>For 4<\/b>/)
  app.open('Cook:risotto')
  assert.deepEqual(uses(), ['400 g mushrooms', '10 g butter'])
  app.back()
  view.does.people('2')
  app.open('Cook:risotto')
  assert.deepEqual(uses(), ['600 g mushrooms', '15 g butter'])
})

test('a long step that was cut has each ingredient where it is named', () => {
  const lines = ['# Dough', 'leeks, in rings', 'butter', 'red onion', 'salt'].map((ingredientName, order) => ({ ingredientName, order, amount: 1 }))
  const step = `Cut the leek. ${'Reduce the heat and wait. '.repeat(14)}Then melt the butter.`
  const all = stepsOf({ recipeIngredients: lines, steps: [{ step, stepIngredients: [{ ingredientOrder: 4, share: 1, order: 2 }, { ingredientOrder: 1, share: 1, order: 0 }, { ingredientOrder: 2, share: 0.5, order: 1 }, { ingredientOrder: 9, share: 1, order: 3 }] }] })
  assert.deepEqual(all.map(({ uses }) => uses.map(({ line, share }) => [line.ingredientName, share])), [[['leeks, in rings', 1], ['salt', 1]], [['butter', 0.5]]])
})

test('a recipe chosen for a day is planned there, and the page is Food again', async () => {
  const { app, view, hear, planned, draw } = open()
  app.open(`Recipes:${tomorrow}`)
  app.open(`Recipe:curry ${tomorrow}`)
  hear()
  assert.match(draw(), /Plan for/)
  const isDone = view.does.planHere(app.page.about ?? '')
  assert.equal(app.page.name, 'Food')
  assert.match(draw(), /Lentil curry/)
  await isDone
  assert.deepEqual(planned()[1], [tomorrow, 'curry'])
})

test('groceries that failed halfway go on where they stopped', async () => {
  const refuses: string[] = []
  const { app, view, asked, hear } = open({ refuses })
  app.open('Recipe:soup')
  hear()
  const call = app.aplat.call
  app.aplat.call = async (...all) => { if (asked.length === 2) refuses.push('add_grocery'); return call(...all) }
  await assert.rejects(async () => view.does.buy('soup'))
  refuses.length = 0
  app.aplat.call = call
  await view.does.buy('soup')
  assert.deepEqual(asked.map(([, { name }]) => name), ['leeks', 'potatoes', 'stock', 'stock', 'cream'])
  assert.equal(app.my.bought.soup.isDone, true)
})

test('pictures and searches are asked when someone stopped typing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { app, view, hear, draw } = open()
  app.open('Recipes')
  hear()
  const asksOf = (action: string) => view.asks().filter((ask) => ask && ask[1] === action)
  view.typed.recipes('cur')
  assert.deepEqual([asksOf('get_picture').length, asksOf('search_recipes').length], [1, 1])
  assert.match(draw(), /Lentil curry/)
  t.mock.timers.tick(500)
  assert.deepEqual([asksOf('get_picture').length, asksOf('search_recipes').length], [2, 2])
})

test('a picture that does not come is not asked every minute', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 28, 17, 46) })
  const { view, app } = open()
  const pictures = () => view.asks().filter((ask) => ask && ask[1] === 'get_picture').length
  const { answer } = app
  assert.equal(pictures(), 1)
  app.answer = (ask) => (ask[1] === 'get_picture' ? { answer: null, problem: 'Gone.', at: null } : answer(ask))
  assert.equal(pictures(), 0)
  t.mock.timers.tick(14 * 60_000)
  assert.equal(pictures(), 1)
})

test('cooking goes on where it stopped, and starts again after the last step', () => {
  const { app, view, hear } = open()
  app.open('Cook:risotto')
  hear()
  view.does.step('2')
  app.back()
  assert.equal(view.says().isCooking, true)
  app.open('Cook:risotto')
  assert.equal(app.my.cooking?.step, 2)
  view.does.timer('18')
  assert.deepEqual(app.timers, [{ end: '18', name: 'Mushroom, step 3' }])
  view.does.done()
  assert.deepEqual([app.page.name, view.says().isCooking], ['Food', false])
})

test('a page that starts again in the middle of cooking goes on at the same step, for as many people', () => {
  const pocket: Record<string, unknown> = {}
  const first = open({ pocket })
  first.app.open('Recipe:risotto')
  first.hear()
  first.view.does.people('2')
  first.app.open('Cook:risotto')
  first.view.does.step('3')
  const later = JSON.parse(JSON.stringify(pocket))
  const again = open({ pocket: later })
  assert.equal(again.view.says().isCooking, true)
  again.app.open('Cook:risotto')
  again.view.does.parts()
  assert.match(again.draw(), /Step 4 of 6.*450 g/s)
  again.view.does.done()
  assert.equal(later.cooking, null)
  assert.equal(open({ pocket: { cooking: { ...Object(pocket.cooking), step: 'three' } } }).view.says().isCooking, false)
})

test('what was cooked and bought yesterday starts from the beginning today', async () => {
  const { app, view, hear, draw } = open()
  app.open('Cook:risotto')
  hear()
  view.does.step('2')
  await view.does.buy('risotto')
  app.back()
  app.open('Recipe:risotto')
  assert.match(draw(), /Go on cooking.*On the list/s)
  const yesterday = <One extends object | null>(one: One) => ({ ...one, day: '2020-01-01' })
  app.set({ cooking: yesterday(app.my.cooking), bought: { risotto: yesterday(app.my.bought.risotto) } })
  assert.match(draw(), /Start cooking.*Add to groceries/s)
})

test('Home hears what there is to eat and to buy', async () => {
  const { view } = open({ items: [{ id: '1', text: 'Eggs', done: false }, { id: '2', text: 'Bread', done: true }, { id: '3', text: 'Pecorino', done: false }] })
  await settled()
  const { dinner, toBuy } = view.says()
  assert.deepEqual([dinner?.title, dinner?.minutes, dinner?.people, dinner?.picture?.slice(0, 5)], ['Mushroom risotto', 45, 4, 'data:'])
  assert.deepEqual(toBuy, ['2 things to buy', 'Eggs, Pecorino'])
  assert.deepEqual(open().view.says().toBuy, ['Nothing to buy', 'The list is empty'])
})

test('what is bought already comes last, what is ticked now stays where it is', () => {
  const items = [{ id: 'a', done: true }, { id: 'b', done: true }, { id: 'c', done: false }]
  assert.deepEqual(boughtLast(items, ['a']).map(({ id }) => id), ['b', 'c', 'a'])
})
