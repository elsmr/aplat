/**
 * What `/api` answers, for the server and for the app. Only types: the server checks with `satisfies` that it gives this, and the app
 * reads nothing else, so what changes on one side stops the other from building.
 */
import type { Chosen } from '../../devices/devices.ts'

/** What JSON makes of an answer: a date and the bytes of a picture arrive as a text. */
export type Sent<T> = T extends Date | Uint8Array ? string : T extends object ? { [K in keyof T]: Sent<T[K]> } : T

/** Of a panel what the app draws. */
export type Shape = { width: number, height: number, dpi: number, shades: number, touch: boolean, isLive: boolean }
export type Turns = { every: number } | { from: Readonly<Record<string, string>> }
export type Update = { version: string, step: 'sending' | 'starting' | 'trial' | 'done' | 'failed', percent: number, problem: string | null }
export type Screen = Chosen & {
  id: string, name: string, model: string, panel: Shape, turn: 0 | 90 | 180 | 270
  dashboard: string | null, dashboards: readonly string[], turns: Turns | null, hasUrl: boolean
  /** The older version of its dashboard that it still shows, null for the newest. */
  olderVersion: string | null
  /** What is wrong with its dashboards, by their id. It shows a version before that works. */
  troubles: Readonly<Record<string, string>>
  isOnline: boolean, lastSeen: string | null, firmware: string | null, update: Update | null
  battery: { power: 'battery' | 'charging' | 'full' | 'usb' | 'none', percent: number | null } | null
  /** What its thermometer says, `isRoom` when that is corrected for the warmth of the device. */
  air: { celsius: number, humidity: number, isRoom: boolean } | null
}
/** Apps by their id, each with the actions that a page asks. */
export type Uses = Readonly<Record<string, readonly string[]>>
export type Need = { name: string, kind: string, can: readonly string[], problem: string | null }
export type Dashboard = {
  id: string, name: string, about: string, uses: Uses, version: string | null, way: string
  choices: Readonly<Record<string, unknown>>, needs: readonly Need[], messages: { can: readonly string[], problem: string | null }, problem: string | null
  /** Why a screen stays with the version before, that works. */
  trouble: string | null
  /** It is from someone else and uses more than the person said yes to. */
  wantsMore: boolean
}
export type Example = { id: string, name: string, about: string, uses: Uses, ask: string }
export type Version = { version: string, at: string, text: string, asked: string | null, by: string | null, reply: string | null }
export type Deleted = { id: string, name: string, at: string }
/** `said` is null while an agent works that nobody asked here, and `handOver` is what the person gives to their own agent. */
export type Job = { id: string, said: string | null, dashboard: string | null, screen: string | null, handOver: string | null, by: string | null, steps: readonly string[], startedAt: number, lastAt: number, isOver: boolean }
export type App = {
  id: string, name: string, what: string, isPopular: boolean, connect: string, address: string, docs: string
  key: { label: string, help: string } | null, connection: string | null
  where?: readonly { name: string, steps: readonly string[], help: string }[]
}
export type Connection = {
  name: string, id: string, title: string, kind: string, state: 'works' | 'away' | 'starting' | 'unused' | 'signed-out'
  awaySince: string | null, problem: string | null, fields: Readonly<Record<string, unknown>>
}
/** `signIn` is where the person has to say yes first. */
export type Connecting = Connection | { signIn: string }
export type Choice = { ask: string, of?: readonly string[], files?: 'image', from?: unknown, many?: boolean, example?: unknown }
export type Picked = { id: string, name: string }
export type Choices = { choices: Readonly<Record<string, Choice>>, chosen: Readonly<Record<string, unknown>>, offers: Readonly<Record<string, readonly Picked[] | null>> }
/** Something from someone else that waits for a yes to its `words`, which have this `mark`. */
export type Asked = { id: string, name: string, about: string, words: readonly string[], mark: string, isNew: boolean, isPart: boolean, seen: readonly { screen: string, picture: string }[] }
export type Device = { id: string, name: string, kind: 'browser' | 'agent', since: string }

/** By command. Those that are not here answer something that the app does not read. */
export type Answers = {
  'GET screens': readonly Screen[]
  'POST screens': Screen
  'POST screens/id/invite': { path: string }
  'POST screens/id/installer': { installer: string | null, given: { server: string, id: string, key: string, version: string } }
  'GET near': { address: string, strangers: readonly string[], firmware: string | null }
  'GET dashboards': readonly Dashboard[]
  'POST dashboards': { id: string, version: string }
  'GET dashboards/id/versions': readonly Version[]
  'GET dashboards/id/choices': Choices
  'GET dashboards/id/offers': Readonly<Record<string, readonly { id: string, from: string, label: string }[]>>
  'GET deleted': readonly Deleted[]
  'GET examples': readonly Example[]
  'GET catalog': readonly App[]
  'GET connections': { connections: readonly Connection[] }
  'POST connections': Connecting
  'POST signed-in': { title: string }
  'GET work': { agent: { name: string, at: number } | null, jobs: readonly Job[] }
  'POST work': Job
  'POST previews': { id: string }
  'GET previews/id': { pretended: readonly string[] }
  'GET shared/id': Asked
  'POST shared/id': { dashboard: string }
  'GET devices': readonly Device[]
  'POST devices': Device & { key: string }
}
