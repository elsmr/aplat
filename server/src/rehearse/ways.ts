/** How a dashboard is tried. A real screen is always live. */
export type Way = 'live' | 'look' | 'made-up'
/** What Demo can be like. */
export type State = 'usual' | 'empty' | 'many' | 'long' | 'away'

/** What someone wants to see. `state`, `at` (the moment that it is there) and `answers`, by app and action, are only for Demo. */
export type Tried = { way?: Way, state?: State, at?: string, answers?: Readonly<Record<string, object>> }

type Words<T> = readonly { id: T, name: string, what: string }[]
export const WAYS: Words<Way> = [
  { id: 'look', name: 'Look only', what: 'Real data. What you press is only pretended.' },
  { id: 'made-up', name: 'Demo', what: 'A home that does not exist, so nothing is real and all can be pressed.' },
  { id: 'live', name: 'Live', what: 'Real data, and what you press happens for real.' },
]
export const STATES: Words<State> = [
  { id: 'usual', name: 'As usual', what: 'What the apps mostly say.' },
  { id: 'empty', name: 'Nothing there', what: 'Every list is empty.' },
  { id: 'many', name: 'A lot', what: 'Every list is very long.' },
  { id: 'long', name: 'Long texts', what: 'Names and texts are much longer.' },
  { id: 'away', name: 'App offline', what: 'No app answers.' },
]
const from = <T extends string>(all: Words<T>, what: string) => (id: unknown): T => {
  const found = all.find((one) => one.id === id)
  if (!found) throw new Error(`"${what}" must be one of: ${all.map((one) => one.id).join(', ')}.`)
  return found.id
}
export const readWay = from(WAYS, 'way')
export const readState = from(STATES, 'state')
