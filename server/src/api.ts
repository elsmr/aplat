/**
 * What `/api` answers, for the server and for the app. Only types: the server checks with `satisfies` that it gives this, and the app
 * reads nothing else, so what changes on one side stops the other from building.
 */
import type { Buttons, Chosen } from '../../devices/devices.ts'
import type { Turns } from './screens/schedule.ts'

/** What JSON makes of an answer: a date and the bytes of a picture arrive as a text. */
export type Sent<T> = T extends Date | Uint8Array ? string : T extends object ? { [K in keyof T]: Sent<T[K]> } : T

/** Of a panel what the app draws. */
export type Shape = { width: number, height: number, dpi: number, shades: number, touch: boolean, isLive: boolean }
export type Update = { version: string, step: 'sending' | 'starting' | 'trial' | 'done' | 'failed', percent: number, problem: string | null }
export type { Day, Turns } from './screens/schedule.ts'
export type Screen = Chosen & {
  id: string, name: string, model: string, panel: Shape, turn: 0 | 90 | 180 | 270
  dashboard: string | null, dashboards: readonly string[], turns: Turns | null, hasUrl: boolean
  /** Minutes between two pictures of a screen that sleeps, null for one that shows changes at once. */
  every: number | null
  /** The older version of its dashboard that it still shows, null for the newest. */
  olderVersion: string | null
  /** What is wrong with its dashboards, by their id. It shows a version before that works. */
  troubles: Readonly<Record<string, string>>
  isOnline: boolean, lastSeen: string | null, firmware: string | null, update: Update | null
  battery: { power: 'battery' | 'charging' | 'full' | 'usb' | 'none', percent: number | null } | null
  /** How strong it hears the Wi-Fi, 1 to 4. */
  bars: number | null
  /** What each does, also when that is as usual. */
  buttons: Buttons
  /** What its thermometer says, `isRoom` when that is corrected for the warmth of the device. */
  air: { celsius: number, humidity: number, isRoom: boolean } | null
}
/** Apps by their id, each with the actions that a page asks. */
export type Uses = Readonly<Record<string, readonly string[]>>
/** Something that the home has, as an app of it knows it. */
export type Offer = { id: string, from: string, label: string }
/** `ask` says what it is, and `now` is what someone chose for it. */
export type Need = { name: string, ask?: string, kind: string, can: readonly string[], optional: boolean, many?: boolean, now: Offer | null, problem: string | null }
export type Dashboard = {
  id: string, name: string, about: string, uses: Uses, /** What it is whole without. */ optional: readonly string[], version: string | null
  choices: Readonly<Record<string, unknown>>, needs: readonly Need[], messages: { can: readonly string[], problem: string | null }, problem: string | null
  /** Why a screen stays with the version before, that works. */
  trouble: string | null
  /** It is from someone else and uses more than the person said yes to. */
  wantsMore: boolean
  /** Null for one of our own. */
  from: Origin | null
  /** `aplat` when it began as one that comes with Aplat, `others` when it was installed. */
  madeBy: 'aplat' | 'you' | 'others'
  /** The name in its package.json, null when that has none. */
  author: string | null
  /** Where a browser can see what it is made of. Null for one of our own. */
  source: string | null
  /** The version for people, like "v1.2.0". Null when nobody gave it one. */
  release: string | null
  /** A newer one in its repository, as of the last look. Null when there is none. */
  update: Release | null
}
/** A public repository of someone else, and the commit that was taken. `folder` is "" for the repository itself. `version` is the tag, null or left out without one. `branch` is there when somebody chose another than the main one, or one commit. `tree` is what git calls the contents of the folder. */
export type Origin = { address: string, folder: string, commit: string, version?: string | null, branch?: string | null, tree?: string }
/** A version of a dashboard in its repository. `version` is null for the newest commit of one without tags. */
export type Release = { version: string | null, commit: string }
export type Example = { id: string, name: string, about: string, uses: Uses, optional: readonly string[], ask: string }
export type Version = { version: string, at: string, text: string, asked: string | null, by: string | null, reply: string | null }
export type Deleted = { id: string, name: string, at: string }
/** What an agent does, `by` name. `said` is what it was asked, in its own words, and `dashboard` is null until it writes one. */
export type Job = { id: string, said: string | null, dashboard: string | null, by: string, steps: readonly string[], startedAt: number, lastAt: number, isOver: boolean }
export type App = {
  id: string, name: string, what: string, isPopular: boolean, connect: string, address: string, docs: string
  key: { label: string, help: string } | null, connection: string | null
  where?: readonly { name: string, steps: readonly string[], help: string }[]
}
export type Connection = {
  name: string, id: string, title: string, kind: string, state: 'works' | 'away' | 'starting' | 'unused' | 'signed-out'
  awaySince: string | null, problem: string | null, fields: Readonly<Record<string, unknown>>, /** The dashboards that get something from it. */ usedBy: readonly string[]
}
/** `signIn` is where the person has to say yes first. */
export type Connecting = Connection | { signIn: string }
export type Choice = { ask: string, of?: readonly string[], files?: 'image', from?: unknown, many?: boolean, example?: unknown, none?: string }
export type Picked = { id: string, name: string }
export type Choices = { choices: Readonly<Record<string, Choice>>, chosen: Readonly<Record<string, unknown>>, offers: Readonly<Record<string, readonly Picked[] | null>> }
/** Something from someone else that waits for a yes to its `words`, which have this `mark`. */
export type Asked = { id: string, name: string, about: string, words: readonly string[], mark: string, isNew: boolean, isPart: boolean, from: Origin | null, author: string | null, source: string | null, release: string | null, /** A name for it here, that is free. */ suggested: string, /** The dashboard that this is a newer version of. */ updates: string | null, /** What was not taken, because no page can have it. */ left: readonly string[], seen: readonly Seen[] }
export type Seen = { screen: string, picture: string }
/** A repository or zip with several dashboards. One of its `folders` has to be chosen, by its `folder`. */
export type Several = { address: string, folders: readonly { folder: string, name: string, about: string }[] }
/** Something in a dashboard that others should maybe not see. A key is not whole here. A `photo` stands where the app once put those of a person, and nobody knows whose it is. Its line is 0. */
export type Found = { path: string, line: number, text: string, what: 'key' | 'mail' | 'computer' | 'photo' }
/** `file` is the address of the zip. What was `found` stops nobody. */
export type Share = { file: string, found: readonly Found[] }
/** After a press on "Update": it is done, it wants more than before and waits for a yes at `shared/<asks>`, or the person changed it and has to say `isSure` first. */
export type Updated = { version: string } | { asks: string } | { isChanged: true }
export type Device = { id: string, name: string, kind: 'browser' | 'agent' | 'computer', since: string }
/** A computer that asks to come in. Its terminal shows `sign` too. */
export type Wish = { id: string, name: string, sign: string, since: string }

