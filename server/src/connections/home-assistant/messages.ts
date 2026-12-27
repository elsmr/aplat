import type { Connection } from 'home-assistant-js-websocket'
import { SOUNDS, bytesOf, typeOf } from '../../things/kinds.ts'
import type { Post, Sender } from '../../things/kinds.ts'
import { reasonOf } from './follow.ts'
import type { KeepAsking } from './follow.ts'
import { phoneOf } from './phones.ts'
import type { Phone, Phones } from './phones.ts'

/** After so many refusals the owner removed it, or signed in as someone else. Right after a start Home Assistant refuses it for a moment too. */
const REFUSALS = 3
const REFUSED = ['not_found', 'unauthorized']
const ALL = { id: 'all-screens', name: 'All screens', screens: undefined }

type Target = Phone & { screens: readonly string[] | undefined }

const cut = (value: unknown, most: number) => String(value ?? '').trim().slice(0, most)
const tagOf = (data: unknown) => cut(Object(data).tag, 100)

/** What an automation wrote. A strange or empty field must not stop the doorbell. */
const readPush = (push: unknown, screens: Target['screens']) => {
  const { title: given, message, data } = Object(push)
  const { level, at, camera, actions, sound } = Object(data)
  const [title, text] = [cut(given, 100), cut(message, 500)]
  const isShort = !title && text.length > 0 && text.length <= 100
  return {
    title: title || (isShort ? text : 'Home Assistant'), text: isShort ? '' : text, level: level === 'now' ? 'now' : 'later',
    picture: cut(camera, 1000) || undefined, at: Number.isNaN(Date.parse(at)) ? undefined : String(at), tag: tagOf(data) || undefined, sound: SOUNDS.includes(sound) ? sound : undefined, screens,
    buttons: (Array.isArray(actions) ? actions : []).map((one) => ({ id: cut(Object(one).action, 100), title: cut(Object(one).title, 30) }))
      .filter(({ id, title }) => id && title).slice(0, 2),
  }
}

/** Lets automations send messages to each screen as to a phone, and to one phone for all of them. Call the result for every new connection. */
export const takeMessages = (phones: Phones, post: Pick<Post, 'screens' | 'send' | 'withdraw'>, say: (text: string) => void) => {
  const targets: readonly Target[] = [...post.screens.map((screen) => ({ ...phoneOf(screen), screens: [screen.id] })), ALL]

  const senderFor = ({ id }: Target): Omit<Sender, 'name'> => ({
    phone: id,
    picture: async (camera) => {
      if (!/^camera\.[a-z0-9_]+$/.test(camera)) throw new Error('"camera" must be a camera of Home Assistant, like camera.door.')
      const answer = await phones.load(`/api/camera_proxy/${camera}`)
      return { type: typeOf(answer), bytes: await bytesOf(answer) }
    },
    seen: async ({ tag }, button) => {
      const event_data = { action: button ?? 'SEEN', ...(tag !== null && { tag }) }
      const answer = await phones.say(id, 'fire_event', { event_type: 'mobile_app_notification_action', event_data })
      await answer.body?.cancel()
    },
  })
  const hear = (target: Target) => (push: unknown) => {
    const { message, data } = Object(push)
    try {
      if (message === 'clear_notification') post.withdraw(tagOf(data), target.id)
      else post.send(readPush(push, target.screens), senderFor(target))
    } catch (error) {
      say(`A message was refused. ${reasonOf(error)}`)
    }
  }

  return (connection: Connection, keepAsking: KeepAsking) => {
    for (const target of targets) {
      let refusals = 0
      keepAsking(`messages for "${target.name}"`, async () => {
        const hook = await phones.hookOf(target)
        try {
          return await connection.subscribeMessage(hear(target), { type: 'mobile_app/push_notification_channel', webhook_id: hook })
        } catch (error) {
          if (REFUSED.includes(Object(error).code) && ++refusals === REFUSALS) await phones.forget(target.id)
          throw error
        }
      })
    }
  }
}
