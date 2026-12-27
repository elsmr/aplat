import { randomBytes } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join as pathOf } from 'node:path'
import type { Actions } from '../actions/actions.ts'
import { isDashboard, readChosen, readDashboard } from '../dashboards/dashboard.ts'
import type { Dashboard } from '../dashboards/dashboard.ts'
import { typed } from '../dashboards/store.ts'
import type { Store } from '../dashboards/store.ts'
import type { Look } from '../mcp/look.ts'
import { panels } from '../panels/panel.ts'
import { join } from './grants.ts'
import type { Grants } from './grants.ts'
import { CHOSEN, MOST_BYTES, isForPages, isText, kindOf, readPackage, writePackage } from './package.ts'
import type { Files, Package } from './package.ts'
import { findPrivate, swap, swapChosen, textsIn } from './private.ts'
import type { Found, Known } from './private.ts'
import { say } from './words.ts'

type Seen = { screen: string, picture: Buffer, problems: readonly string[] }
/** Not saved: it came from someone, or is about to go to someone. */
type Waiting = Package & { seen: readonly Seen[] }
type Parts = {
  store: Pick<Store, 'open' | 'save' | 'versions' | 'read'>
  /** For the files that go out. */
  folder: string
  look: Look
  actions: Pick<Actions, 'list'>
  /** Never changes anything. */
  ask: (connection: string, action: string) => Promise<unknown>
  /** Keys and addresses of the apps. */
  secrets: () => readonly string[]
  grants: Grants
  /** Whether the owner once gave something to a dashboard with this name. */
  hasRights: (dashboard: string) => boolean
}

const MOST_WAITING = 10
const MADE_UP = 'sample.json'
const PEOPLE = /^(person|calendar|device_tracker)\./
/** A name that a page can have anywhere, also in the middle of its code. */
const PLAIN = /^[\p{L}\p{N} ._-]{1,100}$/u

/** Texts that say nothing about anybody: moments and the names of fields. */
const DATE = /^\d{4}-\d\d-\d\d(T[\d:.]+(Z|[+-][\d:]+)?)?$/
const FIELD = /^[a-z]+([_A-Z][a-z]+)*$/

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const textIn = (files: Files, path: string) => files.get(path)?.toString() ?? ''
const withFile = (files: Files, path: string, text: string): Files => new Map([...files, [path, Buffer.from(text)]])
const without = (files: Files, isGone: (path: string) => boolean): Files => new Map([...files].filter(([path]) => !isGone(path)))
/** Only what others need of it, so not what someone once asked for. */
const aboutFor = (dashboard: Dashboard) => `${JSON.stringify(Object.fromEntries(Object.entries(dashboard).filter(([, value]) => value && Object.keys(value).length)), null, 2)}\n`

