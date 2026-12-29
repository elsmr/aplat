import { readFileSync } from 'node:fs'
import type { Uses } from '../actions/visit.ts'
import type { Dashboard } from '../dashboards/dashboard.ts'
import type { ManyKind } from '../things/kinds.ts'
import type { Origin } from '../api.ts'

/** `starts` are the ids of scenes, scripts and the like, `every` the kinds of things that it gets all of, with what it can do with them. `from` is where it was taken, and `ours` are versions from before there was something from others in it. */
type Grant = { uses: Uses, starts: Uses, every?: Every, from?: Origin | null, ours: readonly string[] }
/** What it may do with all things of a kind. To see them is one of it. */
export type Every = Readonly<Partial<Record<ManyKind, readonly string[]>>>
type Granted = Readonly<Record<string, Grant>>
const NOTHING: Grant = { uses: {}, starts: {}, ours: [] }

/** Without the file nothing was taken over yet. With a broken one it stops: else every dashboard of a stranger would count as our own. */
const read = (file: string): Granted => {
  try {
    const granted = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof granted !== 'object' || granted === null) throw new Error('This is not a list.')
    return granted
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw new Error(`Please correct ${file}. It says what dashboards from others may do, and it is not valid JSON.`)
  }
}
const only = (uses: Uses, isIn: (app: string, action: string) => boolean): Uses =>
  Object.fromEntries(Object.entries(uses).map(([app, names]) => [app, names.filter((name) => isIn(app, name))] as const).filter(([, names]) => names.length))
export const join = (a: Uses, b: Uses): Uses =>
  Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((app) => [app, [...new Set([...a[app] ?? [], ...b[app] ?? []])]]))

type Needs = Dashboard['needs']
const SEE = 'see'
/** What it wants of all things of a kind: { light: ["see", "dim"] }. */
export const everyIn = (needs: Needs): Every => Object.values(needs).filter(({ many }) => many).map(({ kind, can }): Every => ({ [kind]: [SEE, ...can] })).reduce(join, {})

/**
 * What the person said yes to, for each dashboard with something from others in it. Our own dashboards are not in it and get all that they use.
 * A page of ours that took something over is still ours in the versions before that, so what hangs on the wall goes on until the new one is shown.
 */
export const openGrants = (file: string, keep: (granted: Granted) => Promise<unknown>) => {
  let granted = read(file)
  const of = (dashboard: string): Grant => (Object.hasOwn(granted, dashboard) ? granted[dashboard] : NOTHING)
  const isIn = (all: Uses) => (app: string, one: string) => Object.hasOwn(all, app) && all[app].includes(one)
  const isFromOthers = (dashboard: string, version: string | null = null) => Object.hasOwn(granted, dashboard) && !(version && of(dashboard).ours.includes(version))
  const set = async (dashboard: string, grant: Grant) => {
    const next = { ...granted, [dashboard]: grant }
    await keep(next)
    granted = next
  }
  return {
    isFromOthers,
    /** Null for one of our own, and for one that only has a part from others. */
    fromOf: (dashboard: string): Origin | null => of(dashboard).from ?? null,
    /** What it gets of what it uses, and of what was chosen to be started. */
    of: (dashboard: string, uses: Uses): Uses => (isFromOthers(dashboard) ? only(uses, isIn(of(dashboard).uses)) : uses),
    startsOf: (dashboard: string, chosen: Uses): Uses => only(chosen, isIn(of(dashboard).starts)),
    /** Its needs, without all things of a kind that nobody said yes to. */
    needsOf: (dashboard: string, needs: Needs): Needs => (!isFromOthers(dashboard) ? needs : Object.fromEntries(Object.entries(needs).flatMap(([name, need]): [string, Needs[string]][] => {
      if (!need.many) return [[name, need]]
      const given = of(dashboard).every?.[need.kind] ?? []
      return given.includes(SEE) ? [[name, { ...need, can: need.can.filter((what) => given.includes(what)) }]] : []
    }))),
    /** What nobody said yes to. */
    waiting: (dashboard: string, uses: Uses): Uses => (isFromOthers(dashboard) ? only(uses, (app, one) => !isIn(of(dashboard).uses)(app, one)) : {}),
    waitingEvery: (dashboard: string, needs: Needs): Every => (isFromOthers(dashboard) ? only(everyIn(needs), (kind, one) => !isIn(of(dashboard).every ?? {})(kind, one)) : {}),
    waitingStarts: (dashboard: string, chosen: Uses): Uses => (isFromOthers(dashboard) ? only(chosen, (app, one) => !isIn(of(dashboard).starts)(app, one)) : {}),
    /** Another version of the same repository, that may do what the one before could. */
    renew: (dashboard: string, from: Origin | null) => set(dashboard, { ...of(dashboard), from }),
    /** All that it may do from now on. It counts once it is saved. `before` are the versions of now. */
    give: (dashboard: string, { uses = {}, starts = {}, every = {}, from = of(dashboard).from ?? null }: Partial<Omit<Grant, 'ours'>>, before: readonly string[] = []) =>
      set(dashboard, { uses, starts, every, from, ours: [...of(dashboard).ours, ...before.filter((version) => !isFromOthers(dashboard, version))] }),
  }
}
export type Grants = ReturnType<typeof openGrants>
