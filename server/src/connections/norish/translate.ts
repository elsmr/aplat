import * as v from 'valibot'
import { LOOSELY, maybe, read } from '../../contract.ts'
import { WORDS } from '../../things/kinds.ts'
import type { Item, Meal, Recipe } from '../../things/kinds.ts'

export type Row = Readonly<Record<string, unknown>>

const MOST_ROWS = 500
const MOST_FOR_STEP = 2000

export const STRANGE = 'Norish sent something strange.'
const ROWS = v.array(LOOSELY)
const LINES = v.array(v.unknown())
/** As Norish sends them, because pages get them so. */
export const rowsOf = (list: unknown): Row[] => {
  return read(ROWS, list, STRANGE).slice(0, MOST_ROWS)
}

const [TEXT, NUMBER] = [maybe(v.string()), maybe(v.pipe(v.number(), v.finite()))]
const ID = maybe(v.pipe(v.string(), v.minLength(1), v.maxLength(100)))
/** Only a path on Norish itself, so that the key never goes elsewhere. */
const PICTURE = maybe(v.pipe(v.string(), v.startsWith('/'), v.maxLength(300)))
const ORDER = v.object({ sortOrder: NUMBER, order: NUMBER })
const AMOUNT = { amount: NUMBER, amountMax: NUMBER, unit: TEXT }
const STORE = v.object({ id: v.optional(v.unknown()), name: TEXT })
const GROCERY = v.object({ ...AMOUNT, id: ID, name: TEXT, storeId: v.optional(v.unknown()), isDone: maybe(v.boolean()) })
const PLANNED = v.object({ date: TEXT, slot: TEXT, recipeName: TEXT, title: TEXT, servings: NUMBER, recipeId: ID, recipeImage: PICTURE })
const INGREDIENT = v.object({ ...AMOUNT, ingredientName: TEXT })
const STEP = v.object({ step: TEXT })
const IMAGE = v.object({ image: PICTURE })
const RECIPE = v.looseObject({ name: v.string(), prepMinutes: NUMBER, cookMinutes: NUMBER, totalMinutes: NUMBER, recipeIngredients: LINES, steps: LINES, images: LINES })

/** Norish writes a link to another recipe in a text as [name](id:...). */
const LINK = /\[([^\]]*)\]\(id:[^)]*\)/g
/** Cuts between characters, never in the middle of an emoji. */
const cut = (text: string, most: number) => (text.length <= most ? text : `${[...text.slice(0, most)].slice(0, -1).join('')}…`)
const textOf = (value: string | null, most = 200) => (value === null ? null : cut(value.trim(), most).replace(LINK, '$1') || null)

const orderOf = (row: Row) => { const { sortOrder, order } = read(ORDER, row); return sortOrder ?? order ?? Number.MAX_SAFE_INTEGER }
const byOrder = (a: Row, b: Row) => orderOf(a) - orderOf(b)

/** Like "500 g flour" or "2–3 eggs". */
const lineOf = (name: string | null, { amount, amountMax, unit }: v.InferOutput<typeof INGREDIENT> | v.InferOutput<typeof GROCERY>) => {
  const amounts = [amount, amountMax].filter((one) => one !== null).map((one) => Number(one.toFixed(2)))
  return [[...new Set(amounts)].join('–'), textOf(unit, 40), textOf(name)].filter(Boolean).join(' ')
}

/** In the order of the shops, what has no shop at the end. */
export const itemsOf = (groceries: readonly Row[], stores: readonly Row[]): Item[] => {
  const shops = stores.toSorted(byOrder).map((one) => read(STORE, one))
  const shopOf = ({ storeId }: Row) => {
    const place = shops.findIndex(({ id }) => id === storeId)
    return place < 0 ? shops.length : place
  }
  return groceries.toSorted((a, b) => shopOf(a) - shopOf(b) || byOrder(a, b)).flatMap((one) => {
    const { id, name, isDone, ...row } = read(GROCERY, one)
    const text = lineOf(name, { id, name, isDone, ...row })
    return id && text ? [{ id, text, group: textOf(shops[shopOf(row)]?.name ?? null), done: isDone === true }] : []
  })
}

/** Notes, like "Pizza at Anna's", are meals without a recipe. */
export const mealsOf = (planned: readonly Row[]): Meal[] => {
  type Planned = v.InferOutput<typeof PLANNED>
  const momentOf = ({ slot }: Planned) => WORDS.meals.findIndex((word) => word === slot?.toLowerCase())
  const dayOf = ({ date }: Planned) => /^\d{4}-\d\d-\d\d/.exec(date ?? '')?.[0] ?? ''
  return planned.toSorted(byOrder).map((one) => read(PLANNED, one)).toSorted((a, b) => dayOf(a).localeCompare(dayOf(b)) || momentOf(a) - momentOf(b)).flatMap((row) => {
    const [day, title] = [dayOf(row), textOf(row.recipeName) ?? textOf(row.title)]
    return day && title
      ? [{ day, moment: WORDS.meals[momentOf(row)] ?? null, title, people: row.servings, recipe: row.recipeId, picture: row.recipeImage }]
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
  const recipe = read(RECIPE, json, STRANGE)
  const { prepMinutes: prepare, cookMinutes: cook } = recipe
  const title = textOf(recipe.name)
  if (!title) throw new Error(STRANGE)
  return {
    title,
    ingredients: linesOf(recipe.recipeIngredients, recipe).map((one) => read(INGREDIENT, one)).map((row) => lineOf(row.ingredientName, row)).filter(Boolean),
    steps: linesOf(recipe.steps, recipe).flatMap((one) => textOf(read(STEP, one).step, MOST_FOR_STEP) ?? []),
    minutes: recipe.totalMinutes ?? (prepare === null && cook === null ? null : (prepare ?? 0) + (cook ?? 0)),
    picture: rowsOf(recipe.images).toSorted(byOrder).map((one) => read(IMAGE, one).image).find(Boolean) ?? null,
  }
}
