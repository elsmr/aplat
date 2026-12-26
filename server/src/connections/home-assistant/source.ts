import type { Source } from '../../things/kinds.ts'
import { OFFERS, openOffer } from './actions.ts'
import type { Entity } from './data.ts'
import { accessOf, connectTo, explain, followHome, inTime, reasonOf } from './follow.ts'
import { takeMessages } from './messages.ts'
import { isSafe, kindOf, orderFor, textOf, thingsOf } from './translate.ts'

export const homeAssistant: Source<null> = {
  kind: 'home-assistant',
  label: 'Home Assistant',
  fields: [
    { name: 'url', label: 'Address', help: 'What you open in the browser for Home Assistant, like http://homeassistant.local:8123.', type: 'address', isSecret: false },
    { name: 'token', label: 'Token', help: 'Make one in Home Assistant: your profile, Security, Long-lived access tokens.', type: 'text', isSecret: true },
  ],
  offers: OFFERS,
  read: ({ access }) => {
    if (typeof access !== 'string' || !access) throw new Error('it needs "access": the file with the address and token of Home Assistant.')
    return null
  },
  kindOf,
  list: async (_, secret) => {
    const connection = await connectTo(accessOf(secret)).catch((error) => { throw new Error(explain(error)) })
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
  open: (_, secret, wanted, news, say, post) => {
    const access = accessOf(secret)
    let isClosed = false
    /** A sign-in can still be under way after `close`. What it gives then is of a connection that is gone. */
    const keep = async (value: unknown) => { if (!isClosed) await post?.keep(value) }
    const { connection, reach, want, close } = followHome(access, wanted, (data) => news({ isAway: data.isAway, at: data.at, things: thingsOf(Object.keys(data.entities), data) }), say, post && takeMessages(access, { ...post, keep }, say))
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
      want,
      offer: openOffer(reach),
      close: () => {
        isClosed = true
        close()
      },
    }
  },
}
