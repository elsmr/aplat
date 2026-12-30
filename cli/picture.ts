import { spawn } from 'node:child_process'
import { existsSync, globSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import * as v from 'valibot'
import { known as devices } from '@elsmr/eink-devices'
import type { TypedInput } from '../server/src/commands.ts'
import { read, readJson } from '@elsmr/aplat-core'
import { startDev } from './dev.ts'
import { ownFolder } from './publish.ts'

const MOST_FOR_START = 20_000
const MOST_FOR_PICTURE = 40_000
const { env } = process
const WINDOWS = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].flatMap((folder) => (folder ? [`${folder}\\Google\\Chrome\\Application\\chrome.exe`, `${folder}\\Microsoft\\Edge\\Application\\msedge.exe`, `${folder}\\Chromium\\Application\\chrome.exe`] : []))
const MAC = ['Google Chrome', 'Microsoft Edge', 'Chromium'].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`)
const LINUX = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap((name) => (env.PATH ?? '').split(':').map((folder) => join(folder, name)))
const BROWSERS: Readonly<Record<string, readonly string[]>> = { darwin: MAC, win32: WINDOWS }
/** Those that Playwright and Puppeteer keep for themselves, on a Mac and on Linux. */
const KEPT = ['Library/Caches/ms-playwright/chromium-*/*/*.app/Contents/MacOS/*', '.cache/puppeteer/chrome/*/*/*.app/Contents/MacOS/*', '.cache/ms-playwright/chromium-*/*/chrome', '.cache/puppeteer/chrome/*/*/chrome']
const keptBrowser = () => globSync(KEPT.map((path) => join(homedir(), path))).toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)

const browserFor = (given: string | undefined) => {
  const chosen = given ?? env.APLAT_BROWSER
  if (chosen && !existsSync(chosen)) throw new Error(`There is no browser at ${chosen}.`)
  const found = chosen ?? (BROWSERS[process.platform] ?? LINUX).find((path) => existsSync(path)) ?? keptBrowser()
  if (!found) throw new Error('A picture needs Chrome, Edge or Chromium: install one, or say where it is with --browser <path>.')
  return found
}

const inTime = <T>(work: Promise<T>, most: number, problem: string) => {
  const late = Promise.withResolvers<never>()
  const timer = setTimeout(() => late.reject(new Error(problem)), most)
  return Promise.race([work, late.promise]).finally(() => clearTimeout(timer))
}

const PAGES = v.array(v.object({ type: v.string(), webSocketDebuggerUrl: v.string() }))
const TOLD = v.object({ id: v.optional(v.number(), 0), result: v.optional(v.any()), error: v.optional(v.object({ message: v.string() })) })
/** A browser that nobody sees, with a folder of its own. `ask` speaks to its first page, in the words of the DevTools protocol. */
const openBrowser = async (path: string) => {
  const folder = mkdtempSync(join(tmpdir(), 'aplat-browser-'))
  const child = spawn(path, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${folder}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const gone = new Promise<void>((done) => { child.on('exit', () => done()).on('error', () => done()) })
  const close = async () => {
    child.kill()
    await gone
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  }
  try {
    const port = await inTime(new Promise<string>((done, fail) => {
      createInterface(child.stderr).on('line', (line) => { const [, at] = line.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/) ?? []; if (at) done(at) })
      void gone.then(() => fail(new Error(`The browser at ${path} does not start.`)))
    }), MOST_FOR_START, `The browser at ${path} does not answer.`)
    const pageAt = async (): Promise<string> => {
      const all = read(PAGES, await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
      const page = all.find(({ type }) => type === 'page')
      return page ? page.webSocketDebuggerUrl : new Promise((done) => { setTimeout(done, 50) }).then(pageAt)
    }
    const socket = new WebSocket(await inTime(pageAt(), MOST_FOR_START, `The browser at ${path} opens no page.`))
    await new Promise((done, fail) => { Object.assign(socket, { onopen: done, onerror: fail }) })
    const waiting = new Map<number, PromiseWithResolvers<any>>()
    socket.onmessage = ({ data }) => {
      const { id, result, error } = readJson(TOLD, data)
      if (error) waiting.get(id)?.reject(new Error(error.message))
      else waiting.get(id)?.resolve(result)
    }
    const ask = (method: string, params: object = {}) => {
      const id = waiting.size + 1
      const answer = Promise.withResolvers<any>()
      waiting.set(id, answer)
      socket.send(JSON.stringify({ id, method, params }))
      return answer.promise
    }
    return { ask, close }
  } catch (error) {
    await close()
    throw error
  }
}

/** Like 2026-12-29T18:00. A time alone is of today. */
const momentOf = (given: string | undefined) => {
  if (given === undefined) return null
  const moment = /^\d\d:\d\d$/.test(given) ? `${new Date().toLocaleDateString('sv')}T${given}` : given
  if (Number.isNaN(Date.parse(moment))) throw new Error(`"${given}" is not a moment. Give a time like 18:00, or 2026-12-29T18:00.`)
  return moment
}

/** Writes what a screen would show, dot for dot, and says what is wrong with it. */
export const takePicture = async (folder: string, given: Omit<TypedInput<'dashboard picture'>, 'folder'>) => {
  const { on: screen = 'reterminal-e1003', state = 'usual' } = given
  const at = momentOf(given.at)
  const path = browserFor(given.browser)
  const { page: address, close } = await startDev(folder, { port: '0', say: () => {} })
  try {
    const browser = await openBrowser(path)
    try {
      const { width, height } = devices[screen]
      await browser.ask('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
      await browser.ask('Page.navigate', { url: `${address}?plain&screen=${screen}&state=${state}${at ? `&at=${at}` : ''}` })
      const looked = `new Promise((done) => { const again = () => (globalThis.looked ? done(looked) : setTimeout(again, 20)); again() })`
      const { result, exceptionDetails } = await inTime(browser.ask('Runtime.evaluate', { expression: looked, awaitPromise: true, returnByValue: true }), MOST_FOR_PICTURE, 'The page does not answer. Does it have a loop that never ends?')
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      const { data } = await browser.ask('Page.captureScreenshot', { format: 'png' })
      const file = resolve(given.out ?? join(folder, '.aplat', 'picture.png'))
      if (given.out === undefined) ownFolder(folder)
      writeFileSync(file, Buffer.from(data, 'base64'))
      return { file, problems: result.value as string[] }
    } finally {
      await browser.close()
    }
  } finally {
    close()
  }
}
