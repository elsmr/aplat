import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { WebContents } from 'electron'
import type { Look } from '../mcp/look.ts'
import { known as devices, panels } from '@elsmr/aplat-dashboard/panel'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import { png } from '../png.ts'
import { inShades } from '../screens/picture.ts'
import type { Tried } from '@elsmr/aplat-api/ways'
import type { Act } from '../touch.ts'

/** What to draw: the start of an address, like `cook`, `<version>.cook` or `_example.cook`. */
type What = string
export const EXAMPLE = '_example'

const PICTURES = new URL('../../../dashboards/pictures/', import.meta.url)
const MOST_OPEN = 3
/** A page that nobody looks at any more closes after this. A browser asks again all the time while it is on a page. */
const LEFT = 45_000
const LONGEST_WAIT = 20_000
const LEAST_BETWEEN = 80

/** A list never reads half a picture, and nobody else reads any: it has what somebody saw of the home. */
const writeWhole = async (path: string, bytes: Buffer) => {
  const coming = `${path}.${randomUUID()}.new`
  await writeFile(coming, bytes, { mode: 0o600 })
  await rename(coming, path)
}

const isSide = (side: number) => Number.isInteger(side) && side >= 200 && side <= 4000

/** The size that an address asks for, like `?width=800&height=480&dpi=124&shades=2&touch=0&live=0`. */
export const panelIn = (query: URLSearchParams): Panel => {
  const [width, height, dpi, shades] = ['width', 'height', 'dpi', 'shades'].map((name) => Number(query.get(name)))
  if (!isSide(width) || !isSide(height) || width % 8 || height % 4 || !(dpi >= 30 && dpi <= 1000) || ![2, 4, 16].includes(shades)) throw new Error('Say with "width", "height", "dpi" and "shades" how large the picture is.')
  return { ...panels.trmnl, width, height, dpi, shades: shades as Panel['shades'], touch: query.get('touch') === '1' ? 'one' : 'none', listens: query.get('live') === '1' ? 'always' : 'sometimes' }
}
const isSame = (one: Panel, other: Panel) =>
  (['width', 'height', 'dpi', 'shades', 'listens'] as const).every((name) => one[name] === other[name]) && (one.touch === 'none') === (other.touch === 'none')

type Saved = { id: string, version: string }
const savedIn = (what: What): Saved | null => {
  const [, version, id] = what.match(/^([0-9a-f]{40})\.([a-z0-9-]+)$/) ?? []
  return id ? { id, version } : null
}
type Kept = {
  look: Look
  /** Where the pictures are on the disk. */
  folder: string
  /** The newest version of a dashboard, null when it is gone. */
  newest: (id: string) => Promise<string | null>
}
/**
 * Pictures for lists. Each version of a dashboard has one on the disk for each kind of screen that somebody looked at it for, so a page is only
 * opened for the first. Those of the examples are beside them for the screens that we know.
 */
export const openDrawings = ({ look, folder, newest }: Kept) => {
  /** Two lists at once are one page. */
  let underWay: ReadonlyMap<string, Promise<Buffer>> = new Map()
  const nameOf = ({ id, version }: Saved, { width, height, dpi, shades, touch, listens }: Panel) => `${id}.${version}.${[width, height, dpi, shades, touch === 'none' ? 0 : 1, listens === 'always' ? 1 : 0].join('-')}.png`
  let isTidy = false
  /** Nobody sees an older version any more. What was deleted goes after the next start, because each question takes a moment. */
  const tidy = async ({ id, version }: Saved) => {
    const isOld = async (name: string) => { const [of, at] = name.split('.'); return of === id ? at !== version : !isTidy && await newest(of).catch(() => null) !== at }
    for (const name of await readdir(folder)) if (await isOld(name)) await rm(join(folder, name), { force: true })
    isTidy = true
  }
  const save = async (saved: Saved, panel: Panel, picture: Buffer) => {
    if (await newest(saved.id) !== saved.version) return
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await writeWhole(join(folder, nameOf(saved, panel)), picture)
    await tidy(saved)
  }
  const ofExample = async (what: What, panel: Panel) => {
    const [example, on] = what.split('.').reverse()
    const model = on === EXAMPLE && Object.entries(devices).find(([, one]) => isSame(one, panel))?.[0]
    return model ? readFile(new URL(`${example}-${model}.png`, PICTURES)).catch(() => null) : null
  }
  const draw = async (what: What, panel: Panel): Promise<Buffer> => {
    const version = !what.includes('.') && await newest(what)
    const saved = savedIn(version ? `${version}.${what}` : what)
    const known = saved ? await readFile(join(folder, nameOf(saved, panel))).catch(() => null) : await ofExample(what, panel)
    if (known) return known
    const { picture } = await look(what, panel, {})
    if (saved) await save(saved, panel, picture).catch(({ message }) => console.error(`A picture of ${saved.id} is not saved: ${message}`))
    return picture
  }
  return {
    of: (what: What, panel: Panel): Promise<Buffer> => {
      const key = JSON.stringify([what, panel])
      const coming = underWay.get(key) ?? draw(what, panel).finally(() => { underWay = new Map([...underWay].filter(([one]) => one !== key)) })
      underWay = new Map([...underWay, [key, coming]])
      return coming
    },
    /** They are drawn again when somebody wants them, because the home has another app or gives another thing. */
    forget: () => rm(folder, { recursive: true, force: true }),
    /** A better one than was there, because somebody just looked at it with the real home. */
    become: async (what: What, panel: Panel, picture: Buffer) => { const saved = savedIn(what); if (saved) await save(saved, panel, picture) },
  }
}
export type Drawings = ReturnType<typeof openDrawings>

type Page = { contents: () => WebContents | null, act: (act: Act) => void, close: () => void }
type Open = (slot: string, what: What, panel: Panel, how: Tried, changed: () => void) => Page
type Shown = { number: number, bytes: Buffer }

const openPreview = (open: Open, slot: string, what: What, panel: Panel, how: Tried, gone: (first: Buffer | null) => void) => {
  let shown: Shown | null = null
  /** What it was before somebody pressed anything, null before that. */
  let first: Buffer | null = null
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
    gone(first ?? shown?.bytes ?? null)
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
      first ??= shown?.bytes ?? null
      if (panel.touch !== 'none') opened.act({ kind: 'mouse', phase: phase as 'down', x: Number(x), y: Number(y) })
    },
  }
}

/** Pages that someone looks at in the app. They work like on a screen, and change something at home only when `how` says live. */
export const openPreviews = (open: Open, become: Drawings['become']) => {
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
      all = new Map([...all, [id, openPreview(open, slot, what, panel, how, (first) => {
        all = new Map([...all].filter(([one]) => one !== id))
        if (first && how.way === 'live') become(what, panel, first).catch(({ message }) => console.error(`A picture is not saved: ${message}`))
      })]])
      return id
    },
    next: (id: string, after: number) => find(id).next(after),
    touch: (id: string, touch: Record<string, unknown>) => find(id).touch(touch),
    stop: (id: string) => all.get(id)?.close(),
  }
}
