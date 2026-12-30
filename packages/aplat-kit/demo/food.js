/** The kitchen of the home in `house.js`: what Norish would answer. */
const part = (ingredientName, amount = null, unit = null) => ({ ingredientName, amount, amountMax: null, unit })

/** `[id, name, minutes, servings, tags, ingredients, steps]`. A step is a text, or `[text, ...uses]` with the places of its ingredients, or `[place, share]`. */
const RECIPES = [
  ['risotto', 'Mushroom risotto', 45, 4, ['vegetarian', 'rice'], [part('arborio rice', 300, 'gram'), part('mushrooms', 400, 'gram'), part('parmesan', 100, 'gram'), part('onion', 1), part('white wine', 100, 'milliliter'), part('stock', 1, 'liter'), part('butter', 40, 'gram')], [
    ['Fry the mushrooms in a large pan on high heat until they are brown, about 8 minutes. Take them out.', 1, [6, 0.25]], ['Soften the onion in the same pan with a little butter, on low heat, 5 minutes.', 3, [6, 0.25]],
    ['Stir the rice for 2 minutes until the edges turn clear. Then add the wine.', 0, 4], ['Add the stock, spoon by spoon. Keep stirring for 18 minutes. Wait until it is almost gone before the next.', 5],
    ['Take the pan off the heat. Stir in the butter and parmesan, cover it and let it rest for 2 minutes.', [6, 0.5], 2], 'Put the mushrooms on top. Pepper, lemon, serve at once.']],
  ['soup', 'Leek soup', 30, 4, ['vegetarian', 'soup'], [part('leeks', 3), part('potatoes', 400, 'gram'), part('stock', 1, 'liter'), part('cream', 0.5, 'deciliter')], [['Cut the leeks and potatoes.', 0, 1], ['Boil them in the stock for 20 minutes.', 2], ['Blend, and add the cream.', 3]]],
  ['curry', 'Lentil curry', 35, 4, ['vegetarian', 'indian'], [part('red lentils', 250, 'gram'), part('coconut milk', 400, 'milliliter'), part('curry paste', 2, 'tablespoon'), part('spinach', 200, 'gram')], [['Fry the curry paste for 1 minute.', 2], ['Add the lentils and coconut milk and let it simmer for 20 minutes.', 0, 1], 'Stir in the spinach.']],
  ['pancakes', 'Pancakes', 25, 4, ['vegetarian'], [part('flour', 250, 'gram'), part('milk', 500, 'milliliter'), part('eggs', 2)], [['Whisk everything until it is smooth.', 0, 1, 2], 'Bake each pancake 2 minutes on each side.']],
  ['salmon', 'Salmon from the oven with lemon and dill', 25, 2, ['fish'], [part('salmon', 300, 'gram'), part('lemon', 1), part('dill', 10, 'gram')], ['Heat the oven to 200 degrees.', 'Bake the salmon with the lemon for 15 minutes.', 'Put the dill on top.']],
  ['carbonara', 'Spaghetti carbonara', 25, 4, ['pasta'], [part('spaghetti', 320, 'gram'), part('guanciale', 150, 'gram'), part('egg yolks', 6), part('pecorino', 50, 'gram'), part('black pepper')], ['Boil the spaghetti for 10 minutes.', 'Fry the guanciale in 5 minutes until it is crisp.', 'Stir the egg yolks and pecorino together, and mix everything off the heat.']],
  ['chicken', 'Roast chicken with potatoes, carrots and a sauce of everything that is left in the pan', 95, 6, ['chicken'], [
    part('# For the chicken'), part('chicken (about 1.5 kg, at room temperature for an hour)', 1), part('butter, soft', 80, 'gram'), part('lemon', 1), part('garlic', 1, 'head'), part('thyme', 6, 'sprig'), part('rosemary', 2, 'sprig'), part('salt', 2, 'teaspoon'), part('black pepper'),
    part('# For the vegetables'), part('potatoes that stay firm (like Charlotte), in halves', 1.5, 'kilogram'), part('carrots', 6), part('red onions', 3), part('parsnips', 2), part('olive oil', 3, 'tablespoon'), part('bay leaves', 2),
    part('# For the sauce'), part('white wine', 150, 'milliliter'), part('chicken stock', 0.5, 'liter'), part('flour', 1, 'tablespoon'), part('mustard', 1, 'teaspoon'), part('cream', 0.5, 'deciliter'), part('parsley, chopped', 0.5, 'bunch')], [
    '# The chicken', ['Take the chicken out of the fridge 1 hour before you start. Heat the oven to 200 degrees.', 1], ['Stir the salt, pepper and leaves of thyme through the butter. Loosen the skin of the breast with your fingers and push half of the butter under it. Rub the rest over the outside. Cut the lemon and the head of garlic in halves and put them inside, together with the rosemary. Tie the legs together with kitchen string. Leave it for 10 minutes while you do the vegetables.', 7, 8, 5, 2, 3, 4, 6],
    '# The vegetables', ['Mix the potatoes, carrots, onions and parsnips with the oil and bay leaves in a large roasting tin. Put the chicken on top.', 10, 11, 12, 13, 14, 15], 'Roast it for 20 minutes. Turn the oven down to 170 degrees and roast it for 50 to 60 minutes more. Pour the fat over it every 15 minutes.', 'Let the chicken rest for 15 minutes on a warm plate. Keep the vegetables warm in the oven.',
    '# The sauce', ['Put the tin on the stove, stir the flour through what is left in it and cook that for 1 minute. Add the wine and scrape everything loose. Pour in the stock and let it boil down for 8 minutes.', 19, 17, 18], ['Take it off the heat and stir in the mustard, cream and parsley.', 20, 21, 22]]],
  ['dal', 'Yellow dal with spinach', 40, 4, ['vegetarian', 'indian'], [part('yellow lentils', 300, 'gram'), part('spinach', 300, 'gram'), part('turmeric', 1, 'teaspoon')], ['Boil the lentils with the turmeric for 30 minutes.', 'Stir in the spinach.']],
  ['lasagne', 'Lasagne', 120, 6, ['pasta', 'oven'], [part('lasagne sheets', 250, 'gram'), part('minced beef', 500, 'gram'), part('tomatoes', 2, 'can')], ['Let the sauce simmer for 1.5 hours.', 'Build the layers and bake them for 30 minutes.']],
  ['mussels', 'Mussels in white wine', 20, 2, ['fish'], [part('mussels', 2, 'kilogram'), part('white wine', 200, 'milliliter'), part('leek', 1)], ['Soften the leek.', 'Steam the mussels in the wine for 6 minutes.']],
  ['frittata', 'Frittata with courgette', 25, 4, ['vegetarian', 'oven'], [part('eggs', 8), part('courgette', 2), part('feta', 150, 'gram')], ['Fry the courgette for 5 minutes.', 'Pour the eggs over it and bake it for 12 minutes.']],
  ['noodles', 'Noodles with peanut sauce', null, 2, ['asian'], [part('noodles', 200, 'gram'), part('peanut butter', 3, 'tablespoon'), part('soy sauce', 2, 'tablespoon')], ['Boil the noodles.', 'Stir the sauce through them.']],
].map(([id, name, totalMinutes, servings, tags, recipeIngredients, steps]) => ({
  id, name, totalMinutes, prepMinutes: null, cookMinutes: null, servings, tags: tags.map((tag) => ({ name: tag })), image: `/recipes/${id}.svg`, recipeIngredients: recipeIngredients.map((one, order) => ({ ...one, order })),
  steps: steps.map((one, i) => { const [step, ...uses] = [one].flat(); return { order: i, step, stepIngredients: uses.map((use, order) => { const [ingredientOrder, share = 1] = [use].flat(); return { ingredientOrder, share, order } }) } }),
  images: [{ image: `/recipes/${id}.svg` }],
}))
const recipe = (id) => { const one = RECIPES.find((other) => other.id === id); if (!one) throw new Error('Norish does not know this recipe.'); return one }

