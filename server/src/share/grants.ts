import { readFileSync } from 'node:fs'
import * as v from 'valibot'
import type { Uses } from '../actions/visit.ts'
import type { Dashboard } from '../dashboards/dashboard.ts'
import type { ManyKind } from '../things/kinds.ts'
import type { Origin } from '../api.ts'

/** What the person said yes to. `starts` are the ids of scenes, scripts and the like, `every` the kinds of things that it gets all of, with what it can do with them. `from` is where it was taken. While it `waits` nobody said yes to it yet, and it gets nothing at all, also none of what the owner gave this dashboard before. With `isOurs` nothing from others is in it, so it gets all that it uses. */
type Yes = { uses: Uses, starts: Uses, every?: Every, from?: Origin | null, waits?: boolean, isOurs?: boolean }
/**
 * That is for the newest version, and for those before it that had the same. All other versions keep what was said yes to for them: `ours` get all, because nothing from
 * others was in them, and `held` are the rest.
 * With `pending` the files are not saved yet: until then what it `was` counts, null for one that is new. `base` is the version before that save.
 */
type Grant = Yes & { ours: readonly string[], held?: readonly { versions: readonly string[], yes: Yes }[], pending?: { was: Grant | null, base: string | null } }
type Given = Partial<Yes>
/** What it may do with all things of a kind. To see them is one of it. */
export type Every = Readonly<Partial<Record<ManyKind, readonly string[]>>>
type Granted = Readonly<Record<string, Grant>>
const NOTHING: Grant = { uses: {}, starts: {}, ours: [] }
const OURS: Yes = { uses: {}, starts: {}, isOurs: true }

const LISTS = v.record(v.string(), v.array(v.string()))
const TEXT = v.optional(v.nullable(v.string()))
const YES = v.looseObject({
  uses: LISTS, starts: LISTS, every: v.optional(LISTS), waits: v.optional(v.boolean()), isOurs: v.optional(v.boolean()),
  from: v.optional(v.nullable(v.looseObject({ address: v.string(), folder: v.string(), commit: v.string(), version: TEXT, branch: TEXT, tree: v.optional(v.string()) }))),
})
const GRANT = v.looseObject({
  ...YES.entries, ours: v.array(v.string()), held: v.optional(v.array(v.looseObject({ versions: v.array(v.string()), yes: YES }))),
  pending: v.optional(v.looseObject({ was: v.nullable(v.lazy((): v.GenericSchema => GRANT)), base: v.nullable(v.string()) })),
})

