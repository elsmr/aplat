import type { KnownAction } from '../../things/connection.ts'
import { afterAdding, afterPlanning, afterTick, afterUnplanning } from './after.ts'

const DAY = { type: 'string', format: 'date', description: 'Like 2026-12-26.' }
const ID = { type: 'string' }
export const SLOTS: readonly unknown[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack']

/** Those of its documented API that pages need. The answers are as Norish gives them. */
export const OFFERS: readonly KnownAction[] = [
  { name: 'get_planned_recipes', changes: false, input: { type: 'object', properties: { from: DAY, to: DAY } }, what: 'What is planned: [{ id, date, slot, itemType, recipeId, title, recipeName, recipeImage, servings, calories, version }]. Without from and to today and the 6 days after it. A note has a title and no recipe.' },
  { name: 'get_recipe', changes: false, input: { type: 'object', properties: { id: ID }, required: ['id'] }, what: 'One whole recipe, by its recipeId: { id, name, servings, totalMinutes, recipeIngredients: [{ ingredientName, amount, amountMax, unit }], steps: [{ step }], images: [{ image }], tags: [{ name }] } and more. Ingredients and steps are in order, and only in the units that the recipe is set to.' },
  { name: 'search_recipes', changes: false, input: { type: 'object', properties: { search: { type: 'string' }, limit: { type: 'integer' }, cursor: { type: 'integer' }, tags: { type: 'array', items: { type: 'string' } }, maxCookingTime: { type: 'integer', description: 'In minutes.' } } }, what: 'Recipes by words in their name and ingredients: { recipes: [{ id, name, image, servings, totalMinutes, tags }], total, nextCursor }. The newest first, 50 without a limit. Give nextCursor as cursor for those after them, null is the end.' },
  { name: 'list_groceries', changes: false, input: { type: 'object', properties: {} }, what: 'The groceries: [{ id, name, unit, amount, isDone, storeId, sortOrder }].' },
  { name: 'list_stores', changes: false, input: { type: 'object', properties: {} }, what: 'The shops that groceries can belong to: [{ id, name, color, sortOrder }].' },
  { name: 'get_picture', changes: false, input: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }, what: 'The picture behind a recipeImage or image, as the address for an img.' },
  { name: 'set_grocery_done', changes: true, shows: afterTick, input: { type: 'object', properties: { id: ID, done: { type: 'boolean' } }, required: ['id', 'done'] }, what: 'Ticks a grocery off, or puts it back.' },
  { name: 'add_grocery', changes: true, shows: afterAdding, input: { type: 'object', properties: { name: { type: 'string' }, amount: { type: 'number' }, unit: { type: 'string' } }, required: ['name'] }, what: 'Puts something on the list of groceries. What is on it already gets more.' },
  { name: 'plan_recipe', changes: true, shows: afterPlanning, input: { type: 'object', properties: { recipeId: ID, date: DAY, slot: { type: 'string', enum: SLOTS } }, required: ['recipeId', 'date'] }, what: 'Plans a recipe on a day, for dinner when it has no slot: { id } of what is planned. What was planned there stays.' },
  { name: 'unplan_recipe', changes: true, shows: afterUnplanning, input: { type: 'object', properties: { id: ID, version: { type: 'integer' } }, required: ['id', 'version'] }, what: 'Takes a recipe or note off its day, with the id and version that get_planned_recipes gives.' },
]