/** A plate, different for each recipe. */
const plate = (path) => {
  const seed = [...path].reduce((sum, letter) => sum + letter.charCodeAt(0), 0)
  const bits = Array.from({ length: 40 }, (_, i) => { const [turn, far] = [i * 2.4 + seed, 14 * Math.sqrt(i)]; return `<circle cx="${200 + far * Math.cos(turn)}" cy="${200 + far * Math.sin(turn)}" r="${9 + (i * seed) % 12}" fill="hsl(0 0% ${15 + (i * seed) % 60}%)"/>` })
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#777"/><circle cx="200" cy="200" r="170" fill="#eee"/><circle cx="200" cy="200" r="125" fill="#ccc"/>${bits.join('')}</svg>`)}`
}

const lineOf = ({ ingredientName, amount, unit }) => [amount, unit, ingredientName].filter((one) => one !== null).join(' ')
/** A recipe as a thing of the home answers it. */
export const recipeFor = (id) => {
  const { name, totalMinutes, image, recipeIngredients, steps } = recipe(id)
  return { title: name, ingredients: recipeIngredients.map(lineOf), steps: steps.map(({ step }) => step), minutes: totalMinutes, picture: image }
}
export const plateFor = plate

/** `house` has the things `meals` and `groceries`: `get(name)` and `change(name, fields)`. */
export const foodActions = (house, clock = () => new Date()) => {
  const dayOf = (later) => { const now = clock(); return new Date(now.getFullYear(), now.getMonth(), now.getDate() + later).toLocaleDateString('sv') }
  const note = (title, later) => ({ id: `plan-${title}`, version: 1, date: dayOf(later), slot: 'Dinner', itemType: 'note', recipeId: null, title, recipeName: null, recipeImage: null, servings: null })
  const planned = (id, later, slot = 'Dinner') => ({ id: `plan-${id}-${later}`, version: 1, date: dayOf(later), slot, itemType: 'recipe', recipeId: id, title: null, recipeName: recipe(id).name, recipeImage: recipe(id).image, servings: recipe(id).servings })
  let count = 0
  let plan = [planned('risotto', 0), planned('soup', 2), planned('curry', 4), planned('carbonara', 6), planned('frittata', 4, 'Lunch'), planned('pancakes', 4, 'Snack'), note('Pizza at Nora\'s', 5)]
  /** The thing `meals` comes from the same plan. */
  const tell = () => house.change('meals', { meals: plan.map(({ date, slot, title, recipeName, recipeId, servings }) => ({ day: date, moment: slot.toLowerCase(), title: recipeName ?? title, people: servings, recipe: recipeId, picture: recipeId && recipe(recipeId).image })) })
  tell()
  return {
    search_recipes: ({ search = '', limit = 20, cursor = 0, tags = [], maxCookingTime = Infinity }) => {
      const words = search.toLowerCase().split(/\s+/).filter(Boolean)
      const all = RECIPES.filter((one) => words.every((word) => [one.name, ...one.recipeIngredients.map((each) => each.ingredientName)].join(' ').toLowerCase().includes(word)))
        .filter((one) => tags.every((tag) => one.tags.some(({ name }) => name === tag)) && (maxCookingTime === Infinity || (one.totalMinutes !== null && one.totalMinutes <= maxCookingTime)))
      const next = Number(cursor) + limit
      return { recipes: all.slice(Number(cursor), next).map(({ id, name, image, servings, totalMinutes, tags: own }) => ({ id, name, image, servings, totalMinutes, tags: own })), total: all.length, nextCursor: next < all.length ? next : null }
    },
    get_recipe: ({ id }) => recipe(id),
    get_picture: ({ path }) => plate(String(path)),
    get_planned_recipes: ({ from = dayOf(0), to = dayOf(6) }) => plan.filter(({ date }) => date >= from && date <= to).toSorted((a, b) => a.date.localeCompare(b.date)),
    plan_recipe: ({ recipeId, date, slot = 'Dinner' }) => {
      const one = { ...planned(recipeId, 0, slot), id: `plan-${recipeId}-${++count}`, date }
      plan = [...plan, one]
      tell()
      return { id: one.id }
    },
    unplan_recipe: ({ id }) => {
      plan = plan.filter((one) => one.id !== id)
      tell()
      return null
    },
    add_grocery: ({ name, amount = null, unit = null }) => {
      const { items } = house.get('groceries')
      const text = [amount, unit, name].filter((one) => one !== null).join(' ')
      house.change('groceries', { items: [...items, { id: `new-${items.length}`, text, name, amount, unit, group: null, done: false }] })
      return {}
    },
    list_groceries: () => house.get('groceries').items.map(({ id, text, name = text, amount = null, unit = null, done }, sortOrder) => ({ id, name, unit, amount, isDone: done, storeId: null, sortOrder, version: 1 })),
    list_stores: () => [],
    set_grocery_done: ({ id, done }) => {
      house.change('groceries', { items: house.get('groceries').items.map((one) => (one.id === id ? { ...one, done } : one)) })
      return {}
    },
  }
}
