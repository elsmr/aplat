import { fileURLToPath } from 'node:url'
import { startElectron } from './aplat.ts'
import type { Aplat } from './aplat.ts'

const WINDOW = fileURLToPath(new URL('window.ts', import.meta.url))
/** Leads to this computer, but to Aplat it is a browser somewhere in the home: only a router there can have such a name. */
const NAME = 'aplat.lan'
const MOST = 15_000

/** Looks again in each frame of the page, until `look` finds something. */
const inPage = (what: string, look: string) => `new Promise((resolve, reject) => {
  const names = (one) => [one.getAttribute('aria-label'), one.labels?.[0]?.innerText, one.innerText].map((name) => name?.trim() ?? '')
  /** Behind a question that is open nothing can be pressed. */
  const asked = () => [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].findLast((one) => one.checkVisibility() && !one.closest('[data-slot=toast]')) ?? document
  const find = (name) => [...asked().querySelectorAll('a, button, input, textarea, label, [role=button]')].find((one) => one.checkVisibility() && !one.disabled && !one.matches('[aria-disabled=true], [aria-busy=true]') && names(one).some((own) => own.startsWith(name)))
  const end = performance.now() + ${MOST}
  let before = ''
  const again = () => {
    const found = (${look})()
    if (found) return resolve(found)
    if (performance.now() > end) return reject(new Error(${JSON.stringify(`The page does not have ${what}: `)} + document.body.innerText))
    requestAnimationFrame(again)
  }
  again()
})`

/** Someone with a browser on another computer, who finds things by the words on them. */
export const openBrowser = async ({ port, folder, lines, codeAfter }: Aplat, name = 'browser', { host = `${NAME}:${port}`, given = [] }: { /** What stands in the bar. */ host?: string, given?: readonly string[] } = {}) => {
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
  gone.then(() => ready.reject(new Error('The browser stopped.')))
  await ready.promise
  const wish = (what: object) => {
    const id = waiting.size
    waiting.set(id, Promise.withResolvers())
    child.send({ id, ...what })
    return waiting.get(id)!.promise
  }
  /** Where it is, once it stands still with nothing over it. */
  const find = (name: string) => wish({ run: inPage(`"${name}"`, `() => {
    const one = find(${JSON.stringify(name)})
    one?.scrollIntoView({ block: 'center', behavior: 'instant' })
    const { x, y, width, height } = one?.getBoundingClientRect() ?? {}
    const at = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) }
    const isStill = before === JSON.stringify(at)
    before = JSON.stringify(at)
    return one && isStill && one.contains(document.elementFromPoint(at.x, at.y)) && at
  }`) })
  const press = async (name: string) => { await wish({ press: await find(name) }) }
  const fill = async (name: string, text: string) => {
    await press(name)
    await wish({ type: text })
  }
  const open = (path: string) => wish({ open: `http://${host}/${path}` })
  return {
    open, press, fill,
    /** The first visit to an Aplat that somebody has, with a code. */
    comesIn: async () => {
      const from = lines()
      await open('')
      await press('Show me a code')
      await fill('Code', await codeAfter(from))
      await press('Open')
    },
    /** In the only place of the page for a file. */
    choose: (file: string) => wish({ file }),
    sees: (words: string) => wish({ run: inPage(`the words "${words}"`, `() => document.body.innerText.includes(${JSON.stringify(words)})`) }),
    resize: (width: number, height: number) => wish({ size: { width, height } }),
    run: (code: string) => wish({ run: code }),
    picture: async (part: object | 'all' = 'all') => Buffer.from(await wish({ picture: part }), 'base64'),
    /** What went wrong in its pages and nobody caught. */
    errors: () => errors.filter((error) => error.startsWith('Uncaught')),
    [Symbol.asyncDispose]: async () => {
      child.kill('SIGKILL')
      await gone
    },
  }
}
