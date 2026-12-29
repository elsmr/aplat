/**
 * The only thing a page gets from us: `home` when it may have things, and `aplat` when it is a dashboard. Electron wants plain CommonJS here.
 * A page cannot reach into this file, so it also keeps a page that asks too much away from the server.
 */
const { contextBridge, ipcRenderer } = require('electron')

const MOST_IN_A_SECOND = 200
let second = { start: 0, count: 0 }

/** Gives a `listen` for what the server sends under this name. */
const follow = (what) => {
  const listeners = new Set()
  let view = null
  let isAsked = false
  /** Later and each on its own, so that one that fails does not stop the others. */
  const tell = (listener) => queueMicrotask(() => { if (listeners.has(listener)) listener.fn(view) })
  ipcRenderer.on(what, (_, newest) => {
    view = newest
    listeners.forEach(tell)
  })
  return (fn) => {
    const listener = { fn }
    listeners.add(listener)
    if (view) tell(listener)
    if (!isAsked) ipcRenderer.send(`${what}:listen`)
    isAsked = true
    return () => { listeners.delete(listener) }
  }
}

const isTooMuch = () => {
  const now = performance.now()
  second = now - second.start > 1000 ? { start: now, count: 1 } : { ...second, count: second.count + 1 }
  return second.count > MOST_IN_A_SECOND
}
const isShort = (text, most = 40) => typeof text === 'string' && text.length <= most
/** The name of a thing can have the id that its source gave it. */
const isName = (name) => isShort(name, 300)
/** A plain copy, or undefined when it is too big. */
const small = (value, most = 200) => {
  const text = JSON.stringify(value)
  return isShort(text, most) ? JSON.parse(text) : undefined
}
const check = (isRight) => {
  if (!isRight) throw new Error('This page may not do that.')
  if (isTooMuch()) throw new Error('Too much at once.')
}
const answerOf = ({ answer, problem }) => {
  if (problem) throw new Error(problem)
  return answer
}

contextBridge.exposeInMainWorld('home', {
  version: 1,
  /** Calls `fn` with everything now, and again at every change. Returns a function that ends it. */
  listen: follow('home'),
  /** For example act('kitchen.counter', 'dim', 40). Ends when it is done, fails with the reason when that is not allowed or not possible. */
  act: async (name, what, value) => {
    const copy = small(value)
    check(isName(name) && isShort(what) && copy !== undefined)
    const problem = await ipcRenderer.invoke('home:act', name, what, copy)
    if (problem) throw new Error(problem)
  },
  /** For example ask('dinners', 'recipe', meal.recipe). Gives the answer, or fails with the reason. */
  ask: async (name, question, value) => {
    const copy = small(value)
    check(isName(name) && isShort(question) && copy !== undefined)
    return answerOf(await ipcRenderer.invoke('home:ask', name, question, copy))
  },
  /** For example img.src = await picture('dinners', meal.picture). Only for a `picture` that this page got from the same thing. */
  picture: async (name, id) => {
    check(isName(name) && isShort(id, 300))
    return answerOf(await ipcRenderer.invoke('home:picture', name, id))
  },
  /** For example fresh('shopping'), when someone looks at it now. What only comes now and then is asked again, at most every 30 seconds, and `listen` tells what is new. */
  fresh: (name) => {
    check(isName(name))
    ipcRenderer.send('home:fresh', name)
  },
  battery: {
    /** Calls `fn` with what this screen runs on, once that is known, and again at every change: { power, percent }. */
    listen: follow('battery'),
  },
  air: {
    /** Calls `fn` with the air around this screen, once that is known, and again at every change: { celsius, humidity, isRoom }. Until `isRoom` it is that of the device, never call it that of the room. */
    listen: follow('air'),
  },
  messages: {
    /** Calls `fn` with the messages for this screen, the newest first, and again at every change: { id, title, text, at, hasMore }. */
    listen: follow('messages'),
    /** Closes it on all screens. */
    seen: (id) => {
      check(isShort(id))
      ipcRenderer.send('messages:seen', id)
    },
    /** Shows it over the whole screen, with its picture and buttons. */
    open: (id) => {
      check(isShort(id))
      ipcRenderer.send('messages:open', id)
    },
  },
})

