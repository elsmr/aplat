/** The only thing a page gets from us, and only when its screen has "home" in the settings. Electron wants plain CommonJS here. */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('home', {
  /** Calls `fn` with everything now, and again at every change. Returns a function that ends it. */
  listen: (fn) => {
    const hear = (_, view) => fn(view)
    ipcRenderer.on('home', hear)
    ipcRenderer.send('home:listen')
    return () => { ipcRenderer.off('home', hear) }
  },
  /** For example act('kitchen.counter', 'dim', 40). Fails with the reason when that is not allowed or not possible. */
  act: async (name, what, value) => {
    const problem = await ipcRenderer.invoke('home:act', name, what, value)
    if (problem) throw new Error(problem)
  },
})
