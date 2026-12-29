import { APPS } from '../kit/demo/apps.js'
import { openDemo } from '../kit/demo/demo.js'
import { openHouse } from '../kit/demo/house.js'
import { readPackage } from '../server/src/dashboards/dashboard.ts'

type Actions = Readonly<Record<string, unknown>>
const known = (): Readonly<Record<string, Actions>> => ({ ...APPS, ...openHouse(() => new Date()).apps })
const inputIn = (text: string) => {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`This is not JSON: ${text}`)
  }
}

/** What an action answers in the made-up home, or all that it knows. */
export const ask = async (connection?: string, action?: string, input = '{}') => {
  const all = known()
  const actionsOf = (name: string) => `${name}: ${Object.keys(all[name]).join(', ')}`
  if (!connection) return Object.keys(all).map(actionsOf).join('\n')
  if (!Object.hasOwn(all, connection)) throw new Error(`The made-up home does not know "${connection}", only: ${Object.keys(all).join(', ')}.`)
  if (!action || !Object.hasOwn(all[connection], action)) throw new Error(`Say which of ${actionsOf(connection)}`)
  const dashboard = readPackage(JSON.stringify({ aplat: { title: 'Ask', connections: { [connection]: { actions: [action] } } } }))
  const { aplat } = openDemo({ dashboard, screen: {} } as Parameters<typeof openDemo>[0])
  return JSON.stringify(await aplat.call(connection, action, inputIn(input)), null, 2)
}
