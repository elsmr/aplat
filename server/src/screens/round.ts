/** Several dashboards on one screen: which comes next and when, which are open, and which a screen keeps. */
import type { Picture } from '../areas.ts'

/** By itself: after so many minutes, or each dashboard from a time of day on, like { "week": "20:00" }. */
export type Turns = { every: number } | { from: Readonly<Record<string, string>> }
export type Direction = 1 | -1
/** What a page says about pages of its own. `at` counts from 0 and is null while it keeps the buttons and swipes for itself. */
export type Pages = { count: number, at: number | null }
export const ONE_PAGE: Pages = { count: 1, at: 0 }

/** After a touch nothing turns by itself for so long. */
const QUIET = 10 * 60_000
const MINUTE = 60_000
/** Hours in which nobody looks, so `every` rests. */
const NIGHT = { from: 23, to: 6 }
const isNight = (now: Date) => now.getHours() >= NIGHT.from || now.getHours() < NIGHT.to

export const after = <T>(all: readonly T[], one: T, by: number): T => all[(all.indexOf(one) + by + all.length) % all.length]
/** The one that is shown and those next to it, so that turning shows a page that is there already. */
const openAround = <T>(all: readonly T[], shown: T) => [...new Set([shown, after(all, shown, 1), after(all, shown, -1)])]

/** The number of another page of the same dashboard, or the next dashboard. Null when the page has to know itself what to do. */
export const turnFrom = ({ count, at }: Pages, dashboards: number, by: Direction): number | 'next' | null => {
  if (at === null) return null
  if (at + by >= 0 && at + by < count) return at + by
  if (dashboards > 1) return 'next'
  return count > 1 ? (at + by + count) % count : null
}

/** The last time that one of these moments came, today or yesterday. */
const lastOf = (from: Readonly<Record<string, string>>, now: Date) => Object.entries(from).flatMap(([dashboard, time]) => {
  const [hour, minute] = time.split(':').map(Number)
  return [0, 1].map((ago) => ({ dashboard, at: new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, hour, minute).getTime() }))
}).filter(({ at }) => at <= now.getTime()).toSorted((a, b) => b.at - a.at)[0]

/** The dashboard that has to come by itself now, null when none has to. Whoever turned after a time of day keeps what they chose. */
export const dueNow = <T extends string | null>(turns: Turns | null, all: readonly T[], shown: T, { turnedAt, touchedAt }: { turnedAt: number, touchedAt: number }, now: Date): T | null => {
  if (!turns || now.getTime() - touchedAt < QUIET) return null
  if ('every' in turns) return all.length > 1 && !isNight(now) && now.getTime() - turnedAt >= turns.every * MINUTE ? after(all, shown, 1) : null
  const last = lastOf(turns.from, now)
  return last && last.at > turnedAt ? all.find((one) => one === last.dashboard) ?? null : null
}

/**
 * What a screen lost when one of its dashboards was deleted. `order` is how they stood, with those that were deleted before it and
 * can still come back. `left` is what stayed, and `next` the one of them that the settings went on with. `from` is its time of day.
 */
export type Lost = { screen: string, order: readonly string[], left: readonly string[], next: string | null, wasShown: boolean, from?: string }
type Listed = { dashboard: string | null, dashboards: readonly string[] }
/** The dashboards of this screen with that one in its place again. Null when someone chose something else for the screen since. */
export const withBack = (id: string, { order, left, next }: Lost, { dashboard, dashboards }: Listed): readonly string[] | null => {
  const isOtherShown = dashboard !== next && left.includes(dashboard!) && dashboards.includes(next!)
  if (isOtherShown || dashboards.some((one) => one === id || !order.includes(one))) return null
  const behind = order.slice(order.indexOf(id) + 1)
  const at = dashboards.findIndex((one) => behind.includes(one))
  return dashboards.toSpliced(at < 0 ? dashboards.length : at, 0, id)
}

