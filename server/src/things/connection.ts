/** What a connection is: the way to one app or home. It translates what that says to the things of a page. */
import type { Kind, ManyKind, Thing } from '@elsmr/aplat-kit'

/** What a dashboard asks for under a name of its own. Without an optional one it is still whole. With `many` it is everything of this kind that the home has, now and later. `ask` says to a person what it is, in a few words. */
export type Need = { can: readonly string[], ask?: string } & ({ kind: Kind, optional: boolean, many?: false } | { kind: ManyKind, optional: true, many: true })
/** Something that a connection has. `isHidden` when the home itself keeps it out of sight. */
export type Offered = { id: string, kind: Kind, label: string, isHidden?: boolean }

/** What Chromium can show. Never an SVG, that can do more than show a picture. */
export const PICTURES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']
export const MOST_FOR_PICTURE = 5_000_000
export const typeOf = ({ headers }: Response) => (headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
/** Stops as soon as it is more than a picture can be, or than `most`. */
export const bytesOf = async ({ body }: Response, most = MOST_FOR_PICTURE) => {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of body ?? []) {
    size += part.length
    if (size > most) throw new Error('This is too much to load.')
    parts.push(part)
  }
  return Buffer.concat(parts)
}

export type Picture = { type: string, bytes: Buffer }
/** What only the sender of a message knows how to do. `button` is null when it was only seen. */
export type Sender = {
  name: string
  /** When one connection sends for several. Each has its own tags. */
  phone?: string
  picture: (address: string) => Promise<Picture>
  seen: (message: { id: string, title: string, tag: string | null }, button: string | null) => Promise<void>
}
/** For a connection that signs in somewhere for every screen. */
export type SignIn = {
  screens: readonly { id: string, name: string }[]
  /** What it remembered with `keep`, also after a restart. Both treat it as a secret. */
  kept: unknown
  keep: (value: unknown) => Promise<void>
}
/** What the buzzer of a screen can play, counted from 1. `Sound` in `protocol/src/sound.rs` has the notes. */
export const SOUNDS = ['bell', 'timer'] as const
export type Sound = typeof SOUNDS[number]
/** What a connection gets that may send messages to screens. `src/messages/messages.ts` has what is in one. */
export type Post = SignIn & {
  /** Fails with the reason when the message is refused. */
  send: (input: unknown, sender: Omit<Sender, 'name'>) => void
  withdraw: (tag: string, phone?: string) => void
}

/** What a screen measures. `air` is that of the device until `isRoom`. It and `percent`, of its battery, are null while nobody knows or when it has none. */
export type Sensed = { isOnline: boolean, air: { celsius: number, humidity: number, isRoom: boolean } | null, percent: number | null }
/** What a connection gets that hears what the screens measure. `read` gives null while nothing is known of a screen. */
export type Senses = SignIn & { read: (screen: string) => Sensed | null }
/** What the owner lets a connection do for the screens. `folder` is where it may keep files of its own. They are private, and go when the connection is deleted. */
export type Screens = { post?: Post, senses?: Senses, folder?: string }

/** Something an app can do or answer. `input` is a JSON Schema. */
export type Action = { name: string, what: string, input: object, changes: boolean }
/** Whether an action only looks can depend on what it gets. Many apps do not tell, then it is unknown. */
export type Effect = 'looks' | 'changes' | 'unknown'
export type KnownAction = Action & {
  effect?: (input: unknown) => Effect
  /** What an answer looks like, as a JSON Schema, when the app says it. */
  output?: object
  /** When its answers are of several sorts, which one this input gets, like the path of an API. */
  sort?: (input: unknown) => string
  /** What the answer to another action of this app is after this change. For tries, where it is only pretended. */
  shows?: (input: unknown, asked: { action: string, input: unknown, answer: unknown }) => unknown
}

/** Why there is no new answer, with the last one that was right. */
export class Old extends Error {
  answer: unknown
  at: Date
  constructor({ message, cause }: Error, answer: unknown, at: Date) {
    super(message, { cause })
    this.answer = answer
    this.at = at
  }
}
/** The actions of one connection. `call` can fail with `Old`. Errors are for people, and never have a key in them. */
export type Offer = {
  actions: () => Promise<readonly KnownAction[]>
  call: (action: string, input: unknown) => Promise<unknown>
  /** Only for an answer that is at hand, so that asking again costs nothing. Calls `changed` when it may be another one. Returns a function that ends it. */
  watch?: (action: string, changed: () => void) => (() => void) | null
}
/** Always everything that is wanted, never a part. `at` is the last moment at which this was right, null before the first time. */
export type News = { isAway: boolean, at: Date | null, things: Readonly<Record<string, Thing>> }

export type Connection = {
  /** Resolves when the source has done it. Fails with a reason a person can read. */
  act: (id: string, action: string, value: unknown) => Promise<void>
  /** For what is too much to follow, like one recipe. */
  ask?: (id: string, question: string, value: unknown) => Promise<unknown>
  /** A picture that a thing or an answer named in a field `picture`. */
  picture?: (id: string) => Promise<Picture>
  /** Whether any page listens, at first none. A source that is asked again and again can be asked less while nobody does. */
  listening?: (isListening: boolean) => void
  /** Someone looks at this now, so a source that is asked now and then is asked again. It sees to it itself that this is not too often. */
  fresh?: (id: string) => void
  /** Follows these from now on, at least one, without a gap for what it follows already. A source without this is opened again. */
  want?: (wanted: readonly string[]) => void
  /** What it can do and answer by itself, besides its things. */
  offer?: Offer
  close: () => void
}

/** The file with the secret of a connection, for one that gets a new secret while it is used. It is in the secret as `file`. */
export type SecretFile = { name: string, read: () => unknown, write: (secret: object) => Promise<void> }

/** What the owner fills in for a connection. An `address` starts with http:// or https://. `addresses` are several, each under a name: { "Noor": "https://..." }. */
export type Field = { name: string, label: string, help: string, type: 'text' | 'number' | 'address' | 'addresses', isSecret: boolean, isOptional?: boolean }

/** `any`, because in a list of sources each has settings of its own, that only it reads. */
export type Source<Settings = any> = {
  /** Its name in the settings. */
  kind: string
  /** Its name for people. */
  label: string
  /** When one of them is secret, all of them are in the file that the settings name in "access". */
  fields: readonly Field[]
  /** The actions that are known before it is connected. Only there when its connections have an offer. */
  offers?: readonly KnownAction[]
  /** Checks what is in the settings. Errors say what to correct. */
  read: (settings: Record<string, unknown>) => Settings
  /** What it can have for pages. Empty for an app that only has actions. */
  kinds: readonly Kind[]
  /** What an id is, or null when a page can never have it. */
  kindOf: (id: string) => Kind | null
  /** What there is to choose from, before anything is chosen. */
  list: (settings: Settings, secret: unknown) => Promise<Offered[]>
  /** `secret` is what is in the file that the settings name in "access", or null. Errors never show it. */
  open: (settings: Settings, secret: unknown, wanted: readonly string[], news: (news: News) => void, say: (text: string) => void, screens?: Screens) => Connection
}
