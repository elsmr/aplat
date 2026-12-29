/** Runs in Electron, for `browser.ts`: one window that nobody sees, and does what the test asks. */
import { once } from 'node:events'
import { BrowserWindow, app } from 'electron'
import type { WebContents } from 'electron'

type Wish = { id: number, open?: string, run?: string, press?: { x: number, y: number }, type?: string, file?: string }

/** What a page rejects with arrives without being an error. */
const wordsOf = (error: unknown) => String(Object(error).message ?? error) || 'It failed without a word.'
/** What Electron says when the page went away before it answered. */
const GONE = /frame was disposed/
/** Begins again in the next page when this one goes away meanwhile. */
const run = async (page: WebContents, code: string): Promise<unknown> => {
  const another = new AbortController()
  const moved = once(page, 'dom-ready', { signal: another.signal }).then(() => null, () => null)
  const found = await Promise.race([page.mainFrame.executeJavaScript(code).then((value) => ({ value }), async (error) => (GONE.test(wordsOf(error)) ? moved : Promise.reject(error))), moved])
  another.abort()
  return found ? found.value : run(page, code)
}

/** In the place of the window of the system, that nobody can press here. */
const chooseFile = async ({ debugger: tools }: WebContents, file: string) => {
  tools.attach()
  const { root } = await tools.sendCommand('DOM.getDocument')
  const { nodeId } = await tools.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' })
  await tools.sendCommand('DOM.setFileInputFiles', { nodeId, files: [file] })
  tools.detach()
}

const start = () => {
  const { webContents: page } = new BrowserWindow({ show: false, width: 1400, height: 1000, webPreferences: { offscreen: true, backgroundThrottling: false } })
  page.on('console-message', ({ level, message }) => { if (level === 'error') process.send!({ error: message }) })
  process.on('message', async ({ id, open, run: code, press, type, file }: Wish) => {
    try {
      if (open) await page.loadURL(open)
      if (press) for (const kind of ['mouseDown', 'mouseUp'] as const) page.sendInputEvent({ type: kind, ...press, button: 'left', clickCount: 1 })
      if (type) await page.insertText(type)
      if (file) await chooseFile(page, file)
      process.send!({ id, value: code && await run(page, code) })
    } catch (error) {
      process.send!({ id, problem: wordsOf(error) })
    }
  })
  process.send!({ isReady: true })
}

app.disableHardwareAcceleration()
app.dock?.hide()
process.on('disconnect', () => app.exit(0))
// Electron is only ready after this file has run, so it cannot wait here.
app.whenReady().then(start)
