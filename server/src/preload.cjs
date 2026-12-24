/**
 * The only thing a page gets from us, and only when its screen has "home" in the settings. Electron wants plain CommonJS here.
 * A page cannot reach into this file, so it also keeps a page that asks too much away from the server.
 */
const { contextBridge, ipcRenderer } = require('electron')

const MOST_IN_A_SECOND = 200
const listeners = new Set()
let view = null
let isAsked = false
let second = { start: 0, count: 0 }

/** Later and each on its own, so that one that fails does not stop the others. */
const tell = (listener) => queueMicrotask(() => { if (listeners.has(listener)) listener.fn(view) })

ipcRenderer.on('home', (_, newest) => {
  view = newest
  listeners.forEach(tell)
})

const isTooMuch = () => {
  const now = performance.now()
  second = now - second.start > 1000 ? { start: now, count: 1 } : { ...second, count: second.count + 1 }
  return second.count > MOST_IN_A_SECOND
}
const isShort = (text) => typeof text === 'string' && text.length <= 40

contextBridge.exposeInMainWorld('home', {
  version: 1,
  /** Calls `fn` with everything now, and again at every change. Returns a function that ends it. */
  listen: (fn) => {
    const listener = { fn }
    listeners.add(listener)
    if (view) tell(listener)
    if (!isAsked) ipcRenderer.send('home:listen')
    isAsked = true
    return () => { listeners.delete(listener) }
  },
  /** For example act('kitchen.counter', 'dim', 40). Ends when it is done, fails with the reason when that is not allowed or not possible. */
  act: async (name, what, value) => {
    if (!isShort(name) || !isShort(what) || !['boolean', 'number'].includes(typeof value)) throw new Error('This page may not do that.')
    if (isTooMuch()) throw new Error('Too much at once.')
    const problem = await ipcRenderer.invoke('home:act', name, what, value)
    if (problem) throw new Error(problem)
  },
})
