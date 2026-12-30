/** What is wrong with a page as it is drawn, in words. `measure.js` finds it, inside the page. */
import * as v from 'valibot'
import { pixels } from './panel.ts'
import type { Panel } from './panel.ts'

const TEXTS = v.array(v.string())
/** What `measure` gives. */
export const FOUND = v.object({
  missing: TEXTS, small: v.array(v.object({ text: v.string(), size: v.number() })), cut: TEXTS, over: v.array(v.tuple([v.string(), v.string()])), under: TEXTS, scrolls: TEXTS, tooWide: v.number(), tooHigh: v.number(),
})
export type Found = v.InferOutput<typeof FOUND>

/** Letters of this size have capitals of 2.9 mm, the least for someone who stands at the screen. */
const SMALLEST = 4

export const smallestText = (panel: Panel) => pixels(panel, SMALLEST)

export const wordsFor = (panel: Panel, { missing, small, cut, over, under, scrolls, tooWide, tooHigh }: Found) => [
  ...missing.map((name) => `The page wants the file "${name}", which is not in the dashboard.`),
  ...small.map(({ text, size }) => `"${text}" is too small to read: ${size} px. On this screen text needs at least ${smallestText(panel)} px (${SMALLEST} mm).`),
  ...cut.map((text) => `"${text}" is cut off.`),
  ...over.map(([a, b]) => `"${a}" and "${b}" are on top of each other.`),
  ...under.map((text) => `"${text}" is behind something else.`),
  ...(panel.touch === 'none' ? scrolls : []).map((text) => `The box with "${text}" is too full and scrolls. Nobody can touch this screen: show less.`),
  ...(tooHigh ? [`The page is ${tooHigh} px higher than the screen, and that part is never seen.`] : []),
  ...(tooWide ? [`The page is ${tooWide} px wider than the screen, and that part is never seen.`] : []),
]
