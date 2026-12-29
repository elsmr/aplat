import { fileURLToPath } from 'node:url'
import { startElectron } from './aplat.ts'
import type { Aplat } from './aplat.ts'

const WINDOW = fileURLToPath(new URL('window.ts', import.meta.url))
/** Leads to this computer, but to Aplat it is a browser somewhere in the home: only a router there can have such a name. */
const NAME = 'aplat.lan'
const MOST = 15_000
/** So long something has to stand still before it is pressed. */
const LOOK_AGAIN = 16
const MOST_FOR_PRESS = 300

/** Looks again all the time, until `look` finds something. */
const inPage = (what: string, look: string) => `new Promise((resolve, reject) => {
  const names = (one) => [one.getAttribute('aria-label'), one.labels?.[0]?.innerText, one.innerText].map((name) => name?.trim() ?? '')
  /** A label of one pixel is only for a screen reader. Behind a question that is open nothing can be pressed. */
  const asked = () => [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].findLast((one) => one.checkVisibility() && !one.closest('[data-slot=toast]')) ?? document
  const find = (name) => [...asked().querySelectorAll('a, button, input, textarea, label, [role=button], [role=option], [role=menuitem], [role=tab]')].find((one) => one.checkVisibility() && one.offsetWidth > 1 && !one.disabled && !one.matches('[aria-disabled=true], [aria-busy=true]') && names(one).some((own) => own.startsWith(name)))
  const end = performance.now() + ${MOST}
  let before = ''
  const again = () => {
    const found = (${look})()
    if (found) return resolve(found)
    if (performance.now() > end) return reject(new Error(${JSON.stringify(`The page does not have ${what}: `)} + document.body.innerText))
    setTimeout(again, ${LOOK_AGAIN})
  }
  again()
})`

/** Someone with a browser on another computer, who finds things by the words on them. */
export const openBrowser = async ({ port, folder, newestCode }: Aplat, name = 'browser', { host = `${NAME}:${port}`, given = [] }: { /** What stands in the bar. */ host?: string, given?: readonly string[] } = {}) => {
  const { child, gone } = startElectron(`${folder}/${name}`, [WINDOW, `--host-resolver-rules=MAP ${host} 127.0.0.1:${port}`, '--force-prefers-reduced-motion', ...given], true)
  const waiting = new Map<number, PromiseWithResolvers<any>>()
  const ready = Promise.withResolvers<void>()
  let errors: readonly string[] = []
  child.on('message', ({ id, value, problem, error, isReady }: any) => {
    if (isReady) ready.resolve()
    if (error) errors = [...errors, error]
    if (problem) waiting.get(id)?.reject(new Error(problem))
    else waiting.get(id)?.resolve(value)
  })
  void gone.then(() => ready.reject(new Error('The browser stopped.')))
  await ready.promise
  const wish = (what: object) => {
    const id = waiting.size
    const answer = Promise.withResolvers<any>()
    waiting.set(id, answer)
    child.send({ id, ...what })
    const late = setTimeout(() => answer.reject(new Error(`The browser does not answer: ${JSON.stringify(what).slice(0, 300)}`)), 2 * MOST)
    return answer.promise.finally(() => clearTimeout(late))
  }
  /** Where it is, once it stands still with nothing over it. With its own typeface a page can become higher, so that has to be there first. */
  const find = (name: string) => wish({ run: inPage(`"${name}"`, `() => {
    const one = find(${JSON.stringify(name)})
    one?.scrollIntoView({ block: 'center', behavior: 'instant' })
    const { x, y, width, height } = one?.getBoundingClientRect() ?? {}
    const at = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
    const isStill = before === JSON.stringify(at)
    before = JSON.stringify(at)
    if (!one || !isStill || document.fonts.status !== 'loaded' || !one.contains(document.elementFromPoint(at.x, at.y))) return null
    globalThis.isPressed = false
    addEventListener('mousedown', () => { isPressed = true }, { once: true, capture: true })
    return at
  }`) })
  /** Chromium drops what someone presses while a new page is not drawn yet. Then a person presses again. On the next page `isPressed` is not there. */
  const press = async (name: string): Promise<void> => {
    await wish({ press: await find(name) })
    const isHeard = await wish({ run: `new Promise((resolve) => {
      const end = performance.now() + ${MOST_FOR_PRESS}
      const again = () => (globalThis.isPressed !== false ? resolve(true) : performance.now() > end ? resolve(false) : setTimeout(again, 5))
      again()
    })` })
    if (!isHeard) return press(name)
  }
  const fill = async (name: string, text: string) => {
    await press(name)
    await wish({ type: text })
  }
  const sees = (words: string) => wish({ run: inPage(`the words "${words}"`, `() => document.body.innerText.includes(${JSON.stringify(words)})`) })
  const open = (path: string) => wish({ open: `http://${host}/${path}` })
  return {
    open, press, fill, sees,
    /** The first visit to an Aplat that somebody has, with a code. */
    comesIn: async () => {
      await open('')
      await sees('Type it here')
      await fill('Code', await newestCode())
      await press('Open')
      // The page before it has the name of the screen in it too.
      await wish({ run: inPage('the app', `() => !document.body.innerText.includes('Type it here')`) })
    },
    /** In the only place of the page for a file. */
    choose: (file: string) => wish({ file }),
    /** For what has no words on it. */
    pressAt: (at: { x: number, y: number }) => wish({ press: at }),
    resize: (width: number, height: number) => wish({ size: { width, height } }),
    run: (code: string) => wish({ run: code }),
    runIn: (frame: string, code: string) => wish({ run: code, inFrame: frame }),
    untilIn: (frame: string, code: string) => wish({ run: code, inFrame: frame, isUntil: true }),
    picture: async (part: object | 'all' = 'all') => Buffer.from(await wish({ picture: part }), 'base64'),
    /** What went wrong in its pages and nobody caught. */
    errors: () => errors.filter((error) => error.startsWith('Uncaught')),
    [Symbol.asyncDispose]: async () => {
      child.kill('SIGKILL')
      await gone
    },
  }
}
