import { setTimeout as wait } from 'node:timers/promises'
import type { WebContents } from 'electron'
import { oneAtATime } from '../dashboards/store.ts'
import { smallestText, wordsFor } from '@elsmr/aplat-dashboard/check'
import type { Found } from '@elsmr/aplat-dashboard/check'
import { measure } from '@elsmr/aplat-dashboard/measure.js'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import type { Pretended, Trial } from '../rehearse/rehearse.ts'
import type { Tried, Way } from '@elsmr/aplat-api/ways'
import { png } from '../png.ts'
import { EMPTY, inShades, isEmpty } from '../screens/picture.ts'

/** Never live: whoever only looks changes nothing. */
export type SafeWay = Exclude<Way, 'live'>
export type Wish = Tried & { way?: SafeWay }
export type Look = (dashboard: string, panel: Panel, wish: Wish) => Promise<{ picture: Buffer, problems: readonly string[], pretended: readonly Pretended[], madeUp: readonly string[] }>
type Page = { contents: () => WebContents | null, isWaiting: () => boolean, trial: () => Trial | null, close: () => void }
type Open = (dashboard: string, panel: Panel, wish: Wish, changed: () => void, hear: (error: string) => void) => Page

/** So a page that changes every second never counts as calm. */
const CALM = 1200
const MOST_FOR_CALM = 12_000
const MOST_FOR_ANSWER = 10_000
const MOST_ERRORS = 10

const inTime = <T>(work: Promise<T>) => Promise.race([work, wait(MOST_FOR_ANSWER, null, { ref: false }).then(() => { throw new Error('The page does not answer. Does it have a loop that never ends?') })])

/** Opens the newest version in a hidden window, one at a time, and says what is wrong with it. */
export const openLook = (open: Open): Look => {
  const inTurn = oneAtATime()
  return (dashboard, panel, wish) => inTurn(async () => {
    const errors = new Set<string>()
    let last = 0
    const page = open(dashboard, panel, wish, () => { last = performance.now() }, (error) => { if (errors.size < MOST_ERRORS) errors.add(error) })
    try {
      const end = performance.now() + MOST_FOR_CALM
      const isCalm = () => last > 0 && performance.now() - last > CALM && page.contents()?.isLoading() === false && !page.isWaiting()
      while (!isCalm() && performance.now() < end) await wait(50)
      const isRestless = !isCalm()
      const contents = page.contents()
      if (!contents) throw new Error(['The page did not open.', ...errors].join('\n'))
      const found = await inTime(contents.mainFrame.executeJavaScript(`(${measure})(${smallestText(panel) - 0.5})`) as Promise<Found>)
      const { size, bits, pixels } = inShades(panel, 0, (await inTime(contents.capturePage())).toBitmap())
      return {
        picture: png(size, pixels, bits),
        pretended: page.trial()?.pretended() ?? [],
        madeUp: page.trial()?.madeUp() ?? [],
        problems: [
          ...[...errors].map((error) => `Error in the page: ${error}`),
          ...(isEmpty(pixels) ? [EMPTY] : []),
          ...wordsFor(panel, found),
          ...(isRestless ? ['The page never comes to rest. No movement and no seconds: change something only when it is different.'] : []),
        ],
      }
    } finally {
      page.close()
    }
  })
}
