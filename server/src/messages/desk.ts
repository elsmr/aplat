import { randomUUID } from 'node:crypto'
import { PICTURES } from '../things/connection.ts'
import type { Picture, Sender } from '../things/connection.ts'
import { MAIL } from '@elsmr/aplat-dashboard'
import { STAYS, add, count, cover, covering, isFresh, linesOf, nextMoment, readDraft, remove, withdraw, withoutOld } from './messages.ts'
import type { Draft, Message } from './messages.ts'

export class TooMany extends Error {}

/** Each phone of a home has its own tags. A name has no spaces. */
const fromOf = ({ name, phone = '' }: Pick<Sender, 'name' | 'phone'>) => `${name} ${phone}`

export type Desk = ReturnType<typeof openDesk>
/** The messages of one screen. */
export type Mail = ReturnType<Desk['of']>

/** All open messages, in memory. `extra` is how much longer than usual one covers a screen, because that only looks now and then. `ring` gets every message that makes a sound. */
export const openDesk = (screens: readonly { id: string, extra: number }[], say: (text: string) => void, ring: (draft: Draft) => void = () => {}) => {
  const stays = new Map(screens.map(({ id, extra }) => [id, STAYS + extra]))
  const listeners = new Set<() => void>()
  const sent = new Map<string, readonly number[]>()
  /** What belongs to an open message: who sent it, and its picture, null when that did not come. */
  const parts = new Map<string, { sender: Sender, picture: Promise<Picture | null> }>()
  let open: readonly Message[] = []
  let timer: NodeJS.Timeout | undefined

  const tell = () => { for (const listener of listeners) listener() }
  const become = (next: readonly Message[]) => {
    const now = Date.now()
    open = withoutOld(next, now)
    for (const id of parts.keys()) if (!open.some((one) => one.id === id)) parts.delete(id)
    clearTimeout(timer)
    const moment = nextMoment(open, now)
    if (moment !== null) timer = setTimeout(() => become(open), moment - now)
    tell()
  }

  const load = async (sender: Sender, address: string | null) => {
    if (address === null) return null
    try {
      const picture = await sender.picture(address)
      if (!PICTURES.includes(picture.type)) throw new Error('This is not a picture that a page can show.')
      return picture
    } catch (error) {
      say(`The picture of a message from "${sender.name}" did not come: ${(error as Error).message}`)
      return null
    }
  }
  const seen = (id: string, button: string | null) => {
    const message = open.find((one) => one.id === id)
    if (!message) return
    const { sender } = parts.get(id)!
    become(remove(open, id))
    sender.seen(message, button).catch(({ message }) => say(`"${sender.name}" does not know that its message was seen: ${message}`))
  }

  return {
    /** For a screen that comes or goes while the server runs. */
    meet: ({ id, extra }: { id: string, extra: number }) => { stays.set(id, STAYS + extra) },
    forget: (id: string) => { stays.delete(id) },
    /** Fails with the reason when the message is refused. What is wrong counts too. */
    send: (sender: Sender, input: unknown) => {
      const now = Date.now()
      const moments = count(sent.get(sender.name) ?? [], now)
      if (!moments) throw new TooMany('Too many messages in this minute.')
      sent.set(sender.name, moments)
      const draft = readDraft(input, [...stays.keys()], now)
      const id = randomUUID()
      parts.set(id, { sender, picture: load(sender, draft.picture) })
      if (draft.sound && isFresh(draft, now)) ring(draft)
      become(add(open, draft, { id, from: fromOf(sender), now, stays: (screen) => stays.get(screen)! }))
      return id
    },
    withdraw: (from: Pick<Sender, 'name' | 'phone'>, tag: string) => become(withdraw(open, fromOf(from), tag)),
    /** For when what someone may do has changed. */
    tell,
    find: (id: string) => open.find((one) => one.id === id) ?? null,
    picture: async (id: string) => parts.get(id)?.picture ?? null,
    seen,
    /** `mayNow` is asked every time, because the owner can change it while a page is open. */
    of: (screen: string, mayNow: () => readonly string[] = () => MAIL) => {
      const may = (what: string) => mayNow().includes(what)
      const isHere = (id: string) => open.some((one) => one.id === id && one.screens.includes(screen))
      return {
        /** Calls the listener now and when something may have changed. Returns a function that ends it. */
        listen: (listener: () => void) => {
          listeners.add(listener)
          listener()
          return () => { listeners.delete(listener) }
        },
        covering: () => covering(open, screen, Date.now()),
        lines: () => (may('read') ? linesOf(open, screen, Date.now()) : []),
        seen: (id: string) => { if (may('seen') && isHere(id)) seen(id, null) },
        /** Covers this screen with it again. */
        open: (id: string) => { if (may('read') && isHere(id)) become(cover(open, id, screen, Date.now() + stays.get(screen)!)) },
      }
    },
  }
}
