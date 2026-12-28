import { setTimeout as wait } from 'node:timers/promises'
import type { WebContents } from 'electron'
import { blank, pasteColours } from '../areas.ts'
import type { Picture } from '../areas.ts'
import { oneAtATime } from '../dashboards/store.ts'
import { glassOf, pictureOnGlass } from '../screens/turned.ts'
import type { Screen } from '../settings.ts'
import { findMarks, findTouches, showSign } from './marks.js'
import { SIGNS, pack, signsOf } from './pack.ts'
import type { Mark, Packed, Place, Signs, Touch } from './pack.ts'

const CALM = 1200
const MOST_FOR_CALM = 12_000
const MOST_FOR_ANSWER = 10_000
/** The part of the size of a letter that may lean over its edge. */
const LEANS = 0.06

type Page = { contents: () => WebContents | null, isWaiting: () => boolean, close: () => void }
/** Opens a page that nobody sees, and that changes nothing. `broke` when it does not work. */
type Open = (screen: Screen, address: string, changed: () => void, broke: (problem: string) => void) => Page

const inTime = <T>(work: Promise<T>) => Promise.race([work, wait(MOST_FOR_ANSWER, null, { ref: false }).then(() => { throw new Error('The page does not answer.') })])
/** Not the one of `webContents`, which waits until everything has loaded. */
const run = <T>(page: WebContents, code: string): Promise<T> => inTime(page.mainFrame.executeJavaScript(code) as Promise<T>)
const NEXT_PICTURE = 'document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(0))))))'

export const marksOf = (page: WebContents) => run<Mark[]>(page, `(${findMarks})()`)
export const touchesOf = (page: WebContents) => run<Touch[]>(page, `(${findTouches})()`)

export type Drawer = ReturnType<typeof openDrawer>

/** Draws what a screen keeps for when it is alone, one page at a time. */
export const openDrawer = (open: Open) => {
  const inTurn = oneAtATime()
  const known = new Map<string, Signs>()

  const see = async <T>(screen: Screen, address: string, look: (page: WebContents) => Promise<T>) => {
    let last = 0
    let problem: string | null = null
    const page = open(screen, address, () => { last = performance.now() }, (why) => { problem = why })
    try {
      const end = performance.now() + MOST_FOR_CALM
      const isCalm = () => last > 0 && performance.now() - last > CALM && page.contents()?.isLoading() === false && !page.isWaiting()
      while (!isCalm() && !problem && performance.now() < end) await wait(50)
      if (problem) throw new Error(problem)
      const contents = page.contents()
      if (!contents) throw new Error('The page did not open.')
      return await look(contents)
    } finally {
      page.close()
    }
  }
  const capture = async (page: WebContents, area: Place) =>
    pasteColours(area, blank(area), { ...area, x: 0, y: 0 }, (await inTime(page.capturePage(area))).toBitmap())

  const keyOf = ({ dashboard, url }: Screen, mark: Mark) => (mark.kind === 'until' ? null : JSON.stringify([dashboard ?? url, mark.font]))
  const drawSigns = async (page: WebContents, { font, size }: Exclude<Mark, { kind: 'until' }>) => {
    const apart = Math.ceil(size * LEANS) + 2
    const drawn = []
    for (const sign of SIGNS) {
      const { y, width, height } = await run<Place>(page, `(${showSign})(${JSON.stringify(font)}, '${sign}', ${apart})`)
      await run(page, NEXT_PICTURE)
      const place = { x: 0, y: Math.round(y), width: Math.ceil((width + 2 * apart) / 8) * 8, height: Math.ceil(height) }
      drawn.push({ ...place, pixels: await capture(page, place) })
    }
    return signsOf(drawn, apart)
  }
  /** Draws the signs that nobody drew before into this page, so it is of no use after that. */
  const learn = async (screen: Screen, page: WebContents, marks: readonly Mark[]) => {
    for (const mark of marks) {
      const key = keyOf(screen, mark)
      if (key && !known.has(key) && mark.kind !== 'until') known.set(key, await drawSigns(page, mark))
    }
  }
  const signsFor = (screen: Screen, marks: readonly Mark[]) => marks.map((mark) => known.get(keyOf(screen, mark) ?? '') ?? null)

  return {
    /** A page of the dashboard to turn to. */
    page: (screen: Screen, address: string): Promise<Packed | null> => inTurn(() => see(screen, address, async (page) => {
      const [marks, touches] = [await marksOf(page), await touchesOf(page)]
      const picture = await capture(page, { x: 0, y: 0, width: screen.panel.width, height: screen.panel.height })
      await learn(screen, page, marks)
      const [glass, hung] = [glassOf(screen), { page: screen.panel, turn: screen.turn }]
      return pack(glass, pictureOnGlass(screen.panel, screen.turn, glass, picture), marks, signsFor(screen, marks), touches, true, hung)
    })),
    /** The parts that go on of a page that is on the glass already, and what can be touched there. `picture` is as on the glass. */
    parts: async (screen: Screen, picture: Picture, marks: readonly Mark[], touches: readonly Touch[]): Promise<Packed | null> => {
      const isKnown = () => marks.every((mark) => { const key = keyOf(screen, mark); return key === null || known.has(key) })
      if (!isKnown()) await inTurn(async () => { if (!isKnown()) await see(screen, '', (page) => learn(screen, page, marks)) })
      return pack(glassOf(screen), picture, marks, signsFor(screen, marks), touches, false, { page: screen.panel, turn: screen.turn })
    },
  }
}