/** What a screen keeps for when it is alone, in the order in which it turns: the first page of each, and more of them while there is room. */
export const keptOf = <T>(lists: readonly (readonly T[])[], most: number): T[] => {
  const all = lists.flatMap((pages, i) => pages.map((page, rank) => ({ page, i, rank })))
  const chosen = all.toSorted((a, b) => a.rank - b.rank || a.i - b.i).slice(0, most)
  return all.filter((one) => chosen.includes(one)).map(({ page }) => page)
}

type Page = { close: () => void, pages: () => Pages, startAt: (to: number) => void, /** Opens it again by itself, and stays what it was until that works. */ tryAgain?: () => void }
/** `count` is what the dots show of it. `isFromBehind` when someone came to it before it had a picture. */
type Opened<P> = { page: P, picture: Picture | null, count: number, isFromBehind: boolean }

/** The open pages of a screen. `show` gets every new picture of the one that is shown, and the same again when the dots are others. Without dashboards the only one is null. */
export const openRound = <T extends string | null, P extends Page>(first: { all: readonly T[], shown: T }, open: (dashboard: T, show: (picture: Picture) => void, isAgain: boolean) => P, show: (picture: Picture) => void) => {
  let { all, shown } = first
  let opened: ReadonlyMap<T, Opened<P>> = new Map()
  /** How many pages those had that are closed now. */
  let counts: ReadonlyMap<T, number> = new Map()
  let hasShown = false

  const start = (dashboard: T) => {
    const one: Opened<P> = {
      picture: null,
      count: counts.get(dashboard) ?? 1,
      isFromBehind: false,
      page: open(dashboard, (newest) => {
        one.picture = newest
        const { count, at } = one.page.pages()
        const isOther = one.count !== count
        one.count = count
        const current = opened.get(shown)
        if (current !== one) return isOther && current?.picture ? show(current.picture) : undefined
        if (one.isFromBehind) {
          one.isFromBehind = false
          if (at !== count - 1) return one.page.startAt(count - 1)
        }
        hasShown = true
        show(newest)
      }, hasShown || dashboard !== shown),
    }
    return one
  }
  const close = (dashboard: T, { page }: Opened<P>) => {
    counts = new Map([...counts, [dashboard, page.pages().count]])
    page.close()
  }
  const settle = () => {
    const wanted = openAround(all, shown)
    for (const [dashboard, one] of opened) if (!wanted.includes(dashboard)) close(dashboard, one)
    opened = new Map(wanted.map((dashboard) => [dashboard, opened.get(dashboard) ?? start(dashboard)]))
  }
  settle()

  const page = () => opened.get(shown)!.page
  const countOf = (dashboard: T) => opened.get(dashboard)?.page.pages().count ?? counts.get(dashboard) ?? 1
  return {
    page,
    shown: () => shown,
    all: () => all,
    opened: () => [...opened].map(([dashboard, { page }]) => [dashboard, page] as const),
    /** Shows another one, at its first page or, when someone comes from behind, at its last. The old picture stays until the new page has one. */
    go: (to: T, by: Direction = 1, among: readonly T[] = all) => {
      const isOther = to !== shown
      all = among
      shown = to
      settle()
      if (!isOther) return
      const one = opened.get(to)!
      const { count, at } = one.page.pages()
      const wanted = by > 0 ? 0 : count - 1
      if (at !== wanted) one.page.startAt(wanted)
      else if (one.picture) show(one.picture)
      else one.isFromBehind = by < 0
    },
    /** Opens it again when it is open. */
    reload: (dashboard: T) => {
      const old = opened.get(dashboard)
      if (!old) return
      if (old.page.tryAgain) return old.page.tryAgain()
      close(dashboard, old)
      opened = new Map([...opened, [dashboard, start(dashboard)]])
    },
    /** For the dots: all pages of all dashboards in one row. */
    place: () => {
      const { at } = page().pages()
      const before = all.slice(0, all.indexOf(shown)).reduce((sum, one) => sum + countOf(one), 0)
      return { count: all.reduce((sum, one) => sum + countOf(one), 0), at: at === null ? null : before + at }
    },
    close: () => { for (const { page } of opened.values()) page.close() },
  }
}
