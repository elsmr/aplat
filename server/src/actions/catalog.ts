import { readFileSync } from 'node:fs'
import * as v from 'valibot'
import { readJson } from '@elsmr/aplat-core'
import type { Source } from '../things/connection.ts'

const HOW = { steps: v.array(v.string()), help: v.string() }
/** An app that we know how to connect. `address` has "{address}" where the owner has a server at home, else it is always the same. */
const APP = v.strictObject({
  id: v.string(), name: v.string(), what: v.string(), isPopular: v.boolean(),
  /** The `kind` of the connection. "sign-in" is an MCP server where the person signs in, or gives a key when there is a `key`. */
  connect: v.picklist(['home-assistant', 'norish', 'calendar', 'mcp', 'api', 'sign-in']),
  address: v.string(),
  /** `send` says how the app wants it. Null when it needs none. */
  key: v.nullable(v.strictObject({ label: v.string(), help: v.string(), send: v.optional(v.string()) })),
  /** Where one finds the address in the apps that have one, a few steps each. */
  where: v.optional(v.array(v.strictObject({ name: v.string(), ...HOW }))),
  /** What to ask for at the sign-in, when what the app says by itself is too much, or not enough for its pictures. */
  signIn: v.optional(v.strictObject({ resource: v.string(), scope: v.string() })),
  /** A path that only answers well with the right key. */
  check: v.optional(v.string()),
  docs: v.string(),
  /** How sure we are, and why. */
  sure: v.picklist(['high', 'medium', 'low']), why: v.string(),
})
export type App = v.InferOutput<typeof APP>

export const catalog: readonly App[] = readJson(v.array(APP), readFileSync(new URL('../../catalog.json', import.meta.url), 'utf8'))

export const appWith = (id: unknown) => catalog.find((one) => one.id === id)

/** The apps with all words of the search in them, popular ones first. */
export const search = (text: string) => {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  return catalog.filter(({ id, name, what }) => words.every((word) => `${id} ${name} ${what}`.toLowerCase().includes(word)))
    .toSorted((a, b) => Number(b.isPopular) - Number(a.isPopular) || a.name.localeCompare(b.name))
}

type Named = { name: string, source: Pick<Source, 'kind'>, settings: unknown, title?: string | null }
const appOf = ({ source, settings }: Named) => appWith(Object(settings).app) ?? catalog.find(({ connect }) => connect === source.kind && !['mcp', 'api'].includes(connect))
/** The app that a connection is of, for who chooses between two of the same: its own name when the catalog does not have it. */
export const appIdOf = (one: Named) => appOf(one)?.id ?? one.name
/** Gives each connection the id that dashboards use: that of its app for the first of an app, else its own name. */
export const withIds = <T extends Named>(all: readonly T[]) => all.map((one, i) => {
  const app = appOf(one)
  const isFirst = app && !all.slice(0, i).some((other) => appOf(other)?.id === app.id)
  return { ...one, id: isFirst ? app.id : one.name, title: one.title || (isFirst ? app.name : Object(one.settings).label) || one.name }
})
