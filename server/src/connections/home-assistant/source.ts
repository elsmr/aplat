import type { Source } from '../../things/kinds.ts'
import { OFFERS, openOffer } from './actions.ts'
import type { Entity, HomeData } from './data.ts'
import { accessOf, connectTo, explain, followHome, inTime, reasonOf } from './follow.ts'
import { takeMessages } from './messages.ts'
import { openPhones } from './phones.ts'
import { placesIn } from './list.ts'
import { tellSensors } from './sensors.ts'
import { KINDS, isSafe, kindOf, orderFor, textOf, thingsOf } from './translate.ts'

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
  kinds: [...new Set(KINDS.values())],
  kindOf,
  list: async (_, secret) => {
    const connection = await connectTo(accessOf(secret)).catch((error) => { throw new Error(explain(error)) })
    try {
      const [states, places] = await Promise.all([
        inTime(connection.sendMessagePromise<(Entity & { entity_id: string })[]>({ type: 'get_states' })), inTime(placesIn(connection)).catch(() => new Map() as Awaited<ReturnType<typeof placesIn>>),
      ])
      return states.flatMap(({ entity_id: id, attributes }) => {
        const kind = kindOf(id)
        /** `restored` is what an integration left behind. */
        const isHidden = places.get(id)?.isHidden || attributes.restored === true
        return kind && isSafe(id, attributes) ? [{ id, kind, label: textOf(attributes.friendly_name) ?? id, ...(isHidden && { isHidden }) }] : []
      })
    } finally {
      connection.close()
    }
  },
  open: (_, secret, wanted, news, say, { post, senses } = {}) => {
    const access = accessOf(secret)
    const closing = new AbortController()
    const signIn = post ?? senses
    /** A sign-in can still be under way after `close`. What it gives then is of a connection that is gone. */
    const phones = signIn && openPhones(access, { kept: signIn.kept, keep: async (value) => { if (!closing.signal.aborted) await signIn.keep(value) } })
    if (phones && senses) tellSensors(phones, senses.screens, senses.read, say, closing.signal)
    let entities: HomeData['entities'] = {}
    const show = (data: HomeData) => {
      entities = data.entities
      news({ isAway: data.isAway, at: data.at, things: thingsOf(Object.keys(data.entities), data) })
    }
    const { connection, reach, want, close } = followHome(access, wanted, show, say, post && phones && takeMessages(phones, post, say))
    return {
      act: async (id, action, value) => {
        const order = orderFor(id, action, value, entities[id]?.attributes)
        const current = connection()
        if (!current) throw new Error('Home Assistant is offline.')
        try {
          await current.sendMessagePromise({ type: 'call_service', ...order })
        } catch (error) {
          throw new Error(`Home Assistant did not do it: ${reasonOf(error)}`)
        }
      },
      want,
      offer: openOffer(reach),
      close: () => {
        closing.abort()
        close()
      },
    }
  },
}
