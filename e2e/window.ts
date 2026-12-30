/** Runs in Electron, for `browser.ts`: one window that nobody sees, and does what the test asks. */
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { BrowserWindow, app } from 'electron'
import type { Rectangle, WebContents } from 'electron'

type Wish = { id: number, open?: string, run?: string, /** In the frame with this in its address, and not in the page. */ inFrame?: string, /** Asks again until it is so. */ isUntil?: boolean, press?: { x: number, y: number }, type?: string, file?: string, size?: { width: number, height: number }, /** This part of the page, or all of it. */ picture?: Rectangle | 'all' }

/** What a page rejects with arrives without being an error. */
const wordsOf = (error: unknown) => String(Object(error).message ?? error) || 'It failed without a word.'
/** What Electron says when the page went away before it answered. */
const GONE = /frame was disposed/
/** Begins again in the next page when this one goes away meanwhile. */
const MOST_FOR_FRAME = 5000
const runInFrame = async ({ mainFrame }: WebContents, part: string, code: string): Promise<unknown> => {
  const find = () => mainFrame.framesInSubtree.find(({ url }) => url.includes(part))
  for (const end = performance.now() + MOST_FOR_FRAME; !find() && performance.now() < end;) await wait(20)
  const frame = find()
  if (!frame) throw new Error(`There is no frame with ${part}, only: ${mainFrame.framesInSubtree.map(({ url }) => url).join(', ')}`)
  return frame.executeJavaScript(code)
}
const MOST_FOR_UNTIL = 15_000
/** From outside, because a frame that goes elsewhere never answers. */
const untilInFrame = async (page: WebContents, part: string, code: string): Promise<unknown> => {
  for (const end = performance.now() + MOST_FOR_UNTIL; performance.now() < end; await wait(20)) {
    const is = await Promise.race([runInFrame(page, part, `(() => { try { return ${code} } catch { return false } })()`).catch(() => false), wait(1000, false)])
    if (is) return is
  }
  throw new Error(`Never so: ${code}\n${await Promise.race([runInFrame(page, part, 'document.body.innerText + [...frames].map((one) => one.document.body.innerText)'), wait(1000, 'The frame does not answer.')])}`)
}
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
  const window = new BrowserWindow({ show: false, width: 1400, height: 1000, webPreferences: { offscreen: true, backgroundThrottling: false } })
  const { webContents: page } = window
  page.on('console-message', ({ level, message }) => { if (level === 'error') process.send!({ error: message }) })
  page.setWindowOpenHandler(() => ({ action: 'allow', overrideBrowserWindowOptions: { show: false, webPreferences: { offscreen: true } } }))
  process.on('message', async ({ id, open, run: code, inFrame, isUntil, press, type, file, size, picture }: Wish) => {
    try {
      if (open) await page.loadURL(open)
      if (press) for (const kind of ['mouseDown', 'mouseUp'] as const) page.sendInputEvent({ type: kind, ...press, button: 'left', clickCount: 1 })
      if (type) await page.insertText(type)
      if (file) await chooseFile(page, file)
      if (size) window.setContentSize(size.width, size.height)
      process.send!({ id, value: picture ? (await (picture === 'all' ? page.capturePage() : page.capturePage(picture))).toPNG().toString('base64') : code && await (inFrame ? (isUntil ? untilInFrame : runInFrame)(page, inFrame, code) : run(page, code)) })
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
void app.whenReady().then(start)
