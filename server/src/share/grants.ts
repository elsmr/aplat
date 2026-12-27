import { readFileSync } from 'node:fs'
import type { Uses } from '../actions/visit.ts'

type Granted = Readonly<Record<string, Uses>>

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

/** What the person said yes to, for each dashboard with something from a stranger in it. Our own dashboards are not in it and get all that they use. */
export const openGrants = (file: string, keep: (granted: Granted) => Promise<unknown>) => {
  let granted = read(file)
  const has = (dashboard: string, app: string, action: string) => Object.hasOwn(granted[dashboard], app) && granted[dashboard][app].includes(action)
  const isFromOthers = (dashboard: string) => Object.hasOwn(granted, dashboard)
  return {
    isFromOthers,
    /** What it gets of what it uses. */
    of: (dashboard: string, uses: Uses): Uses => (isFromOthers(dashboard) ? only(uses, (app, action) => has(dashboard, app, action)) : uses),
    /** What it uses now and nobody said yes to. */
    waiting: (dashboard: string, uses: Uses): Uses => (isFromOthers(dashboard) ? only(uses, (app, action) => !has(dashboard, app, action)) : {}),
    /** All that it may do from now on. It counts once it is saved. */
    give: async (dashboard: string, uses: Uses) => {
      const next = { ...granted, [dashboard]: uses }
      await keep(next)
      granted = next
    },
  }
}
export type Grants = ReturnType<typeof openGrants>
