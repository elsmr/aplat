import * as v from 'valibot'
import type { Connection } from 'home-assistant-js-websocket'
import { LOOSELY, maybe, read } from '@elsmr/aplat-core'
import { SOUNDS, bytesOf, typeOf } from '../../things/connection.ts'
import type { Post, Sender } from '../../things/connection.ts'
import { reasonOf } from './follow.ts'
import type { KeepAsking } from './follow.ts'
import { phoneOf } from './phones.ts'
import type { Phone, Phones } from './phones.ts'

/** After so many refusals the owner removed it, or signed in as someone else. Right after a start Home Assistant refuses it for a moment too. */
const REFUSALS = 3
const REFUSED = ['not_found', 'unauthorized']
const ALL = { id: 'all-screens', name: 'All screens', screens: undefined }

type Target = Phone & { screens: readonly string[] | undefined }

/** What an automation wrote. A strange or empty field must not stop the doorbell. */
const cut = (most: number) => v.optional(v.pipe(v.unknown(), v.transform((value) => String(value ?? '').trim().slice(0, most))), '')
const PUSH = v.pipe(LOOSELY, v.object({
  title: cut(100), message: cut(500),
  data: v.optional(v.pipe(LOOSELY, v.object({
    tag: cut(100), camera: cut(1000), level: maybe(v.string()), at: maybe(v.pipe(v.string(), v.check((at) => !Number.isNaN(Date.parse(at))))), sound: maybe(v.picklist(SOUNDS)),
    actions: maybe(v.array(v.pipe(LOOSELY, v.object({ action: cut(100), title: cut(30) })))),
  })), {}),
}))
type Push = v.InferOutput<typeof PUSH>

const draftOf = ({ title, message: text, data: { tag, camera, level, at, sound, actions } }: Push, screens: Target['screens']) => {
  const isShort = !title && text.length > 0 && text.length <= 100
  return {
    title: title || (isShort ? text : 'Home Assistant'), text: isShort ? '' : text, level: level === 'now' ? 'now' : 'later',
    picture: camera || undefined, at: at ?? undefined, tag: tag || undefined, sound: sound ?? undefined, screens,
    buttons: (actions ?? []).map(({ action: id, title }) => ({ id, title }))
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
    try {
      const told = read(PUSH, push)
      if (told.message === 'clear_notification') post.withdraw(told.data.tag, target.id)
      else post.send(draftOf(told, target.screens), senderFor(target))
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
