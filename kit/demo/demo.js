/**
 * Demo: `window.home` and `window.aplat` of a home that does not exist, for any dashboard. What one presses there happens and stays until the page is closed.
 * It asks nobody and knows nothing of a real home: all that it says is in this folder. A server and `aplat dev` put the same code before the scripts of a page, see `script.js`.
 */
import { APPS, NAMES } from './apps.js'
import { openHouse } from './house.js'
import { own } from './own.js'

const MANY = 40
const LEAST = 30
const [MINUTE, HOUR] = [60_000, 3_600_000]
/** What a page that asks too much, or for something else, is told on a real screen. */
const NOT_ALLOWED = 'This page may not do that.'
const MOST_KEPT = 20_000
const MOST_TIMERS = 20

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const isLevel = (value) => typeof value === 'number' && value >= 0 && value <= 100
const isGo = (value) => value === true
/** The value as the thing gets it, null for one that makes no sense. As `ACTIONS` in `server/src/things/kinds.ts`. */
const READ = {
  switch: (value) => (typeof value === 'boolean' ? value : null), dim: (value) => (isLevel(value) ? Math.round(value) : null), volume: (value) => (isLevel(value) ? Math.round(value) : null),
  set: (value) => (Number.isFinite(value) ? Math.round(value * 10) / 10 : null), mode: (value, { modes }) => (modes.includes(value) ? value : null),
  tick: (value) => (isObject(value) && typeof value.item === 'string' && typeof value.done === 'boolean' ? value : null),
}
const QUESTIONS = ['recipe']

const MESSAGES = [['washing', 'The washing is done', 0.5], ['bins', 'Paper goes out tonight', 2], ['door', 'Someone was at the front door', 3], ['post', 'A parcel for you is at the neighbours', 4], ['filter', 'The filter of the ventilation is full', 26], ['leak', 'The battery of the leak sensor in the cellar is low', 27], ['car', 'The car is charged', 28], ['oven', 'The oven is warm', 29]]

const isWords = (field, value) => /\p{L}/u.test(value) && !/(^|_)(id|uid|key|who|kind|state|slot|moment|unit|type)$|Id$/i.test(field) && !/^\d{4}-\d\d|^(data|https?):|^\/|^[a-z_]+\.[a-z0-9_]+$/.test(value) && (/\s|^\p{Lu}/u.test(value))
const longer = (text) => `${text} with everything that belongs to it, Donaudampfschifffahrtsgesellschaft and the other half of ${text}`
const again = (item, round) => (round && isObject(item) ? Object.fromEntries(Object.entries(item).map(([name, value]) => [name, name === 'id' || name === 'uid' ? (typeof value === 'number' ? value + round * 1000 : `${value}-${round}`) : value])) : item)
/** The same answer, with nothing in its lists, with much more, or with long texts. */
const inState = (state, value, field = '', isInList = false) => {
  if (state === 'usual' || state === 'away') return value
  if (typeof value === 'string') return state === 'long' && isWords(field, value) ? longer(value) : value
  if (Array.isArray(value)) {
    if (state === 'empty') return []
    const isFull = state !== 'many' || isInList || !value.length || !isObject(value[0]) || value.length >= LEAST
    return (isFull ? value : Array.from({ length: LEAST }, (_, i) => again(value[i % value.length], Math.floor(i / value.length)))).map((one) => inState(state, one, field, true))
  }
  return isObject(value) ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, inState(state, one, name, isInList)])) : value
}

