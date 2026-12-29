import { NEVER, guarded, idsIn, kindOf } from '../share/guard.ts'
import type { Asking } from './actions.ts'

/** `from` is the name of its connection in the settings. */
export type Scene = { from: string, id: string, name: string }
/** The scene or its connection is not there any more, or it got something in it that a button never may do. */
export class Gone extends Error {}

/** A home says of most scenes what is in them. */
const isSafe = (attributes: unknown) => !idsIn(Object(attributes).entity_id).some((id) => NEVER.includes(kindOf(id)))

/** The scenes of all homes that a button of a screen may start: never one with a lock or an alarm in it. `apps` says which id each connection has for `actions`. */
export const openScenes = (actions: Asking, apps: () => readonly { id: string, name: string }[]) => {
  let underWay: readonly string[] = []
  const of = async (app: string) => {
    const all = await actions.call(app, 'states', { kind: 'scene' })
    return (Array.isArray(all) ? all : []).filter(({ attributes }) => isSafe(attributes)).map(({ entity_id: id, attributes }) => ({ id: String(id), name: String(Object(attributes).friendly_name ?? id) }))
      .toSorted((a, b) => a.name.localeCompare(b.name))
  }
  /** Returns the id of its connection. */
  const find = async ({ from, id }: Pick<Scene, 'from' | 'id'>) => {
    const app = apps().find(({ name }) => name === from)?.id
    if (!app) throw new Gone(`There is no connection "${from}".`)
    if (!(await of(app)).some((one) => one.id === id)) throw new Gone(`"${from}" has no scene "${id}" that a button may start. One with a lock or an alarm in it never may.`)
    return app
  }
  return {
    /** By connection, and null for a home that is away. */
    list: async (): Promise<Readonly<Record<string, readonly Omit<Scene, 'from'>[] | null>>> => {
      const listed = await actions.list()
      const all = await Promise.all(apps().map(async ({ id, name }) => {
        const { actions: known = [], problem = null } = listed.find((one) => one.id === id) ?? {}
        const hasScenes = ['states', 'call_service'].every((action) => known.some((one) => one.name === action))
        return hasScenes || problem ? [[name, hasScenes ? await of(id).catch(() => null) : null] as const] : []
      }))
      return Object.fromEntries(all.flat())
    },
    check: async (scene: Pick<Scene, 'from' | 'id'>) => { await find(scene) },
    /** Whether it did: not when the same one is starting already. */
    start: async ({ from, id }: Scene) => {
      const key = `${from} ${id}`
      if (underWay.includes(key)) return false
      underWay = [...underWay, key]
      try {
        const app = await find({ from, id })
        await guarded(actions, { [app]: [id] }).call(app, 'call_service', { domain: 'scene', service: 'turn_on', target: { entity_id: id } })
        return true
      } finally {
        underWay = underWay.filter((one) => one !== key)
      }
    },
  }
}
export type Scenes = ReturnType<typeof openScenes>
