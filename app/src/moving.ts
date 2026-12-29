import { navigate } from 'wouter/use-browser-location'
import { flushSync } from 'react-dom'

/** Where each page was scrolled to, by its place in the history of the browser. */
let scrolled: ReadonlyMap<string, number> = new Map()
const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const inSight = (name: string) => [...document.querySelectorAll<HTMLElement>('[style*="view-transition-name"]')].find(({ style }) => style.viewTransitionName === name)

/** Changes the page in one step, and moves what is on both. Ends when the new page is there. */
const move = async (change: () => void) => {
  if (isCalm() || !document.startViewTransition || document.hidden) return change()
  const { ready, updateCallbackDone, finished } = document.startViewTransition(() => flushSync(change))
  for (const one of [ready, finished]) one.catch(() => {})
  await updateCallbackDone.catch(() => {})
}
const pathNow = () => location.pathname + location.search
/** Where the pages begin, as the server says it in the head. Inside Home Assistant that is a longer address. */
export const BASE = new URL(document.baseURI).pathname.replace(/\/$/, '')

/** Another page. With `instead` it takes the place of this one, so that Back does not lead here. */
export const go = async (to: string, instead = false) => {
  const { pathname, search } = new URL(to, document.baseURI)
  const path = pathname + search
  if (path === pathNow()) return
  scrolled = new Map([...scrolled, [pathNow(), scrollY]])
  await move(() => navigate(path, { replace: instead }))
}

const goBack = (event: PopStateEvent) => {
  // Sent by us below, for the router.
  if (!event.isTrusted) return
  event.stopImmediatePropagation()
  const names = [...document.querySelectorAll<HTMLElement>('[style*="view-transition-name"]')].map(({ style }) => style.viewTransitionName)
  void move(() => {
    flushSync(() => { dispatchEvent(new PopStateEvent('popstate', { state: history.state })) })
    scrollTo(0, scrolled.get(pathNow()) ?? 0)
    // What moves has to be in sight, or it flies away.
    const thing = names.map(inSight).find(Boolean)
    const { top, bottom } = thing?.getBoundingClientRect() ?? { top: 0, bottom: 0 }
    if (thing && (top < 0 || bottom > innerHeight)) thing.scrollIntoView({ block: 'center' })
  })
}

const follow = (event: MouseEvent) => {
  const link = event.target instanceof Element && event.target.closest('a')
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (link.origin !== location.origin || link.target || link.hash || link.hasAttribute('download') || link.pathname.startsWith(`${BASE}/pretend`)) return
  event.preventDefault()
  event.stopPropagation()
  void go(link.pathname + link.search)
}

/** Before the router hears of a link or of Back, so this has to run first. */
export const moveBetweenPages = () => {
  history.scrollRestoration = 'manual'
  addEventListener('popstate', goBack)
  document.addEventListener('click', follow, true)
}
