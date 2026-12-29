import * as v from 'valibot'
import type { Asking } from './actions.ts'
import { NotConnected } from './actions.ts'
import { appIdOf, appWith } from './catalog.ts'

/**
 * Which connection a dashboard takes for an app, by the id of the app: the name of one in the settings, or null for none. An app that is not in
 * it has no choice yet: then it is the first connection of that app, and things come from all.
 */
export const LINKS = v.record(v.string(), v.nullable(v.string()))
export type Links = v.InferOutput<typeof LINKS>
/** By dashboard. */
export const ALL_LINKS = v.record(v.string(), LINKS)

/** The id of the connection that a dashboard gets when it says "ha", null for none. */
export const idIn = (links: Links | undefined, app: string, all: readonly { name: string, id: string }[]) =>
  (!links || !Object.hasOwn(links, app) ? app : all.find(({ name }) => name === links[app])?.id ?? null)

/** The same actions for one dashboard. What is behind it never hears of what goes nowhere. */
export const linked = <T extends Asking>(actions: T, idFor: (app: string) => string | null): T => {
  const none = (app: string) => new NotConnected(`"${appWith(app)?.name ?? app}" is switched off for this dashboard.`)
  return {
    ...actions,
    call: async (app, action, input) => {
      const id = idFor(app)
      if (id === null) throw none(app)
      return actions.call(id, action, input)
    },
    follow: (app, action, input, how, hear) => {
      const id = idFor(app)
      if (id !== null) return actions.follow(id, action, input, how, hear)
      queueMicrotask(() => hear({ answer: null, problem: none(app).message, at: null, isSample: false, isAsked: false }))
      return () => {}
    },
  }
}

/** Whether things of this connection may be on the dashboard. */
export const mayTake = (links: Links | undefined, name: string, all: readonly Parameters<typeof appIdOf>[0][]) => {
  const one = all.find((other) => other.name === name)
  if (!one || !links || !Object.hasOwn(links, appIdOf(one))) return !!one
  return links[appIdOf(one)] === name
}
/** After a connection is gone. `users` had it for an `app`: they have none now, and never another home by itself. When it was the last of its app there is nothing to choose, and the next one that comes is taken. */
export const withoutConnection = (all: Readonly<Record<string, Links>>, connection: string, users: readonly { dashboard: string, app: string }[], isLast: boolean): Record<string, Links> => {
  const kept = Object.fromEntries(Object.entries(all).map(([dashboard, links]) => [dashboard, Object.fromEntries(Object.entries(links).filter(([, one]) => one !== connection))]))
  return isLast ? kept : users.reduce<Record<string, Links>>((links, { dashboard, app }) => ({ ...links, [dashboard]: { ...links[dashboard], [app]: null } }), kept)
}