const wordsOf = (text) => String(text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((one) => one.length > 1)
/** What of this home fits best: the name counts more than what is asked. Never the same twice while there is another. */
const fitting = (all, name, ask, used) => {
  const [own, more] = [wordsOf(name.replace(/([A-Z])/g, ' $1')), wordsOf(ask)]
  const scoreOf = ({ id, label, words }) => { const has = new Set(wordsOf(`${id} ${label} ${words}`)); return own.filter((one) => has.has(one)).length * 3 + more.filter((one) => has.has(one)).length - (used.has(id) ? 100 : 0) }
  return all.map((one) => ({ one, score: scoreOf(one) })).toSorted((a, b) => b.score - a.score).map(({ one }) => one)
}

/** The things of this home for each name of the dashboard, as on a screen: `{ "lights/ha/light.desk": { id, can } }`. */
const placesFor = (needs, all) => {
  const used = new Set()
  const named = Object.entries(needs).filter(([, { many }]) => !many).flatMap(([name, { kind, can, ask }]) => {
    const [best] = fitting(all.filter(({ thing }) => thing.kind === kind).map(({ id, words, thing }) => ({ id, words, label: thing.label })), name, ask, used)
    if (!best) return []
    used.add(best.id)
    return [[name, { id: best.id, can }]]
  })
  const every = Object.entries(needs).filter(([, { many }]) => many).flatMap(([name, { kind, can }]) =>
    all.filter(({ id, thing, isHidden }) => thing.kind === kind && !isHidden && !used.has(id)).map(({ id, from }) => [`${name}/${from}/${id}`, { id, can }]))
  return Object.fromEntries([...named, ...every])
}

/** Things under the names that people gave them, whatever the answer looks like. As `pickedFrom` of the server. */
const pickedFrom = (answer) => (Array.isArray(answer) ? answer : Object.values(Object(answer)).find(Array.isArray) ?? []).flatMap(({ id, entity_id: entity, uid, name, title, attributes }) => {
  const own = id ?? entity ?? uid
  return own ? [{ id: String(own), name: String(name ?? title ?? attributes?.friendly_name ?? own) }] : []
})
/**
 * What `choices.json` says in Demo. Of what was chosen only words and pictures of the dashboard count, because all else is of a real home.
 * For the rest it takes something of the home that does not exist. `choices` as `readPackage` gives them, `chosen` as it is in the file.
 */
export const demoChoices = (choices, chosen = {}) => {
  const { apps, entities } = openHouse(() => new Date())
  const words = Object.fromEntries(entities().map(({ entity_id: id, words }) => [id, words]))
  const used = new Set()
  return Object.fromEntries(Object.entries(choices).map(([name, choice]) => {
    if ('of' in choice) return [name, choice.of.includes(chosen[name]) ? chosen[name] : choice.of[0]]
    if ('files' in choice) return [name, Array.isArray(chosen[name]) ? chosen[name] : []]
    if (!('from' in choice)) return [name, choice.example]
    if (choice.many && choice.none) return [name, []]
    const [app, action, input] = choice.from
    const all = pickedFrom(own(own(apps, app), action)?.(input ?? {})).map((one) => ({ ...one, label: one.name, words: own(words, one.id) ?? '' }))
    const best = fitting(all, name, choice.ask, used).slice(0, choice.many ? 2 : 1).map(({ id, name }) => ({ id, name }))
    for (const { id } of best) used.add(id)
    return [name, choice.many ? best : best[0] ?? null]
  }))
}

/** Whether there is something here for this action of this app. */
export const knows = (app, action) => {
  const all = { ...APPS, ...openHouse(() => new Date()).apps }
  return own(own(all, app), action) !== undefined
}

/**
 * `dashboard` is what `readPackage` gives, `screen` is { name, width, height, dpi, shades, touch, isLive }.
 * `state` is one of usual, away (no app answers), empty (every list), many (long lists) and long (long texts). `now` holds the clock still, for a picture that is always the same.
 * `store` is { get(name), set(name, value) } for what a page keeps, else that is gone with the page. `say` hears what Demo has no answer for. `answers` stand in for some, by app and action.
 * `facts` is what this screen is like: { battery, bars, messages }.
 */
export const openDemo = ({ dashboard, screen, state = 'usual', now, store, say = () => {}, answers = {}, facts = {} }) => {
  const clock = () => (now === undefined ? new Date() : new Date(now))
  const [began, isAway] = [clock(), state === 'away']
  const house = openHouse(clock, state === 'many' ? MANY : 0)
  const { uses = {}, needs = {}, messages: mayMessage = [] } = dashboard
  const places = placesFor(needs, Object.values(house.all()))
  const oldSince = isAway ? new Date(began.getTime() - HOUR / 4).toISOString() : null

  /** Everything is told a little later, as over the bridge of a screen, and each minute when the clock changed it. */
  const listening = (read) => (fn) => {
    let [isOver, last] = [false, '']
    const tell = () => queueMicrotask(() => {
      const next = read()
      const text = JSON.stringify({ ...next, at: null })
      if (isOver || text === last) return
      last = text
      fn(next)
    })
    const end = house.listen(tell)
    const timer = setInterval(tell, MINUTE)
    timer.unref?.()
    tell()
    return () => { isOver = true; clearInterval(timer); end() }
  }

  const view = () => {
    const all = house.all()
    const nameOf = (id) => Object.keys(places).find((name) => places[name].id === id)
    return { things: Object.fromEntries(Object.entries(places).map(([name, { id, can }]) => {
      const { thing } = all[id]
      const members = thing.members?.map(nameOf).filter(Boolean)
      const { events, items, meals, label } = thing
      return [name, { ...thing, ...inState(state, { ...(events && { events }), ...(items && { items }), ...(meals && { meals }), label }), ...(members && { members, others: thing.members.length - members.length }), can: [...can], oldSince }]
    })) }
  }
  const allowed = (name, what) => {
    if (typeof what !== 'string' || !Object.hasOwn(places, name) || !places[name].can.includes(what)) throw new Error(NOT_ALLOWED)
    if (isAway) throw new Error(`"${name}" is offline.`)
    return house.all()[places[name].id].thing
  }
  let letters = mayMessage.length ? MESSAGES.slice(0, facts.messages ?? (state === 'many' ? MESSAGES.length : 1)).map(([id, title, hours]) => ({ id, title, text: '', at: new Date(began.getTime() - hours * HOUR).toISOString(), hasMore: false })) : []
  const home = {
    version: 1,
    listen: listening(view),
    act: async (name, what, value) => {
      const thing = allowed(name, what)
      if (QUESTIONS.includes(what)) throw new Error(NOT_ALLOWED)
      const read = own(READ, what) ? READ[what](value, thing) : isGo(value) || null
      if (read === null) throw new Error(`"${what}" does not know this value.`)
      house.act(places[name].id, what, read)
    },
    ask: async (name, question, value) => {
      allowed(name, question)
      if (!QUESTIONS.includes(question)) throw new Error(NOT_ALLOWED)
      return inState(state, house.recipe(value))
    },
    picture: async (name, id) => {
      const { meals = [] } = own(places, name) ? house.all()[places[name].id].thing : {}
      if (!meals.some(({ picture }) => picture && picture === id)) throw new Error('This page does not have this picture.')
      return house.plate(id)
    },
    fresh: () => {},
    battery: { listen: listening(() => facts.battery ?? { power: 'battery', percent: 80 }) },
    air: { listen: listening(() => ({ celsius: 20.6, humidity: 45, isRoom: true })) },
    messages: { listen: listening(() => (mayMessage.includes('read') ? letters : [])), seen: (id) => { if (mayMessage.includes('seen')) letters = letters.filter((one) => one.id !== id); house.change('light.desk', {}) }, open: () => {} },
  }

  const nameOf = (app) => own(NAMES, app) ?? app
  const check = (app, action) => {
    if (typeof app !== 'string' || typeof action !== 'string' || !Object.hasOwn(uses, app) || !uses[app].includes(action)) throw new Error(`This page may not use "${action}" of "${app}". List it in "connections" in package.json.`)
  }
  const missing = new Set()
  /** What is not known is empty and not wrong, so that a page is seen as it is. */
  const answerTo = (app, action, given) => {
    const input = Object(given)
    check(app, action)
    if (isAway) throw new Error(`"${nameOf(app)}" does not answer.`)
    const known = own(own(answers, app), action)
    const answer = known ?? own(own(house.apps, app), action)?.(input) ?? own(own(APPS, app), action)?.(input, clock())
    if (known === undefined && !knows(app, action) && !missing.has(`${app} ${action}`)) {
      missing.add(`${app} ${action}`)
      say(`Demo has no answer for "${action}" of "${app}", so the page gets null.`)
    }
    return inState(state, answer ?? null)
  }
  /** A page is not told that it is in Demo: it has to be as it is with real answers. */
  const following = (app, action, input) => listening(() => {
    try {
      return { answer: answerTo(app, action, input), problem: null, at: clock().toISOString(), isSample: false }
    } catch ({ message }) {
      return { answer: null, problem: message, at: null, isSample: false }
    }
  })
  const pocket = new Map()
  const kept = store ?? { get: (name) => pocket.get(name) ?? null, set: (name, value) => { pocket.set(name, value) } }
  let pages = { count: 1, at: 0, turn: () => {} }
  const ago = (hours) => new Date(began.getTime() - hours * HOUR).toISOString()
  const thingsFrom = (app) => { const all = house.all(); return Object.keys(places).filter((name) => all[places[name].id].from === app) }
  const aplat = {
    screen,
    ...(now !== undefined && { now: clock() }),
    follow: (app, action, input, fn) => following(app, action, input)(fn),
    call: async (app, action, input) => answerTo(app, action, input),
    status: { listen: listening(() => ({ since: ago(9), wifi: { bars: facts.bars ?? 3, name: 'Home' }, apps: [...new Set([...Object.keys(uses), ...['ha', 'norish'].filter((app) => thingsFrom(app).length)])].map((app) => ({ name: nameOf(app), isAway, awaySince: oldSince, things: thingsFrom(app) })) })) },
    clean: () => {},
    pages: (count, at, turn) => { pages = { count, at, turn } },
    kept: async (name) => structuredClone(await kept.get(name) ?? null),
    keep: async (name, value) => {
      const text = JSON.stringify(value)
      if (text === undefined || text.length > MOST_KEPT) throw new Error('This is too much to keep, or it cannot be JSON.')
      await kept.set(name, JSON.parse(text))
    },
    ring: async (ends) => { if (!Array.isArray(ends) || ends.length > MOST_TIMERS || !ends.every(Number.isFinite)) throw new Error(NOT_ALLOWED) },
    history: async () => ({
      since: ago(170), battery: Array.from({ length: 15 }, (_, i) => ({ at: ago(168 - i * 12), percent: i < 4 ? 40 - i * 5 : 100 - (i - 4) * 2, power: i === 4 ? 'full' : 'battery' })),
      away: [[150, 147.8, false], [31, 30.8, false], [9, 8.6, true]].map(([from, to, isServer]) => ({ from: ago(from), to: ago(to), isServer })), wifi: Array.from({ length: 170 }, (_, i) => ({ at: ago(170 - i), bars: i % 40 === 7 ? 2 : 3 + i % 2 })),
    }),
  }
  return { home, aplat, /** What the page said of its own pages, for whoever turns them: { count, at, turn }. */ pages: () => pages }
}
