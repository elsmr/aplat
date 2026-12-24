import type { Source } from '../../things/kinds.ts'
import type { Entity } from './data.ts'
import { accessOf, connectTo, followHome, inTime, reasonOf } from './follow.ts'
import { isSafe, kindOf, orderFor, textOf, thingsOf } from './translate.ts'

export const homeAssistant: Source<null> = {
  kind: 'home-assistant',
  read: ({ access }) => {
    if (typeof access !== 'string' || !access) throw new Error('it needs "access": the file with the address and token of Home Assistant.')
    return null
  },
  kindOf,
  list: async (_, secret) => {
    const connection = await connectTo(accessOf(secret))
    try {
      const states = await inTime(connection.sendMessagePromise<(Entity & { entity_id: string })[]>({ type: 'get_states' }))
      return states.flatMap(({ entity_id: id, attributes }) => {
        const kind = kindOf(id)
        return kind && isSafe(id, attributes) ? [{ id, kind, label: textOf(attributes.friendly_name) ?? id }] : []
      })
    } finally {
      connection.close()
    }
  },
  open: (_, secret, wanted, news, say) => {
    const { connection, close } = followHome(accessOf(secret), wanted, (data) => news({ isAway: data.isAway, at: data.at, things: thingsOf(wanted, data) }), say)
    return {
      act: async (id, action, value) => {
        const order = orderFor(id, action, value)
        const current = connection()
        if (!current) throw new Error('Home Assistant is away.')
        try {
          await current.sendMessagePromise({ type: 'call_service', ...order })
        } catch (error) {
          throw new Error(`Home Assistant did not do it: ${reasonOf(error)}`)
        }
      },
      close,
    }
  },
}
