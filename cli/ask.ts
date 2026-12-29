import { APPS } from '../kit/demo/apps.js'
import { openDemo } from '../kit/demo/demo.js'
import { openHouse } from '../kit/demo/house.js'
import type { TypedInput } from '../server/src/commands.ts'
import { NAMED, readJson } from '../server/src/contract.ts'
import { readPackage } from '../server/src/dashboards/dashboard.ts'
import { useTool } from './tool.ts'

type Actions = Readonly<Record<string, unknown>>
const known = (): Readonly<Record<string, Actions>> => ({ ...APPS, ...openHouse(() => new Date()).apps })
const actionsOf = (name: string) => Object.keys(known()[name])
/** All that the made-up home knows. */
export const listApps = () => ({ connections: Object.keys(known()).map((id) => ({ id, actions: actionsOf(id).map((name) => ({ name, what: '' })) })) })

/** What an action answers: in the made-up home, or with `live` in the own Aplat, where a change is only pretended. */
export const ask = async ({ connection, action, input = '{}', live }: TypedInput<'connection try'>): Promise<{ answer: unknown }> => {
  const given = readJson(NAMED, input)
  if (live) return { answer: (await useTool('connection_try', { connection, action, input: given })).answer }
  const all = known()
  if (!Object.hasOwn(all, connection)) throw new Error(`The made-up home does not know "${connection}", only: ${Object.keys(all).join(', ')}.`)
  if (!Object.hasOwn(all[connection], action)) throw new Error(`"${connection}" does not know "${action}", only: ${actionsOf(connection).join(', ')}.`)
  const dashboard = readPackage(JSON.stringify({ aplat: { title: 'Ask', connections: { [connection]: { actions: [action] } } } }))
  const { aplat } = openDemo({ dashboard, screen: {} } as Parameters<typeof openDemo>[0])
  return { answer: await aplat.call(connection, action, given) }
}
