import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import type { WebContents } from 'electron'
import type { Look } from '../mcp/look.ts'
import { known as devices, panels } from '../panels/panel.ts'
import type { Panel } from '../panels/panel.ts'
import { png } from '../png.ts'
import { inShades } from '../screens/picture.ts'
import type { Trial } from '../rehearse/rehearse.ts'
import type { Tried } from '../rehearse/ways.ts'
import type { Act } from '../touch.ts'

/** What to draw: the start of an address, like `cook`, `<version>.cook` or `_example.cook`. */
type What = string
export const EXAMPLE = '_example'

const KIT = new URL('../../../kit/', import.meta.url)
const MOST_OPEN = 3
/** A page that nobody looks at any more closes after this. A browser asks again all the time while it is on a page. */
const LEFT = 45_000
const LONGEST_WAIT = 20_000
const LEAST_BETWEEN = 80
/** Real answers change, so a picture is drawn again when someone wants it and it is older. */
const OLD = 10 * 60_000
const MOST_KEPT = 200

const isSide = (side: number) => Number.isInteger(side) && side >= 200 && side <= 4000

/** The size that an address asks for, like `?width=800&height=480&dpi=124&shades=2&touch=0&live=0`. */
export const panelIn = (query: URLSearchParams): Panel => {
  const [width, height, dpi, shades] = ['width', 'height', 'dpi', 'shades'].map((name) => Number(query.get(name)))
  if (!isSide(width) || !isSide(height) || width % 8 || height % 4 || !(dpi >= 30 && dpi <= 1000) || ![2, 4, 16].includes(shades)) throw new Error('Say with "width", "height", "dpi" and "shades" how large the picture is.')
  return { ...panels.trmnl, width, height, dpi, shades: shades as Panel['shades'], touch: query.get('touch') === '1' ? 'one' : 'none', listens: query.get('live') === '1' ? 'always' : 'sometimes' }
}
const isSame = (one: Panel, other: Panel) =>
  (['width', 'height', 'dpi', 'shades', 'listens'] as const).every((name) => one[name] === other[name]) && (one.touch === 'none') === (other.touch === 'none')

/** Pictures for lists, kept for a while. Those of the examples are in the kit for the screens that we know. */
export const openDrawings = (look: Look) => {
  let known: ReadonlyMap<string, { at: number, picture: Promise<Buffer> }> = new Map()
  const ready = async (what: What, panel: Panel) => {
    const [example, on] = what.split('.').reverse()
    const model = on === EXAMPLE && Object.entries(devices).find(([, one]) => isSame(one, panel))?.[0]
    return model ? readFile(new URL(`pictures/${example}-${model}.png`, KIT)).catch(() => null) : null
  }
  const draw = async (what: What, panel: Panel) => await ready(what, panel) ?? (await look(what, panel, {})).picture
  return (what: What, panel: Panel): Promise<Buffer> => {
    const key = JSON.stringify([what, panel])
    const before = known.get(key)
    if (before && before.at > Date.now() - OLD) return before.picture
    const picture = draw(what, panel)
    known = new Map([...[...known].filter(([one]) => one !== key).slice(1 - MOST_KEPT), [key, { at: Date.now(), picture }]])
    picture.catch(() => { known = new Map([...known].filter(([one]) => one !== key)) })
    return picture
  }
}

type Page = { contents: () => WebContents | null, act: (act: Act) => void, trial: () => Trial | null, close: () => void }
type Open = (slot: string, what: What, panel: Panel, how: Tried, changed: () => void) => Page
type Shown = { number: number, bytes: Buffer }

const openPreview = (open: Open, slot: string, what: What, panel: Panel, how: Tried, gone: () => void) => {
  let shown: Shown | null = null
  let told: (() => void)[] = []
  let timer: NodeJS.Timeout | undefined
  let left: NodeJS.Timeout
  const draw = async () => {
    timer = undefined
    const page = opened.contents()
    if (!page) return changed()
    const { size, bits, pixels } = inShades(panel, 0, (await page.capturePage()).toBitmap())
    const bytes = png(size, pixels, bits)
    if (shown?.bytes.equals(bytes)) return
    shown = { number: (shown?.number ?? 0) + 1, bytes }
    const all = told
    told = []
    for (const tell of all) tell()
  }
  const changed = () => { timer ??= setTimeout(() => draw().catch(() => {}), LEAST_BETWEEN) }
  const close = () => {
    clearTimeout(timer)
    clearTimeout(left)
    opened.close()
    for (const tell of told) tell()
    gone()
  }
  const stay = () => {
    clearTimeout(left)
    left = setTimeout(close, LEFT)
  }
  const opened = open(slot, what, panel, how, changed)
  stay()
  return {
    slot,
    close,
    /** What someone pressed and what was not done, as names of actions. */
    pretended: () => (opened.trial()?.pretended() ?? []).map(({ connection, action }) => `${connection} ${action}`),
    /** The apps whose data is not real on it now. */
    madeUp: () => [...new Set((opened.trial()?.madeUp() ?? []).map((one) => one.split(' ')[0]))],
    /** The picture behind `after`, as soon as there is one. Null when nothing changed for a while. */
    next: async (after: number): Promise<Shown | null> => {
      stay()
      if ((shown?.number ?? 0) <= after) await Promise.race([new Promise<void>((resolve) => { told = [...told, resolve] }), wait(LONGEST_WAIT, undefined, { ref: false })])
      return shown && shown.number > after ? shown : null
    },
    touch: ({ phase, x, y }: Record<string, unknown>) => {
      stay()
      const isInside = [[x, panel.width], [y, panel.height]].every(([at, most]) => Number.isInteger(at) && Number(at) >= 0 && Number(at) < Number(most))
      if (!isInside || !['down', 'move', 'up'].includes(String(phase))) throw new Error('Say with "phase", "x" and "y" where the finger is.')
      if (panel.touch !== 'none') opened.act({ kind: 'mouse', phase: phase as 'down', x: Number(x), y: Number(y) })
    },
  }
}

/** Pages that someone looks at in the app. They work like on a screen, and change something at home only when `how` says live. */
export const openPreviews = (open: Open) => {
  let all: ReadonlyMap<string, ReturnType<typeof openPreview>> = new Map()
  const find = (id: string) => {
    const found = all.get(id)
    if (!found) throw new Error('This preview is closed.')
    return found
  }
  return {
    start: (what: What, panel: Panel, how: Tried) => {
      if (all.size >= MOST_OPEN) [...all.values()][0].close()
      const used = [...all.values()].map(({ slot }) => slot)
      const slot = Array.from({ length: MOST_OPEN }, (_, i) => `_preview${i}`).find((one) => !used.includes(one))!
      const id = randomUUID()
      all = new Map([...all, [id, openPreview(open, slot, what, panel, how, () => { all = new Map([...all].filter(([one]) => one !== id)) })]])
      return id
    },
    pretended: (id: string) => find(id).pretended(),
    madeUp: (id: string) => find(id).madeUp(),
    next: (id: string, after: number) => find(id).next(after),
    touch: (id: string, touch: Record<string, unknown>) => find(id).touch(touch),
    stop: (id: string) => all.get(id)?.close(),
  }
}
