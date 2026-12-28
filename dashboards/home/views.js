/**
 * The views that have a file of their own. Each is a function that gets `app` and gives, all optional except `pages`:
 * - `pages`: by name, `{ title, back, hasDock, isThere, opened, aside, draw, drawn }`. Only `draw` must be there. All get what comes after the name: "12" for `Recipe:12`.
 * - `state`: what it remembers at the start. Later it is `app.my`, and `app.set({ … })` changes a part of it and draws.
 * - `does`: what its buttons do, by the name in `on`. When one fails, its reason stands at the finger. `typed` and `entered`: the same for the letters and the black key of a `field`.
 * - `asks`: `{ week: ['norish', 'get_planned_recipes', { from, to }, 600] }`, what to follow now. `app.answer('week')` has it. False follows nothing.
 * - `apps`: `[['Food', 'utensils']]`, its pages for the grid of apps. `finds(text)`: `[{ sign, picture, title, about, act }]` for the search there.
 * - `says`: what Home may know of it.
 * - `thing`: a name in `needs` that it is about, to say which app does not answer.
 */
import { energy } from './energy.js'
import { food } from './food.js'
import { weather } from './weather.js'

export const VIEWS = { food, energy, weather }

/** Of an answer that is not there yet. */
const NONE = { answer: null, problem: null, at: null }
/** An answer stays for when someone comes back to it, so that a page is there at once. */
const MOST_KEPT = 60

/** Follows what is asked now and nothing else. `heard` is called after every answer. */
export const answersOf = (aplat, heard) => {
  let following = {}
  let answers = {}
  const keyOf = (ask) => JSON.stringify(ask)
  return {
    ask: (asks) => {
      const wanted = Object.fromEntries(asks.filter(Boolean).map((ask) => [keyOf(ask), ask]))
      Object.entries(following).filter(([key]) => !(key in wanted)).forEach(([, stop]) => stop())
      following = Object.fromEntries(Object.entries(wanted).map(([key, [connection, action, input, every = 300]]) => [key, following[key] ?? aplat?.follow(connection, action, input, (news) => {
        const { [key]: _, ...others } = answers
        answers = Object.fromEntries([...Object.entries(others), [key, news]].slice(-MOST_KEPT))
        heard()
      }, { every }) ?? (() => {})]))
    },
    answerTo: (ask) => (ask && answers[keyOf(ask)]) || NONE,
  }
}