/** The scenes that a button can start, by connection. Null for a home that is away. */
export type Scenes = Readonly<Record<string, readonly Picked[] | null>>

/** Where a screen reaches Aplat. It speaks plain http to a number and a port, and asks the router for a name. */
export type Reach = { /** Null when nobody knows, and then the person has to say it. */ address: string | null, /** Aplat found itself there. */ isProven: boolean, /** More where it did: a computer can have several, and some only count in itself or in a VPN. */ others: readonly string[] }

/** By command. Those that are not here answer something that the app does not read. */
export type Answers = {
  'GET screens': readonly Screen[]
  'POST screens': Screen
  'POST screens/id/invite': { path: string }
  'POST screens/id/installer': { installer: string | null, given: { id: string, model: string, key: string, version: string, /** The newest version for the screen. */ firmware: string | null } }
  'GET near': { strangers: readonly string[], firmware: string | null }
  'GET reach': Reach
  'GET dashboards': readonly Dashboard[]
  'POST dashboards': { id: string, version: string }
  'GET dashboards/id/versions': readonly Version[]
  /** The apps that it can use, with all connections of each, and the one it takes: null for none. `isChosen` when somebody chose it. POST { ha: 'house' } or { ha: null } gives the same. */
  'GET dashboards/id/connections': readonly { app: string, name: string, options: readonly { connection: string, title: string, state: Connection['state'] }[], connection: string | null, isChosen: boolean }[]
  'GET dashboards/id/choices': Choices
  'GET dashboards/id/offers': Readonly<Record<string, readonly Offer[]>>
  'GET scenes': Scenes
  'GET deleted': readonly Deleted[]
  'GET examples': readonly Example[]
  'GET catalog': readonly App[]
  'GET connections': { connections: readonly Connection[] }
  'POST connections': Connecting
  'POST signed-in': { title: string }
  'GET work': { agent: { name: string, at: number } | null, jobs: readonly Job[] }
  'POST previews': { id: string }
  /** With an `address`, or with a `zip` as base64, and the `folder` when there are several. */
  'POST shared': { id: string } | Several
  'GET shared/id': Asked
  'POST shared/id': { dashboard: string }
  'GET share/id': Share
  /** The newest first. `now` is the commit of what is here, null when nobody knows. */
  'GET dashboards/id/releases': { now: string | null, all: readonly Release[] }
  /** With `to`, one of the releases by its commit, else the newest. */
  'POST dashboards/id/update': Updated
  /** `newest` is null when there is none newer than this one, or when nobody asked. `own` is null for an Aplat that somebody built, and `isNewest` is only true when somebody said so. */
  'GET newest': { own: string | null, newest: string | null, isNewest: boolean, asks: boolean }
  /** `before` are the folders beside the settings with the files from before an update or a copy. */
  'GET aplat': { startedAt: string, isContainer: boolean, /** An app in Home Assistant, that also updates it. */ isApp: boolean, before: readonly { folder: string, at: string }[] }
  /** The names of what is in it. What is `broken` came along and cannot be shown. It counts from the next start, and with `restarts` that comes by itself. */
  'POST copy': { screens: readonly string[], dashboards: readonly string[], broken: readonly string[], restarts: boolean }
  /** For someone who helps. `about` has nothing of the home in it, the `log` is as it was. */
  'GET report': { about: string, log: string }
  /** `isThis` is the browser that asks. */
  'GET devices': readonly (Device & { isThis: boolean })[]
  'POST devices': Device & { key: string }
  /** Computers with the command aplat that ask to come in. POST to `wishes/<id>` is yes, DELETE is no. */
  'GET wishes': readonly Wish[]
}
