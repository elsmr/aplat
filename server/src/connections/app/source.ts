import type { Offer, Source } from '../../things/kinds.ts'
import { openApi } from './api.ts'
import { openMcp } from './mcp.ts'
import { USUAL_SEND, ask, doorOf } from './web.ts'
import type { Door } from './web.ts'

/** `app` is its id in the catalog. `docs` is where its API is explained, `check` a path that only answers well with the right key. */
type Settings = { app: string | null, label: string, docs: string | null, check: string | null }
const textOf = (value: unknown) => (typeof value === 'string' ? value : null)

/** An app at an address. It has actions and no things. */
const appSource = (kind: string, label: string, open: (door: Door, settings: Settings, signal?: AbortSignal) => Offer, check: (door: Door, settings: Settings) => Promise<unknown>): Source<Settings> => ({
  kind,
  label,
  fields: [
    { name: 'url', label: 'Address', help: 'The address of the app, without anything after a ? or #.', type: 'address', isSecret: true },
    { name: 'key', label: 'Key', help: 'A key or token that you make in the app. Leave it empty when it needs none.', type: 'text', isSecret: true, isOptional: true },
    { name: 'send', label: 'How it wants the key', help: `Like "${USUAL_SEND}" or "X-Api-Key: {key}".`, type: 'text', isSecret: false, isOptional: true },
  ],
  offers: [],
  read: ({ access, app, label, docs, check }) => {
    if (typeof access !== 'string' || !access) throw new Error('it needs "access": the file with its address and key.')
    return { app: textOf(app), label: textOf(label) ?? '', docs: textOf(docs), check: textOf(check) }
  },
  hasThings: false,
  kindOf: () => null,
  /** Only sees whether the address and key are right. */
  list: async (settings, secret) => {
    await check(doorOf(secret), settings)
    return []
  },
  open: (settings, secret) => {
    const closing = new AbortController()
    return { offer: open(doorOf(secret), settings, closing.signal), act: async () => { throw new Error('This app has no things.') }, close: () => closing.abort() }
  },
})

/** Any MCP server. Its tools are the actions. */
export const mcp = appSource('mcp', 'MCP server', (door, _, signal) => openMcp(door, signal), (door) => openMcp(door).actions())
/** Anything else with an HTTP API. */
export const api = appSource('api', 'API', (door, { docs }, signal) => openApi(door, docs, signal), async (door, { check }) => {
  if (check) await openApi(door, null).call('request', { path: check })
  else await (await ask(door, new URL(door.url))).body?.cancel()
})
