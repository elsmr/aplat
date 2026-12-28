import { WORDS } from '../../things/kinds.ts'
import type { Item, Meal, Recipe } from '../../things/kinds.ts'

export type Row = Readonly<Record<string, unknown>>

const MOST_ROWS = 500
const MOST_FOR_STEP = 2000

export const rowsOf = (list: unknown): Row[] => {
  if (!Array.isArray(list)) throw new Error('Norish sent something strange.')
  return list.slice(0, MOST_ROWS).map((row) => Object(row))
}

/** Norish writes a link to another recipe in a text as [name](id:...). */
const LINK = /\[([^\]]*)\]\(id:[^)]*\)/g
/** Cuts between characters, never in the middle of an emoji. */
const cut = (text: string, most: number) => (text.length <= most ? text : `${[...text.slice(0, most)].slice(0, -1).join('')}…`)
const textOf = (value: unknown, most = 200) => (typeof value === 'string' ? cut(value.trim(), most).replace(LINK, '$1') || null : null)
const numberOf = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const idOf = (value: unknown) => (typeof value === 'string' && value.length <= 100 ? value || null : null)
/** Only a path on Norish itself, so that the key never goes elsewhere. */
const pictureOf = (value: unknown) => (typeof value === 'string' && value.startsWith('/') && value.length <= 300 ? value : null)

const orderOf = ({ sortOrder, order }: Row) => numberOf(sortOrder ?? order) ?? Number.MAX_SAFE_INTEGER
const byOrder = (a: Row, b: Row) => orderOf(a) - orderOf(b)

/** Like "500 g flour" or "2–3 eggs". */
const lineOf = (name: unknown, { amount, amountMax, unit }: Row) => {
  const amounts = [amount, amountMax].map(numberOf).filter((one) => one !== null).map((one) => Number(one.toFixed(2)))
  return [[...new Set(amounts)].join('–'), textOf(unit, 40), textOf(name)].filter(Boolean).join(' ')
}

/** In the order of the shops, what has no shop at the end. */
export const itemsOf = (groceries: readonly Row[], stores: readonly Row[]): Item[] => {
  const shops = stores.toSorted(byOrder)
  const shopOf = ({ storeId }: Row) => {
    const place = shops.findIndex(({ id }) => id === storeId)
    return place < 0 ? shops.length : place
  }
  return groceries.toSorted((a, b) => shopOf(a) - shopOf(b) || byOrder(a, b)).flatMap((row) => {
    const [id, text] = [idOf(row.id), lineOf(row.name, row)]
    return id && text ? [{ id, text, group: textOf(shops[shopOf(row)]?.name), done: row.isDone === true }] : []
  })
}

/** Notes, like "Pizza at Anna's", are meals without a recipe. */
export const mealsOf = (planned: readonly Row[]): Meal[] => {
  const momentOf = ({ slot }: Row) => WORDS.meals.findIndex((word) => word === String(slot).toLowerCase())
  const dayOf = ({ date }: Row) => /^\d{4}-\d\d-\d\d/.exec(String(date))?.[0] ?? ''
  return planned.toSorted((a, b) => dayOf(a).localeCompare(dayOf(b)) || momentOf(a) - momentOf(b) || byOrder(a, b)).flatMap((row) => {
    const [day, title] = [dayOf(row), textOf(row.recipeName) ?? textOf(row.title)]
    return day && title
      ? [{ day, moment: WORDS.meals[momentOf(row)] ?? null, title, people: numberOf(row.servings), recipe: idOf(row.recipeId), picture: pictureOf(row.recipeImage) }]
      : []
  })
}

/** A recipe can have every line twice, in metric and in American units. Gives those that it is set to, in order. */
export const linesOf = (list: unknown, { systemUsed: system }: Row) => {
  const all = rowsOf(list).toSorted(byOrder)
  const own = all.filter(({ systemUsed }) => systemUsed === system)
  return own.length ? own : all
}

export const recipeOf = (json: unknown): Recipe => {
  const recipe: Row = Object(json)
  const title = textOf(recipe.name)
  if (!title) throw new Error('Norish sent something strange.')
  const [prepare, cook] = [numberOf(recipe.prepMinutes), numberOf(recipe.cookMinutes)]
  return {
    title,
    ingredients: linesOf(recipe.recipeIngredients, recipe).map((row) => lineOf(row.ingredientName, row)).filter(Boolean),
    steps: linesOf(recipe.steps, recipe).flatMap(({ step }) => textOf(step, MOST_FOR_STEP) ?? []),
    minutes: numberOf(recipe.totalMinutes) ?? (prepare === null && cook === null ? null : (prepare ?? 0) + (cook ?? 0)),
    picture: rowsOf(recipe.images).toSorted(byOrder).map(({ image }) => pictureOf(image)).find(Boolean) ?? null,
  }
}
