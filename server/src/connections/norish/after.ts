import type { KnownAction } from '../../things/connection.ts'

type Json = Readonly<Record<string, unknown>>
type Shows = NonNullable<KnownAction['shows']>

export const afterTick: Shows = (input, { action, answer }) => {
  const { id, done } = Object(input)
  return action === 'list_groceries' && Array.isArray(answer) ? answer.map((one) => (one.id === id ? { ...one, isDone: done } : one)) : answer
}
/** What is on the list already gets more, as Norish does it. */
export const afterAdding: Shows = (input, { action, answer }) => {
  const { name, amount = null, unit = null } = Object(input)
  if (action !== 'list_groceries' || !Array.isArray(answer)) return answer
  const isSame = (one: Json) => !one.isDone && String(one.name).toLowerCase() === String(name).trim().toLowerCase() && (one.unit ?? null) === unit
  if (answer.some(isSame)) return answer.map((one) => (isSame(one) ? { ...one, amount: one.amount === null && amount === null ? null : (one.amount ?? 0) + (amount ?? 0) } : one))
  return [...answer, { id: `pretended-${name}`, name, unit, amount, isDone: false, storeId: null, sortOrder: answer.length }]
}
/** Norish answers with a name and picture, that nobody knows here unless the recipe is planned already. */
export const afterPlanning: Shows = (input, { action, input: asked, answer }) => {
  const { recipeId, date, slot = 'Dinner' } = Object(input)
  const { from, to } = Object(asked)
  if (action !== 'get_planned_recipes' || !Array.isArray(answer) || (from && date < from) || (to && date > to)) return answer
  const same = answer.find((one) => one.recipeId === recipeId)
  return [...answer, { itemType: 'recipe', title: null, recipeName: 'Recipe', recipeImage: null, servings: null, calories: null, ...same, id: `pretended-${date}-${slot}-${recipeId}`, recipeId, date, slot, version: 1 }]
}
export const afterUnplanning: Shows = (input, { action, answer }) =>
  (action === 'get_planned_recipes' && Array.isArray(answer) ? answer.filter((one) => one.id !== Object(input).id) : answer)
