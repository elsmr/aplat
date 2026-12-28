import type { Judge, openPage } from '../page.ts'
import type { Store } from './store.ts'

type Page = ReturnType<typeof openPage>
type Parts = {
  dashboard: string
  screen: string
  versions: Pick<Store, 'opens' | 'hasOlder' | 'works' | 'fails' | 'tryAgain' | 'marksOf'>
  /** Opens it in a window of its own. */
  open: (judge: Judge) => Page
  say: (text: string) => void
  /** Another version is shown now, or `trouble` or `sign` are others. */
  changed: () => void
}

/** For a page that is drawn once, to be kept: anything wrong is a reason to not keep it. */
export const judgeOnce = (isStrict: () => boolean, broke: (problem: string) => void): Judge => {
  const over = (problem: string) => {
    broke(problem)
    return false
  }
  return { begin: async () => {}, isStrict, works: () => {}, broke: over, waits: over, fell: over }
}

const LOOK_FOR_CHANGES = 2000
/** What a page trips over can also go away by itself. */
const TRY_AGAIN = 5 * 60_000

/**
 * The page of a dashboard on a screen. A new version opens unseen and takes the place of the one before when it has drawn something. When it
 * does not, the last version that did stays or comes back, until a file changes.
 */
export const openGuarded = ({ dashboard, screen, versions, open, say, changed }: Parts) => {
  let current: Page | null = null
  let trying: Page | null = null
  let trouble: string | null = null
  let sign: string | null = null
  let marks = ''
  let watching: NodeJS.Timeout | undefined
  let isClosed = false

  /** `isShown` when there is nothing to try again before a file changes. */
  const tell = (words: string, line: string | null, isShown: boolean) => {
    if (trouble !== words) say(words)
    const isNew = trouble !== words || sign !== line
    trouble = words
    sign = line
    clearInterval(watching)
    const since = performance.now()
    const before = marks
    watching = setInterval(async () => {
      const isDue = !isShown && performance.now() - since > TRY_AGAIN
      if ((isDue || await versions.marksOf(dashboard) !== before) && trouble === words) start()
    }, LOOK_FOR_CHANGES)
    if (isNew) changed()
  }

  const start = () => {
    if (isClosed) return
    clearInterval(watching)
    trying?.close()
    versions.tryAgain(dashboard, screen)
    let version: string | null = null
    let isInstead = false
    const page = open({
      begin: async () => {
        marks = await versions.marksOf(dashboard)
        const now = await versions.opens(dashboard, screen).catch(({ message }) => { say(message); return { version: null, isInstead: false } })
        version = now.version
        isInstead = now.isInstead
      },
      isStrict: () => version !== null && !isInstead && versions.hasOlder(dashboard, screen, version),
      works: (error) => {
        if (trying === page) {
          current?.close()
          current = page
          trying = null
        }
        // The new picture is there first.
        setImmediate(changed)
        if (isInstead) return
        if (version) versions.works(dashboard, screen, version).catch(({ message }) => say(message))
        if (error) return tell(`"${dashboard}" has an error: ${error}`, null, true)
        clearInterval(watching)
        trouble = sign = null
      },
      broke: (problem) => {
        const hasOlder = version !== null && !isInstead && versions.fails(dashboard, screen, version)
        const isCovered = current !== null && current !== page
        if (hasOlder) tell(`The new version of "${dashboard}" does not work, so the one before stays. ${problem}`, 'The new version does not work', false)
        else tell(`"${dashboard}" does not work. ${problem}`, isCovered ? null : 'This dashboard does not work', false)
        if (!isCovered) return hasOlder
        trying = null
        // It may be in the middle of telling this.
        setImmediate(page.close)
        return true
      },
      waits: (reason) => tell(`"${dashboard}" is empty and waits. ${reason}`, null, true),
      fell: (problem) => tell(`"${dashboard}" does not work any more, its last picture stays. ${problem}`, null, true),
    })
    trying = page
  }
  start()

  const top = () => current ?? trying!
  return {
    /** Null until something works. */
    contents: () => current?.contents() ?? null,
    isWaiting: () => top().isWaiting(),
    isFresh: () => top().isFresh(),
    /** Of the version that is shown. */
    pages: () => top().pages(),
    showsStatus: () => current?.showsStatus() ?? false,
    keysFrom: () => current?.keysFrom() ?? null,
    isScrolling: () => current?.isScrolling() ?? false,
    turnTo: (to: number) => current?.turnTo(to),
    isOwn: async (gesture: Parameters<Page['isOwn']>[0]) => current?.isOwn(gesture) ?? false,
    leaveKeys: () => current?.leaveKeys(),
    startAt: (to: number) => top().startAt(to),
    act: (act: Parameters<Page['act']>[0]) => current?.act(act),
    /** What is wrong, in words. */
    trouble: () => trouble,
    /** What to write over the picture, for whoever stands there. */
    sign: () => sign,
    /** Opens the version that the screen should show, also when it did not work before. */
    tryAgain: start,
    close: () => {
      isClosed = true
      clearInterval(watching)
      versions.tryAgain(dashboard, screen)
      current?.close()
      trying?.close()
    },
  }
}