/** Dashboards that go to others and come from others. */
export const openSharing = ({ store, folder, look, actions, ask, secrets, grants, hasRights }: Parts) => {
  let waiting: ReadonlyMap<string, Waiting> = new Map()

  /** Looks at it with made-up data in each size, and keeps it until the server stops or others came after it. */
  const hold = async (one: Package, id = `shared-${randomBytes(6).toString('hex')}`) => {
    const put = (seen: readonly Seen[]) => { waiting = new Map([...[...waiting].filter(([other]) => other !== id).slice(1 - MOST_WAITING), [id, { ...one, seen }]]) }
    put([])
    let seen: readonly Seen[] = []
    for (const [screen, panel] of Object.entries(panels)) {
      const { picture, problems } = await look(id, panel, { way: 'made-up' })
      seen = [...seen, { screen, picture, problems }]
    }
    put(seen)
    return { id, seen }
  }
  const held = (id: string) => {
    const one = waiting.get(id)
    if (!one) throw new Error(`"${id}" is not here any more. Take the file again.`)
    return one
  }

  /** What our apps say now, to find it again in a file. An app that does not answer is no reason to stop. */
  const knownOf = async ({ uses }: Dashboard): Promise<Known & { unchecked: readonly string[] }> => {
    const all = (await actions.list()).filter(({ isConnected }) => isConnected)
    const isAway = (id: string) => all.some((one) => one.id === id && one.problem)
    const askable = all.flatMap(({ id, actions }) => actions
      .filter(({ name, changes, input }) => !changes && !(input as { required?: unknown[] }).required?.length && (name === 'states' || uses[id]?.includes(name))).map(({ name }) => [id, name] as const))
    const asked = await Promise.allSettled(askable.map((one) => ask(...one)))
    const answers = asked.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []))
    const unchecked = all.filter(({ id }) => isAway(id) || asked.some(({ status }, i) => status === 'rejected' && askable[i][0] === id)).map(({ name }) => name)
    const things = answers.flatMap((answer) => (Array.isArray(answer) ? answer : [])).filter((one) => typeof one?.entity_id === 'string')
    const people = things.filter(({ entity_id: id }) => PEOPLE.test(id)).map(({ attributes }) => attributes?.friendly_name).filter((name) => typeof name === 'string')
    return { unchecked, secrets: secrets(), ids: things.map((one) => one.entity_id), names: [...new Set(people.flatMap((name) => [name, ...name.split(' ')]))].filter((name) => /^\p{Lu}./u.test(name)), answers: new Set(textsIn(answers)) }
  }
  /** Each reading action needs an answer in the file, because the next home does not have one yet. */
  const missingIn = async ({ uses }: Dashboard, samples: Record<string, unknown>) => {
    const all = await actions.list()
    return Object.entries(uses).flatMap(([id, names]) => names.filter((name) => {
      const isThere = Object.keys(Object(samples[id])).some((key) => key === name || key.startsWith(`${name} `))
      return !isThere && !all.find((one) => one.id === id)?.actions.find((one) => one.name === name && one.changes && name !== 'request')
    }).map((name) => `"${name}" of "${id}"`))
  }

  /** The file for others, or what is still in the way. The dashboard itself stays as it is. */
  const share = async (name: string, replace: Readonly<Record<string, unknown>> = {}, keep: readonly string[] = []) => {
    const { files } = await store.open(name)
    const all: Files = new Map([...files].flatMap(([path, bytes]) => (bytes ? [[path, bytes] as const] : [])))
    const dashboard = readDashboard(textIn(all, 'dashboard.json'))
    const chosen = all.has(CHOSEN) ? readChosen(dashboard.choices, JSON.parse(textIn(all, CHOSEN))) : {}
    const own = Object.entries(chosen).flatMap(([choice, value]) => ('files' in dashboard.choices[choice] ? value as readonly string[] : []))
    need(Object.values(replace).every((word) => typeof word === 'string' && PLAIN.test(word)), 'In "replace" the new words may only have letters, digits, spaces, dots and dashes.')
    const words = new Map(Object.entries(replace) as [string, string][])
    const swapped = [...without(all, (path) => path === CHOSEN || own.includes(path) || !isForPages(path))].map(([path, bytes]) =>
      [path, isText(path) ? Buffer.from(swap(path === MADE_UP ? swapChosen(bytes.toString(), dashboard.choices, chosen) : bytes.toString(), words)) : bytes] as const)
    const about = readDashboard(textIn(new Map(swapped), 'dashboard.json'))
    const sent = withFile(new Map(swapped), 'dashboard.json', aboutFor(about))
    const samples = sent.has(MADE_UP) ? JSON.parse(textIn(sent, MADE_UP)) : {}
    const { unchecked, ...known } = await knownOf(dashboard)
    const found: readonly Found[] = findPrivate(sent, about, known, keep)
    const missing = await missingIn(about, samples)
    const left = [...all.keys()].filter((path) => !sent.has(path))
    if (found.length || missing.length) return { file: null, found, missing, left, unchecked }
    writePackage({ files: sent, looked: [] })
    const { seen } = await hold({ dashboard: about, files: sent, looked: [] })
    const looked = seen.filter(({ problems }) => !problems.length).map(({ screen }) => screen)
    await mkdir(folder, { recursive: true })
    const file = pathOf(folder, `${name}.aplat`)
    await writeFile(file, writePackage({ files: sent, looked }))
    return { file, kind: kindOf(about), seen, left, unchecked, goes: [...sent.keys()], texts: [...new Set(textsIn(samples).filter((text) => !DATE.test(text) && !FIELD.test(text)))], words: say(about, await actions.list()) }
  }

  const told = async (id: string) => {
    const one = held(id)
    return { id, name: one.dashboard.name, about: one.dashboard.about, kind: kindOf(one.dashboard), looked: one.looked, choices: one.dashboard.choices, words: say(one.dashboard, await actions.list()), seen: one.seen }
  }
  /** Nothing is saved and no app is asked. */
  const take = async (bytes: Buffer) => told((await hold(readPackage(bytes))).id)
  const takeFile = async (path: string) => {
    const about = await stat(path).catch(() => null)
    if (!about?.isFile()) throw new Error(`There is no file "${path}" on the computer of Aplat.`)
    need(about.size <= MOST_BYTES, `This is too large: at most ${MOST_BYTES / 1_000_000} MB.`)
    return take(await readFile(path))
  }
  const choose = async (id: string, given: unknown) => {
    const { seen, ...one } = held(id)
    const { choices } = one.dashboard
    const before = one.files.has(CHOSEN) ? readChosen(choices, JSON.parse(textIn(one.files, CHOSEN))) : {}
    need(!Object.keys(before).length, 'The choices were made already. Take the file again to choose others.')
    const chosen = readChosen(choices, given)
    const files = one.files.has(MADE_UP) ? withFile(one.files, MADE_UP, swapChosen(textIn(one.files, MADE_UP), choices, chosen, true)) : one.files
    await hold({ ...one, files: withFile(files, CHOSEN, `${JSON.stringify(chosen, null, 2)}\n`) }, id)
    return told(id)
  }

  /** What still waits for a yes: a dashboard that came in, or one that uses more than it may. */
  const asking = async (id: string) => {
    if (waiting.has(id)) return { ...await told(id), isNew: true }
    const { name, about, uses } = await store.read(id)
    const more = grants.waiting(id, uses)
    need(Object.keys(more).length, `"${name}" does not wait for anything.`)
    return { id, name, about, isNew: false, words: say({ uses: more, needs: {}, messages: [] }, await actions.list()), seen: [] }
  }
  /** Only for the person. Its rights are there before it is, so that it can never do more, whatever goes wrong in between. */
  const agree = async (id: string, name: unknown): Promise<string> => {
    if (!waiting.has(id)) {
      await asking(id)
      const { uses } = await store.read(id)
      await grants.give(id, join(grants.of(id, uses), uses))
      return id
    }
    const { files, dashboard } = held(id)
    if (!isDashboard(name)) throw new Error('Give it a name of small letters, digits and dashes, at most 32.')
    need(!(await store.versions(name)).length && !hasRights(name), `There is or was a dashboard "${name}". Give this one another name.`)
    await grants.give(name, dashboard.uses)
    await store.save(name, null, files, { by: 'Someone else' })
    waiting = new Map([...waiting].filter(([other]) => other !== id))
    return name
  }

  /** Puts the part of a block in a folder of another dashboard. That one is no longer only our own, so from now on more needs a yes. */
  const useBlock = async (block: string, dashboard: string, base: unknown, why: Parameters<Store['save']>[3]) => {
    const [from, to] = [await store.open(block), await store.open(dashboard)]
    const [part, page] = [await store.read(block), await store.read(dashboard)]
    if (!part.block) throw new Error(`"${block}" is not a block.`)
    const own = ['index.html', 'dashboard.json', MADE_UP, CHOSEN]
    const about = JSON.parse(String(to.files.get('dashboard.json')))
    const [theirs, ours] = [from, to].map(({ files }) => JSON.parse(String(files.get(MADE_UP) ?? '{}')))
    const samples = { ...ours, ...Object.fromEntries(Object.keys(part.uses).map((app) => [app, { ...theirs[app], ...ours[app] }])) }
    const parts = [...from.files].filter(([path]) => !own.includes(path)).map(([path, bytes]) => [`blocks/${block}/${path}`, bytes] as const)
    if (grants.isFromOthers(block)) await grants.give(dashboard, join(grants.of(dashboard, page.uses), grants.of(block, part.uses)))
    const version = await store.save(dashboard, base, new Map([
      ...parts, ['dashboard.json', Buffer.from(JSON.stringify({ ...about, uses: join(page.uses, part.uses) }, null, 2))], [MADE_UP, Buffer.from(JSON.stringify({ at: theirs.at, ...samples }, null, 2))],
    ]), why)
    return { version, address: `./blocks/${block}/${part.block}`, code: String(from.files.get(part.block)) }
  }

  return {
    share, take, takeFile, choose, asking, agree, useBlock,
    /** The files of one that waits, for its page. */
    has: (id: string) => waiting.has(id),
    demoOf: (id: string) => held(id).dashboard.demo,
    read: async (id: string) => held(id).dashboard,
    file: async (id: string, path: string) => typed(path, held(id).files.get(path) ?? null),
    sent: async (name: string) => (isDashboard(name) ? readFile(pathOf(folder, `${name}.aplat`)).catch(() => null) : null),
  }
}
export type Sharing = ReturnType<typeof openSharing>