const MOST_FOR_INPUT = 20_000
const MOST_TIMERS = 20
const facts = process.argv.find((one) => one.startsWith('--aplat='))
if (facts) {
  const hearers = new Map()
  let count = 0
  let turner = null
  const wished = (connection, action, input) => {
    const copy = small(input ?? {}, MOST_FOR_INPUT)
    check(isShort(connection) && isShort(action, 128) && copy !== undefined)
    return copy
  }
  ipcRenderer.send('aplat:start')
  ipcRenderer.on('aplat:turn', (_, to) => { turner?.(to) })
  ipcRenderer.on('aplat', (_, number, told) => { hearers.get(number)?.(told) })

  contextBridge.exposeInMainWorld('aplat', {
    /** The screen that this page is on: { name, width, height, dpi, shades, touch }. */
    screen: JSON.parse(decodeURIComponent(facts.slice('--aplat='.length))),
    /**
     * Calls `fn` with { answer, problem, at, isSample } now, and again when that is another one. It is asked again at least every `every` seconds, usually 300.
     * With a problem, `answer` is the last right one, from the moment `at`. Returns a function that ends it.
     */
    follow: (connection, action, input, fn, { every } = {}) => {
      const copy = wished(connection, action, input)
      const number = ++count
      hearers.set(number, fn)
      ipcRenderer.send('aplat:follow', number, connection, action, copy, every)
      return () => { if (hearers.delete(number)) ipcRenderer.send('aplat:end', number) }
    },
    status: {
      /**
       * Calls `fn` with how the screen and the apps of this page are now, and again at every change:
       * { since, wifi: { bars, name }, apps: [{ name, isAway, awaySince, things }] }. `since` is when the screen connected.
       */
      listen: follow('status'),
    },
    /** Lets the whole screen flash once, against traces. */
    clean: () => {
      check(true)
      ipcRenderer.send('screen:clean')
    },
    /**
     * Says that this page has `count` pages of its own and shows the one at `at`, from 0. Again at every change. The buttons and a swipe turn those before
     * the next dashboard: `turn` is called with the page to show. While `at` is null they come to the page itself, as `gesture` and arrow keys.
     */
    pages: (count, at, turn) => {
      check(Number.isInteger(count) && (at === null || Number.isInteger(at)))
      turner = turn
      ipcRenderer.send('aplat:pages', count, at)
    },
    /** What this dashboard kept under this name on this screen, null when that is nothing. Also after a restart of the server. */
    kept: async (name) => {
      check(isShort(name))
      return answerOf(await ipcRenderer.invoke('aplat:kept', name))
    },
    /** Keeps something small that can be JSON, null forgets it. Ends when it is on the disk, fails with the reason. */
    keep: async (name, value) => {
      check(isShort(name))
      const copy = small(value, MOST_FOR_INPUT)
      if (copy === undefined) throw new Error('This is too much to keep, or it cannot be JSON.')
      answerOf(await ipcRenderer.invoke('aplat:keep', name, copy))
    },
    /**
     * Lets this screen ring at each of these moments, in milliseconds, and again every 20 seconds, at most 3 minutes. Always give all that still count: one that is
     * not there any more is silent at once. It goes on without this page and after a restart of the server, also at night. Ends when it is on the disk, fails with the reason.
     */
    ring: async (ends) => {
      check(Array.isArray(ends) && ends.length <= MOST_TIMERS && ends.every(Number.isFinite))
      answerOf(await ipcRenderer.invoke('aplat:ring', ends))
    },
    /**
     * What there is to look back at of this screen, at most 30 days, the oldest first, with moments as ISO text:
     * { since, battery: [{ at, percent, power }], away: [{ from, to, isServer }], wifi: [{ at, bars }] }. Each battery holds until the next. `to` is null while
     * it lasts, and with `isServer` it was the server that was off. A page that is on no screen gets a null `since` and empty lists.
     */
    history: async () => {
      check(true)
      return answerOf(await ipcRenderer.invoke('aplat:history'))
    },
    /** Does it once. Gives the answer, or fails with the reason. */
    call: async (connection, action, input) => answerOf(await ipcRenderer.invoke('aplat:call', connection, action, wished(connection, action, input))),
  })
}
