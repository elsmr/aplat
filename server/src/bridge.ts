import { openVisit } from './actions/visit.ts'
import type { Grant } from './actions/visit.ts'
import type { Sniffer } from './air.ts'
import type { Meter } from './battery.ts'
import type { Pocket } from './dashboards/pockets.ts'
import type { History } from './history.ts'
import type { Mail } from './messages/desk.ts'
import { ONE_PAGE } from './screens/round.ts'
import type { Pages } from './screens/round.ts'
import type { Status } from './status.ts'
import type { View } from './things/allowed.ts'
import type { Home } from './things/things.ts'

/** What a page gets from us. `aplat` is only for dashboards. `needs` are the names of things that it cannot do without. */
export type Gets = { home: Home, mail: Mail, battery: Meter, air: Sniffer, status: Status, aplat: Grant & { pocket: Pocket, ring: (ends: readonly number[]) => Promise<void>, history: () => History } | null, needs?: readonly string[] }
/** How one page and we talk, in the names of `preload.cjs`. What a page gives can be anything. */
export type Wire = {
  on: (what: string, fn: (...given: any[]) => void) => void
  handle: (what: string, fn: (...given: any[]) => unknown) => void
  tell: (what: string, ...news: unknown[]) => void
}
/** For whoever shows the page. */
type Watch = {
  /** An error that belongs to the page. */
  hear: (error: string) => void
  /** Why an app or we did not do or answer something. */
  refused: (why: string) => void
  sawHome: (view: View) => void
  /** `isWhole` when everything that it follows has told something. */
  sawAnswer: (isWhole: boolean) => void
  showsStatus: () => void
  hasPages: (pages: Pages) => void
}

export const REFUSED = 'This page may not do that.'
/** Dots for more would not fit. */
const MOST_PAGES = 12
const reasonOf = (error: unknown) => ({ problem: (error as Error).message })

/** Gives one page its `home` and `aplat`: what `preload.cjs` asks for is answered here, for a page of a screen and for one that somebody makes elsewhere. */
export const openBridge = ({ home, mail, battery, air, status, aplat }: Gets, { on, handle, tell }: Wire, watch: Watch) => {
  const noted = <T>(answer: T): T => {
    const { problem } = Object(answer)
    if (problem) watch.refused(problem)
    return answer
  }
  /** For what can go wrong because of the page. */
  const told = (error: unknown) => {
    watch.hear(reasonOf(error).problem)
    return reasonOf(error)
  }
  const ends = new Map<string, () => void>()
  /** A page that asks again, like one that was loaded again, takes the place of itself. */
  const listen = (what: string, begin: () => () => void) => on(`${what}:listen`, () => {
    ends.get(what)?.()
    ends.set(what, begin())
  })

  const visit = home.visit()
  listen('home', () => visit.listen((view) => {
    tell('home', view)
    watch.sawHome(view)
  }))
  handle('home:act', async (name, what, value) => noted({ problem: await home.act(name, what, value) }))
  handle('home:ask', (name, question, value) => visit.ask(name, question, value).then(noted))
  handle('home:picture', (name, id) => visit.picture(name, id).then(noted))
  on('home:fresh', (name) => visit.fresh(name))
  listen('messages', () => {
    let last = ''
    return mail.listen(() => {
      const lines = mail.lines()
      if (JSON.stringify(lines) === last) return
      last = JSON.stringify(lines)
      tell('messages', lines)
    })
  })
  on('messages:seen', (id) => mail.seen(id))
  on('messages:open', (id) => mail.open(id))
  listen('battery', () => battery.listen((newest) => tell('battery', newest)))
  listen('air', () => air.listen((newest) => tell('air', newest)))
  listen('status', () => {
    watch.showsStatus()
    return status.listen((newest) => tell('status', newest))
  })
  on('screen:clean', () => status.clean())

  const apps = aplat && openVisit(aplat, (number, news) => {
    if (news.problem) watch.hear(noted(news).problem!)
    tell('aplat', number, news)
    watch.sawAnswer(apps?.isWhole() ?? false)
  })
  if (aplat && apps) {
    on('aplat:start', () => {
      apps.close()
      watch.hasPages(ONE_PAGE)
    })
    on('aplat:pages', (count, at) => { if (count >= 1 && count <= MOST_PAGES && (at === null || (at >= 0 && at < count))) watch.hasPages({ count, at }) })
    on('aplat:follow', (number, connection, action, input, every) => apps.follow(number, connection, action, input, every))
    on('aplat:end', (number) => apps.end(number))
    handle('aplat:call', (connection, action, input) => apps.call(connection, action, input).then((answer) => ({ answer }), (error) => noted(told(error))))
    handle('aplat:kept', (name) => ({ answer: aplat.pocket.kept(name) }))
    handle('aplat:keep', (name, value) => aplat.pocket.keep(name, value).then(() => ({}), told))
    handle('aplat:ring', (moments) => aplat.ring(moments).then(() => ({}), told))
    handle('aplat:history', () => ({ answer: aplat.history() }))
  }
  return {
    /** For the first answers of apps. */
    isWaiting: () => apps?.isWhole() === false,
    close: () => {
      for (const end of ends.values()) end()
      apps?.close()
    },
  }
}
