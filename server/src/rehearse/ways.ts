/** How a dashboard is tried. A real screen is always live. */
export type Way = 'live' | 'look' | 'made-up'
/** What made-up data can be like. */
export type State = 'usual' | 'empty' | 'many' | 'long' | 'missing' | 'away'

type Words<T> = readonly { id: T, name: string, what: string }[]
export const WAYS: Words<Way> = [
  { id: 'look', name: 'Look only', what: 'Real data. What you press is only pretended.' },
  { id: 'made-up', name: 'Made-up data', what: 'Nothing is real, so you can see it empty, full or broken.' },
  { id: 'live', name: 'Live', what: 'Real data, and what you press happens for real.' },
]
export const STATES: Words<State> = [
  { id: 'usual', name: 'As usual', what: 'What the apps mostly say.' },
  { id: 'empty', name: 'Nothing there', what: 'Every list is empty.' },
  { id: 'many', name: 'A lot', what: 'Every list is very long.' },
  { id: 'long', name: 'Long texts', what: 'Names and texts are much longer.' },
  { id: 'missing', name: 'Things missing', what: 'What the apps do not always say is not there.' },
  { id: 'away', name: 'App away', what: 'No app answers.' },
]
const from = <T extends string>(all: Words<T>, what: string) => (id: unknown): T => {
  const found = all.find((one) => one.id === id)
  if (!found) throw new Error(`"${what}" must be one of: ${all.map((one) => one.id).join(', ')}.`)
  return found.id
}
export const readWay = from(WAYS, 'way')
export const readState = from(STATES, 'state')
