/**
 * Stands in for `window.aplat` when a page is open without the server. It answers with the `sample.json` of the page.
 * In the address: `dpi`, `shades` and `touch=1` for the screen, `at` for another moment than the one of the examples, and `state` to see a page that is `late`, `broken`, `empty` or `waiting`.
 */
const asked = new URLSearchParams(location.search)
const state = asked.get('state')
const { at: usual, ...sample } = await (await fetch('sample.json')).json()
const at = asked.get('at') || usual

const LATE = 3 * 3_600_000
/** Everything still has its place, only the lists have nothing in them. */
const emptied = (value) => (Array.isArray(value) ? [] : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, emptied(one)])) : value)
/** A key is an action, or an action and a piece of the input behind it, for one that is asked in more ways. */
const answerOf = (connection, action, input) => {
  const text = JSON.stringify(input ?? {})
  const [, answer] = Object.entries(sample[connection] ?? {})
    .filter(([key]) => key === action || (key.startsWith(`${action} `) && text.includes(key.slice(action.length + 1))))
    .toSorted(([a], [b]) => b.length - a.length)[0] ?? []
  return answer
}
const newsOf = (connection, action, input) => {
  const answer = answerOf(connection, action, input)
  if (answer === undefined || state === 'broken') return { answer: null, problem: `${connection} does not answer.`, at: null, isSample: true }
  if (state === 'late') return { answer, problem: `${connection} does not answer.`, at: new Date(new Date(at) - LATE).toISOString(), isSample: true }
  return { answer: state === 'empty' ? emptied(answer) : answer, problem: null, at, isSample: true }
}

export const aplat = {
  now: new Date(at),
  screen: { name: 'Example', width: innerWidth, height: innerHeight, dpi: Number(asked.get('dpi') ?? 227), shades: Number(asked.get('shades') ?? 2), touch: asked.get('touch') === '1' },
  follow: (connection, action, input, fn) => {
    let isOver = state === 'waiting'
    queueMicrotask(() => { if (!isOver) fn(newsOf(connection, action, input)) })
    return () => { isOver = true }
  },
  call: async (connection, action, input) => newsOf(connection, action, input).answer,
}