/** Without the file nothing was taken over yet. With a broken one it stops: else every dashboard of a stranger would count as our own. So one that cannot be read gets nothing until the next yes. */
const read = (file: string): Granted => {
  try {
    const granted: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof granted !== 'object' || granted === null) throw new Error('This is not a list.')
    return Object.fromEntries(Object.entries(granted).map(([dashboard, one]) => [dashboard, v.is(GRANT, one) ? one as Grant : { ...NOTHING, waits: true }]))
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
  const asKept = (dashboard: string): Grant => (Object.hasOwn(granted, dashboard) ? granted[dashboard] : NOTHING)
  const now = (dashboard: string): Grant => {
    const { pending, ...grant } = asKept(dashboard)
    return pending ? { ...pending.was ?? { ...NOTHING, waits: true }, ours: grant.ours } : grant
  }
  /** Of one version, or of the newest. */
  const of = (dashboard: string, version: string | null = null): Yes => {
    const { held = [], ours, ...grant } = now(dashboard)
    if (version && ours.includes(version)) return OURS
    return (version && held.find(({ versions }) => versions.includes(version))?.yes) || grant
  }
  const isIn = (all: Uses) => (app: string, one: string) => Object.hasOwn(all, app) && all[app].includes(one)
  const isFromOthers = (dashboard: string, version: string | null = null) => Object.hasOwn(granted, dashboard) && !of(dashboard, version).isOurs
  /** It counts once it is saved. Null takes it away. */
  const set = async (dashboard: string, grant: Grant | null) => {
    const { [dashboard]: _, ...others } = granted
    const next = grant ? { ...others, [dashboard]: grant } : others
    await keep(next)
    granted = next
  }
  const yesOf = ({ uses, starts, every = {}, from = null, waits = false, isOurs = false }: Yes): Yes => ({ uses, starts, every, from, ...(waits && { waits }), ...(isOurs && { isOurs }) })
  const next = (dashboard: string, given: Given, before: readonly string[]): Grant => {
    const { ours, held = [], ...last } = now(dashboard)
    const isMine = !Object.hasOwn(granted, dashboard) || last.isOurs
    const known = new Set([...ours, ...held.flatMap(({ versions }) => versions)])
    const others = before.filter((version) => !known.has(version))
    return { ...yesOf({ uses: {}, starts: {}, from: last.from, ...given }), ours: [...ours, ...(isMine ? others : [])], held: [...held, ...(isMine || !others.length ? [] : [{ versions: others, yes: yesOf(last) }])] }
  }
  return {
    isFromOthers,
    /** Whether something from others ever came in, also when somebody went back to before that. */
    isKnown: (dashboard: string) => Object.hasOwn(granted, dashboard),
    /** Null for one of our own, and for one that only has a part from others. */
    fromOf: (dashboard: string): Origin | null => of(dashboard).from ?? null,
    /** What it gets of what it uses, and of what was chosen to be started. */
    of: (dashboard: string, uses: Uses, version: string | null = null): Uses => (isFromOthers(dashboard, version) ? only(uses, isIn(of(dashboard, version).uses)) : uses),
    startsOf: (dashboard: string, chosen: Uses, version: string | null = null): Uses => only(chosen, isIn(of(dashboard, version).starts)),
    /** Whether nobody said yes to this version. Then it also gets nothing of what the owner gives one by one: things and messages. */
    waits: (dashboard: string, version: string | null = null) => isFromOthers(dashboard, version) && of(dashboard, version).waits === true,
    /** Its needs, without all things of a kind that nobody said yes to. */
    needsOf: (dashboard: string, needs: Needs, version: string | null = null): Needs => (!isFromOthers(dashboard, version) ? needs : of(dashboard, version).waits ? {} : Object.fromEntries(Object.entries(needs).flatMap(([name, need]): [string, Needs[string]][] => {
      if (!need.many) return [[name, need]]
      const given = of(dashboard, version).every?.[need.kind] ?? []
      return given.includes(SEE) ? [[name, { ...need, can: need.can.filter((what) => given.includes(what)) }]] : []
    }))),
    /** What nobody said yes to. */
    waiting: (dashboard: string, uses: Uses): Uses => (isFromOthers(dashboard) ? only(uses, (app, one) => !isIn(of(dashboard).uses)(app, one)) : {}),
    waitingEvery: (dashboard: string, needs: Needs): Every => (isFromOthers(dashboard) ? only(everyIn(needs), (kind, one) => !isIn(of(dashboard).every ?? {})(kind, one)) : {}),
    waitingStarts: (dashboard: string, chosen: Uses): Uses => (isFromOthers(dashboard) ? only(chosen, (app, one) => !isIn(of(dashboard).starts)(app, one)) : {}),
    /** All that the newest version may do from now on. `before` are all versions that this is not for: they keep what they have. */
    give: (dashboard: string, given: Given, before: readonly string[] = []) => set(dashboard, next(dashboard, given, before)),
    /** The same for files that `save` brings: the rights and the page change together, or not at all. `base` is the version before it, null for a new one. */
    giveWith: async <T>(dashboard: string, base: string | null, given: Given, before: readonly string[], save: () => Promise<T>): Promise<T> => {
      const was = Object.hasOwn(granted, dashboard) ? granted[dashboard] : null
      const grant = next(dashboard, given, before)
      await set(dashboard, { ...grant, pending: { was, base } })
      const saved = await save().catch(async (error) => {
        await set(dashboard, was)
        throw error
      })
      await set(dashboard, grant)
      return saved
    },
    /** What a version may do that somebody goes back to, null when that is the same as now. */
    rightsAt: (dashboard: string, version: string): Given | null => {
      const [then, last] = [of(dashboard, version), of(dashboard)]
      return !Object.hasOwn(granted, dashboard) || JSON.stringify(yesOf(then)) === JSON.stringify(yesOf(last)) ? null : yesOf(then)
    },
    /** What this one may do, for a newer version that wants nothing more. */
    keepFor: (dashboard: string, from: Origin | null): Given => ({ ...yesOf(of(dashboard)), from }),
    /** Its versions say that something from others is in it, and nothing is known here: as after the files of an older Aplat came back. */
    mark: async (dashboard: string) => {
      if (Object.hasOwn(granted, dashboard)) return
      // It counts at once, also when it cannot be written down now: the next start sees it again.
      granted = { ...granted, [dashboard]: { ...NOTHING, waits: true } }
      await keep(granted).catch(() => {})
    },
    /** After a start: ends what the power stopped, by which version is there. */
    settle: async (newest: (dashboard: string) => Promise<string | null>) => {
      for (const [dashboard, { pending, ...grant }] of Object.entries(granted)) if (pending) await set(dashboard, await newest(dashboard) === pending.base ? pending.was : grant).catch(() => {})
    },
  }
}
export type Grants = ReturnType<typeof openGrants>
