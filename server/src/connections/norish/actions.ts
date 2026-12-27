import { afterAdding, afterTick } from '../../rehearse/changes.ts'
import type { KnownAction } from '../../things/kinds.ts'

const DAY = { type: 'string', format: 'date', description: 'Like 2026-12-26.' }
const ID = { type: 'string' }

/** Those of its documented API that pages need. The answers are as Norish gives them. */
export const OFFERS: readonly KnownAction[] = [
  { name: 'get_planned_recipes', changes: false, input: { type: 'object', properties: { from: DAY, to: DAY } }, what: 'What is planned: [{ id, date, slot, itemType, recipeId, title, recipeName, recipeImage, servings, calories }]. Without from and to today and the 6 days after it. A note has a title and no recipe.' },
  { name: 'get_recipe', changes: false, input: { type: 'object', properties: { id: ID }, required: ['id'] }, what: 'One whole recipe, by its recipeId.' },
  { name: 'search_recipes', changes: false, input: { type: 'object', properties: { search: { type: 'string' }, limit: { type: 'integer' }, tags: { type: 'array', items: { type: 'string' } } } }, what: 'Recipes: { recipes: [{ id, name, image, servings, totalMinutes }], total }. The newest first.' },
  { name: 'list_groceries', changes: false, input: { type: 'object', properties: {} }, what: 'The groceries: [{ id, name, unit, amount, isDone, storeId, sortOrder }].' },
  { name: 'list_stores', changes: false, input: { type: 'object', properties: {} }, what: 'The shops that groceries can belong to: [{ id, name, color, sortOrder }].' },
  { name: 'get_picture', changes: false, input: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }, what: 'The picture behind a recipeImage or image, as the address for an img.' },
  { name: 'set_grocery_done', changes: true, shows: afterTick, input: { type: 'object', properties: { id: ID, done: { type: 'boolean' } }, required: ['id', 'done'] }, what: 'Ticks a grocery off, or puts it back.' },
  { name: 'add_grocery', changes: true, shows: afterAdding, input: { type: 'object', properties: { name: { type: 'string' }, amount: { type: 'number' }, unit: { type: 'string' } }, required: ['name'] }, what: 'Puts something on the list of groceries. What is on it already gets more.' },
]
