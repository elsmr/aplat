/**
 * The views, each with a file of its own. Each is a function that gets `app` and gives, all optional except `pages`:
 * - `pages`: by name, `{ title, back, hasDock, hasTimers, isThere, opened, aside, keepsAside, draw, drawn }`. Only `draw` must be there. `aside` stands at the right in the head and gives way to a message, unless it `keepsAside`. All get what comes after the name: "12" for `Recipe:12`.
 * - `state`: what it remembers at the start. Later it is `app.my`, and `app.set({ … })` changes a part of it and draws.
 * - `does`: what its buttons do, by the name in `on`. When one fails, its reason stands at the finger. `typed`, `entered` and `focused`: the same for the letters, the black key and the cursor of a `field`.
 * - `fails`: what the page says when what was entered in a field fails, `{ groceries: (text) => `${text} is not on the list` }`.
 * - `asks`: `{ week: ['norish', 'get_planned_recipes', { from, to }, 600] }`, what to follow now. `app.answer('week')` has it. False follows nothing. A fifth value `true` keeps the answer and asks no more until it is that old.
 * - `apps`: `[['Food', 'utensils']]`, its pages for the grid of apps. `finds(text)`: `[{ sign, picture, title, about, act }]` for the search there.
 * - `says`: what other views may know of it, with `app.says('food')`.
 * - `everySecond`: for what ends by itself.
 * - `thing`: a name in `needs` that it is about, to say which app does not answer.
 */
import { apps } from './apps.js'
import { climate } from './climate.js'
import { energy } from './energy.js'
import { food } from './food.js'
import { home } from './home.js'
import { lights } from './lights.js'
import { quick } from './quick.js'
import { screen } from './screen.js'
import { time } from './time.js'
import { weather } from './weather.js'

export const VIEWS = { home, apps, time, lights, climate, quick, screen, food, energy, weather }

/** Of an answer that is not there yet. */
const NONE = { answer: null, problem: null, at: null }
/** An answer stays for when someone comes back to it, so that a page is there at once. */
const MOST_KEPT = 60

/** Follows what is asked now and nothing else. `heard` is called after every answer. Examples of an app that is not connected are nothing here: a made-up kWh would look real. */
export const answersOf = (aplat, heard) => {
  let following = {}
  let answers = {}
  /** The keys of all that is asked now: their answers are never dropped. */
  let asked = new Set()
  const keyOf = (ask) => JSON.stringify(ask)
  const isKept = ([, , , every = 300, stays = false], { answer, at } = NONE) => stays && answer !== null && Date.now() - new Date(at ?? 0) < every * 1000
  const learn = (key, news) => {
    const { [key]: _, ...before } = answers
    const known = [...Object.entries(before), [key, news]]
    const spare = known.filter(([other]) => !asked.has(other)).slice(0, -MOST_KEPT).map(([other]) => other)
    answers = Object.fromEntries(known.filter(([other]) => !spare.includes(other)))
    heard()
  }
  return {
    ask: (asks) => {
      const all = asks.filter(Boolean).map((ask) => [keyOf(ask), ask])
      asked = new Set(all.map(([key]) => key))
      const wanted = Object.fromEntries(all.filter(([key, ask]) => !isKept(ask, answers[key])))
      Object.entries(following).filter(([key]) => !(key in wanted)).forEach(([, stop]) => stop())
      following = Object.fromEntries(Object.entries(wanted).map(([key, [connection, action, input, every = 300]]) => [key, following[key] ?? aplat?.follow(connection, action, input, (news) => learn(key, news.isSample ? NONE : news), { every }) ?? (() => {})]))
    },
    answerTo: (ask) => (ask && answers[keyOf(ask)]) || NONE,
  }
}
