import { setTimeout as wait } from 'node:timers/promises'
import type { WebContents } from 'electron'
import type { Samples } from '../actions/visit.ts'
import { oneAtATime } from '../dashboards/store.ts'
import { pixels } from '../panels/panel.ts'
import type { Panel } from '../panels/panel.ts'
import { png } from '../png.ts'
import { inShades } from '../screens/picture.ts'
import { measure } from './measure.js'

/** With `answers` the page gets those, and nothing is asked. */
export type Look = (dashboard: string, panel: Panel, answers: Samples | null) => Promise<{ picture: Buffer, problems: readonly string[] }>
export type Found = { missing: string[], small: { text: string, size: number }[], cut: string[], over: [string, string][], scrolls: string[], tooWide: number, tooHigh: number }
type Page = { contents: () => WebContents | null, isWaiting: () => boolean, close: () => void }
type Open = (dashboard: string, panel: Panel, answers: Samples | null, changed: () => void, hear: (error: string) => void) => Page

/** Letters of this size have capitals of 2.9 mm, the least for someone who stands at the screen. */
const SMALLEST = 4
/** So a page that changes every second never counts as calm. */
const CALM = 1200
const MOST_FOR_CALM = 12_000
const MOST_FOR_ANSWER = 10_000
const MOST_ERRORS = 10

export const smallestText = (panel: Panel) => pixels(panel, SMALLEST)

export const wordsFor = (panel: Panel, { missing, small, cut, over, scrolls, tooWide, tooHigh }: Found) => [
  ...missing.map((name) => `The page wants the file "${name}", which is not in the dashboard.`),
  ...small.map(({ text, size }) => `"${text}" is too small to read: ${size} px. On this screen text needs at least ${smallestText(panel)} px (${SMALLEST} mm).`),
  ...cut.map((text) => `"${text}" is cut off.`),
  ...over.map(([a, b]) => `"${a}" and "${b}" are on top of each other.`),
  ...scrolls.map((text) => `The box with "${text}" is too full and scrolls. Nobody scrolls on a wall: show less.`),
  ...(tooHigh ? [`The page is ${tooHigh} px higher than the screen, and that part is never seen.`] : []),
  ...(tooWide ? [`The page is ${tooWide} px wider than the screen, and that part is never seen.`] : []),
]

const inTime = <T>(work: Promise<T>) => Promise.race([work, wait(MOST_FOR_ANSWER, null, { ref: false }).then(() => { throw new Error('The page does not answer. Does it have a loop that never ends?') })])

/** Opens the newest version in a hidden window, one at a time, and says what is wrong with it. */
export const openLook = (open: Open): Look => {
  const inTurn = oneAtATime()
  return (dashboard, panel, answers) => inTurn(async () => {
    const errors = new Set<string>()
    let last = 0
    const page = open(dashboard, panel, answers, () => { last = performance.now() }, (error) => { if (errors.size < MOST_ERRORS) errors.add(error) })
    try {
      const end = performance.now() + MOST_FOR_CALM
      const isCalm = () => last > 0 && performance.now() - last > CALM && page.contents()?.isLoading() === false && !page.isWaiting()
      while (!isCalm() && performance.now() < end) await wait(50)
      const isRestless = !isCalm()
      const contents = page.contents()
      if (!contents) throw new Error(['The page did not open.', ...errors].join('\n'))
      const found: Found = await inTime(contents.mainFrame.executeJavaScript(`(${measure})(${smallestText(panel) - 0.5})`))
      const { size, bits, pixels } = inShades(panel, 0, (await inTime(contents.capturePage())).toBitmap())
      return {
        picture: png(size, pixels, bits),
        problems: [
          ...[...errors].map((error) => `Error in the page: ${error}`),
          ...(pixels.every((byte) => byte === pixels[0]) ? ['The page is empty.'] : []),
          ...wordsFor(panel, found),
          ...(isRestless ? ['The page never comes to rest. No movement and no seconds: change something only when it is different.'] : []),
        ],
      }
    } finally {
      page.close()
    }
  })
}
