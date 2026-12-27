import { MAIL } from '../messages/messages.ts'
import { ACTIONS, rightsOf } from '../things/kinds.ts'
import type { Kind, Need } from '../things/kinds.ts'

/** What a dashboard says about itself in dashboard.json. It names things in its own words, the owner connects them. `messages` is what it asks to do with those of its screen, `uses` the actions of apps that it uses, `alone` the addresses of its pages that a screen keeps for when the server is away. */
export type Dashboard = { name: string, about: string, uses: Readonly<Record<string, readonly string[]>>, needs: Readonly<Record<string, Need>>, messages: readonly string[], alone: readonly string[] }
/** Null deletes a file. What is not named stays. */
export type Changes = ReadonlyMap<string, Buffer | null>

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const isObject = (json: unknown): json is object => typeof json === 'object' && json !== null && !Array.isArray(json)

/** The name of its folder is also the start of its address, so it has to be right for both. */
export const isDashboard = (name: unknown): name is string => typeof name === 'string' && /^(?!xn--)[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(name)

export const readDashboard = (text: string): Dashboard => {
  const { name, about = '', needs = {}, uses = {}, messages = [], alone = [''] } = (() => {
    try {
      return Object(JSON.parse(text))
    } catch {
      throw new Error('dashboard.json is not valid JSON.')
    }
  })()
  need(typeof name === 'string' && name && name.length <= 100, 'dashboard.json needs a "name" of at most 100 letters.')
  need(typeof about === 'string' && about.length <= 300, '"about" in dashboard.json must be a sentence of at most 300 letters.')
  need(isObject(uses) && Object.values(uses).every((all) => Array.isArray(all) && all.every((one) => typeof one === 'string')), '"uses" in dashboard.json must be a list like { "norish": ["list_groceries"] }.')
  need(isObject(needs), '"needs" in dashboard.json must be a list of names, each with a "kind".')
  need(Array.isArray(messages) && messages.every((what) => MAIL.includes(what)), `"messages" in dashboard.json must be a list with some of: ${MAIL.join(', ')}.`)
  need(Array.isArray(alone) && alone.length <= 3 && alone.every((one) => typeof one === 'string' && /^(?!\/\/)[\w./?=&%+-]{0,200}$/.test(one)), '"alone" in dashboard.json must be a list of at most 3 addresses in this dashboard, like ["", "?page=week"].')
  return {
    name,
    about,
    alone: [...alone],
    uses: uses as Dashboard['uses'],
    messages: [...messages],
    needs: Object.fromEntries(Object.entries(needs).map(([one, wish]) => {
      const { kind, can = [], optional = false } = Object(wish)
      need(/^[a-z0-9][a-z0-9.-]{0,39}$/.test(one), `The need "${one}" may only have small letters, digits, dots and dashes.`)
      need(typeof kind === 'string' && Object.hasOwn(ACTIONS, kind), `The need "${one}" must have a "kind": ${Object.keys(ACTIONS).join(', ')}.`)
      const possible = rightsOf(kind as Kind)
      need(Array.isArray(can) && can.every((what) => possible.includes(what)), `The need "${one}" can only have in "can": ${possible.join(', ') || 'nothing'}.`)
      need(typeof optional === 'boolean', `"optional" of the need "${one}" must be true or false.`)
      return [one, { kind: kind as Kind, can: [...can], optional }]
    })),
  }
}

/** Reads a list like { "index.html": "<p>text", "logo.png": { "base64": "..." }, "old.js": null }. */
export const readChanges = (files: unknown): Changes => {
  need(isObject(files) && Object.keys(files).length, '"files" must be a list of file names, each with its text.')
  return new Map(Object.entries(files as object).map(([path, content]) => {
    need(path.length <= 200 && /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(path), `The file name "${path}" may only have letters, digits, dots, dashes and underscores, and not start with a dot.`)
    const { base64 } = Object(content)
    if (content === null) return [path, null]
    if (typeof content === 'string') return [path, Buffer.from(content)]
    need(typeof base64 === 'string', `The file "${path}" must be a text, { "base64": "..." } or null.`)
    return [path, Buffer.from(base64, 'base64')]
  }))
}
