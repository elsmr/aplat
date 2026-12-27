import type { KnownAction } from '../../things/kinds.ts'

type Json = Readonly<Record<string, any>>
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
