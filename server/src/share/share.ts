import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join as pathOf } from 'node:path'
import type { Actions } from '../actions/actions.ts'
import { isDashboard, readChosen, readDashboard } from '../dashboards/dashboard.ts'
import type { Dashboard } from '../dashboards/dashboard.ts'
import { typed } from '../dashboards/store.ts'
import type { Store } from '../dashboards/store.ts'
import type { Look } from '../mcp/look.ts'
import { known as devices } from '../panels/panel.ts'
import { idsOf, startsIn } from './guard.ts'
import { everyIn, join } from './grants.ts'
import type { Grants } from './grants.ts'
import type { Uses } from '../actions/visit.ts'
import { CHOSEN, PREVIEW, isForPages, isText, kindOf, readFolder } from './package.ts'
import type { Files, Package } from './package.ts'
import { findPrivate, swap, swapChosen, textsIn } from './private.ts'
import type { Found, Known } from './private.ts'
import { fromRepository, zipOf } from './repository.ts'
import type { Origin } from './repository.ts'
import { say } from './words.ts'
import type { Count } from './words.ts'

type Seen = { screen: string, picture: Buffer, problems: readonly string[] }
/** Not saved: it came from someone, or is about to go to someone. */
type Waiting = Package & { seen: readonly Seen[], into: Into | null, isOurs: boolean, origin: Origin | null, /** What no page can have, so it stays where it was. */ left: readonly string[] }
/** The page of our own that a part from someone else goes into. */
type Into = { name: string, base: unknown, by: string | null }
type Parts = {
  store: Pick<Store, 'open' | 'save' | 'versions' | 'read' | 'file' | 'keptOf'>
  /** For the folders that go out. */
  folder: string
  /** Brings a dashboard from an address. */
  bring?: typeof fromRepository
  look: Look
  actions: Pick<Actions, 'list'>
  /** Never changes anything. */
  ask: (connection: string, action: string) => Promise<unknown>
  /** Keys and addresses of the apps. */
  secrets: () => readonly string[]
  /** Who the owner gave a calendar. */
  people: () => readonly string[]
  grants: Grants
  /** How many things of each kind there are in this home, null when nobody can say. */
  count: () => Promise<Count>
  /** The screens that show this dashboard. They keep what they have until someone shows them the newest. */
  shownOn: (dashboard: string) => readonly string[]
  /** Whether the owner once gave something to a dashboard with this name. */
  hasRights: (dashboard: string) => boolean
  /** A dashboard that was here already may do more now, so its pages have to start again. */
  given: (dashboard: string) => void
}

const MOST_WAITING = 10
const MADE_UP = 'sample.json'
const PEOPLE = /^(person|calendar|device_tracker)\./
/** A name that a page can have anywhere, also in the middle of its code. */
const PLAIN = /^[\p{L}\p{N} ._-]{1,100}$/u

/** Not a day: that can be a birthday. */
const MOMENT = /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-][\d:]+)?$/

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const textIn = (files: Files, path: string) => files.get(path)?.toString() ?? ''
const withFile = (files: Files, path: string, text: string): Files => new Map([...files, [path, Buffer.from(text)]])
const without = (files: Files, isGone: (path: string) => boolean): Files => new Map([...files].filter(([path]) => !isGone(path)))
/** Only what others need of it, so not what someone once asked for. */
const aboutFor = (dashboard: Dashboard) => `${JSON.stringify(Object.fromEntries(Object.entries(dashboard).filter(([, value]) => value && Object.keys(value).length)), null, 2)}\n`

const APPS = new Intl.ListFormat('en-GB')
/** For whoever finds the folder in a repository. */
const readmeOf = ({ name, about, uses }: Dashboard) => `# ${name}

${about}

![With made-up data](${PREVIEW})

A dashboard for Aplat${Object.keys(uses).length ? `, with data from: ${APPS.format(Object.keys(uses))}` : ''}. To take it, copy the address of this folder from your browser and paste it in your Aplat: Dashboards, "Paste its address". You see it with made-up data and what it wants before you say yes.
`

/** Dashboards that go to others and come from others. */
export const openSharing = ({ store, folder, bring = fromRepository, look, actions, ask, secrets, people: known, grants, count, shownOn, hasRights, given: tellGiven }: Parts) => {
  let waiting: ReadonlyMap<string, Waiting> = new Map()

  /** Looks at it with made-up data in each size, and keeps it until the server stops or others came after it. */
  const hold = async ({ dashboard, files, into = null, isOurs = false, origin = null, left = [] }: Package & Partial<Waiting>, id = `shared-${randomBytes(6).toString('hex')}`) => {
    const put = (seen: readonly Seen[]) => { waiting = new Map([...[...waiting].filter(([other]) => other !== id).slice(1 - MOST_WAITING), [id, { dashboard, files, seen, into, isOurs, origin, left }]]) }
    put([])
    let seen: readonly Seen[] = []
    for (const [screen, panel] of Object.entries(devices)) {
      const { picture, problems } = await look(id, panel, { way: 'made-up' })
      seen = [...seen, { screen, picture, problems }]
    }
    put(seen)
    return { id, seen }
  }
  const held = (id: string) => {
    const one = waiting.get(id)
    if (!one) throw new Error(`"${id}" is not here any more. Paste its address again.`)
    return one
  }

  /** What our apps say now, to find it again in a file. An app that does not answer is no reason to stop. */
  const knownOf = async ({ uses }: Dashboard, samples: Record<string, unknown>): Promise<Known & { unchecked: readonly string[] }> => {
    const all = (await actions.list()).filter(({ isConnected }) => isConnected)
    const askable = all.flatMap(({ id, actions }) => actions
      .filter(({ name, changes, input }) => !changes && !(input as { required?: unknown[] }).required?.length && (name === 'states' || uses[id]?.includes(name))).map(({ name }) => [id, name] as const))
    const asked = await Promise.allSettled(askable.map((one) => ask(...one)))
    const answers = asked.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []))
    const isAsked = (id: string, name: string) => askable.some(([app, action], i) => app === id && action === name && asked[i].status === 'fulfilled')
    const examples = Object.entries(samples).flatMap(([id, one]) => Object.keys(Object(typeof one === 'object' ? one : {})).map((key) => [id, key.split(' ')[0]] as const))
    const unchecked = [...new Set(examples.filter((one) => !isAsked(...one)).map(([id, name]) => `${name} of ${id}`))]
    const things = answers.flatMap((answer) => (Array.isArray(answer) ? answer : [])).filter((one) => typeof one?.entity_id === 'string')
    const people = things.filter(({ entity_id: id }) => PEOPLE.test(id)).map(({ attributes }) => attributes?.friendly_name).filter((name) => typeof name === 'string')
    return { unchecked, secrets: secrets(), ids: things.map((one) => one.entity_id), names: [...new Set([...people, ...known()].flatMap((name) => [name, ...name.split(' ')]))].filter((name) => /^\p{Lu}./u.test(name)), answers: new Set(textsIn(answers)) }
  }
  /** Each reading action needs an answer in the file, because the next home does not have one yet. */
  const missingIn = async ({ uses }: Dashboard, samples: Record<string, unknown>) => {
    const all = await actions.list()
    return Object.entries(uses).flatMap(([id, names]) => names.filter((name) => {
      const isThere = Object.keys(Object(samples[id])).some((key) => key === name || key.startsWith(`${name} `))
      return !isThere && !all.find((one) => one.id === id)?.actions.find((one) => one.name === name && one.changes && name !== 'request')
    }).map((name) => `"${name}" of "${id}"`))
  }

  /** The folder for others, or what is still in the way. The dashboard itself stays as it is. */
  const share = async (name: string, replace: Readonly<Record<string, unknown>> = {}, keep: readonly string[] = []) => {
    const { files } = await store.open(name)
    const all: Files = new Map([...files].flatMap(([path, bytes]) => (bytes ? [[path, bytes] as const] : [])))
    const dashboard = readDashboard(textIn(all, 'dashboard.json'))
    const chosen = all.has(CHOSEN) ? readChosen(dashboard.choices, JSON.parse(textIn(all, CHOSEN))) : {}
    const own = Object.entries(chosen).flatMap(([choice, value]) => ('files' in dashboard.choices[choice] ? value as readonly string[] : []))
    need(Array.isArray(keep) && keep.every((one) => typeof one === 'string'), '"keep" must be a list of texts.')
    need(Object.values(replace).every((word) => typeof word === 'string' && PLAIN.test(word)), 'In "replace" the new words may only have letters, digits, spaces, dots and dashes.')
    const words = new Map(Object.entries(replace) as [string, string][])
    const swapped = [...without(all, (path) => path === CHOSEN || own.includes(path) || !isForPages(path))].map(([path, bytes]) =>
      [path, isText(path) ? Buffer.from(swap(path === MADE_UP ? swapChosen(bytes.toString(), dashboard.choices, chosen) : bytes.toString(), words)) : bytes] as const)
    const about = readDashboard(textIn(new Map(swapped), 'dashboard.json'))
    const sent = withFile(new Map(swapped), 'dashboard.json', aboutFor(about))
    const samples = sent.has(MADE_UP) ? JSON.parse(textIn(sent, MADE_UP)) : {}
    const { unchecked, ...known } = await knownOf(dashboard, samples)
    const found: readonly Found[] = findPrivate(sent, about, known, keep)
    const missing = await missingIn(about, samples)
    const left = [...all.keys()].filter((path) => !sent.has(path))
    if (found.length || missing.length) return { folder: null, found, missing, left, unchecked }
    // Read as a stranger would, so nothing goes out that nobody could take.
    const { seen } = await hold({ ...readFolder(sent), isOurs: true })
    const out = pathOf(folder, name)
    await rm(out, { recursive: true, force: true })
    for (const [path, bytes] of new Map([['README.md', Buffer.from(readmeOf(about))], ...sent, [PREVIEW, seen[0].picture]])) {
      await mkdir(dirname(pathOf(out, path)), { recursive: true })
      await writeFile(pathOf(out, path), bytes)
    }
    return { folder: out, kind: kindOf(about), demo: about.demo, seen, left, unchecked, goes: [...sent.keys()], texts: [...new Set(textsIn({ ...samples, at: undefined }).filter((text) => text !== 'at' && !MOMENT.test(text)))], words: say(about, await actions.list()) }
  }

  const markOf = (words: readonly string[]) => createHash('sha256').update(JSON.stringify(words)).digest('hex').slice(0, 16)
  /** An app that nobody here knows gets no yes in advance: later it could be any app with that name. */
  const knownIn = async (uses: Uses): Promise<Uses> => {
    const all = await actions.list()
    return Object.fromEntries(Object.entries(uses).filter(([app]) => all.some(({ id }) => id === app)))
  }
  /** Only asks when it matters. */
  const countFor = async (needs: Dashboard['needs']) => (Object.keys(everyIn(needs)).length ? count() : {})
  const told = async (id: string) => {
    const one = held(id)
    const starts = startsIn(one.dashboard, textIn(one.files, CHOSEN) || null)
    const own = say(one.dashboard, await actions.list(), starts, await countFor(one.dashboard.needs), one.into !== null)
    const words = one.into ? [`A part from someone else goes into "${one.into.name}". From then on it can do all that this page may:`, ...own] : own
    return { mark: markOf(words), uses: one.dashboard.uses, starts: idsOf(starts), every: everyIn(one.dashboard.needs), from: one.origin, left: one.left, isPart: one.into !== null, id, name: one.dashboard.name, about: one.dashboard.about, kind: kindOf(one.dashboard), choices: one.dashboard.choices, words, seen: one.seen }
  }
  /** From the address of a repository. Nothing is saved and no app is asked. With several in it and no `folder` it only says which. */
  const take = async (address: unknown, inside?: unknown) => {
    if (typeof address !== 'string' || (inside !== undefined && typeof inside !== 'string')) throw new Error('Give the "address" of a repository, and the "folder" when there are several.')
    const found = await bring(address, inside)
    return 'folders' in found ? found : told((await hold(found)).id)
  }
  const choose = async (id: string, given: unknown) => {
    const one = held(id)
    need(!one.into, 'This is a part for a page that has its choices already.')
    const { choices } = one.dashboard
    const before = one.files.has(CHOSEN) ? readChosen(choices, JSON.parse(textIn(one.files, CHOSEN))) : {}
    need(!Object.keys(before).length, 'The choices were made already. Paste its address again to choose others.')
    const chosen = readChosen(choices, given)
    const files = one.files.has(MADE_UP) ? withFile(one.files, MADE_UP, swapChosen(textIn(one.files, MADE_UP), choices, chosen, true)) : one.files
    await hold({ ...one, files: withFile(files, CHOSEN, `${JSON.stringify(chosen, null, 2)}\n`) }, id)
    return told(id)
  }

  /** What still waits for a yes: a dashboard that came in, or one that uses more than it may. */
  const asking = async (id: string) => {
    if (waiting.has(id)) return { ...await told(id), isNew: true }
    const dashboard = await store.read(id)
    const { name, about, uses, needs } = dashboard
    const every = grants.waitingEvery(id, needs)
    const wanted = Object.fromEntries(Object.entries(needs).filter(([, { many, kind }]) => many && Object.hasOwn(every, kind)))
    const chosen = startsIn(dashboard, (await store.file(id, CHOSEN))?.bytes.toString() ?? null)
    const isWaiting = grants.waitingStarts(id, idsOf(chosen))
    const starts = Object.fromEntries(Object.entries(isWaiting).map(([app, ids]) => [app, chosen[app].filter((one) => ids.includes(one.id))]))
    const more = await knownIn(grants.waiting(id, uses))
    need([more, starts, every].some((one) => Object.keys(one).length), `"${name}" does not wait for anything.`)
    const words = say({ uses: more, needs: wanted, messages: [] }, await actions.list(), starts, await countFor(wanted))
    return { mark: markOf(words), uses, starts: idsOf(chosen), every: everyIn(needs), from: grants.fromOf(id), left: [], isPart: false, id, name, about, isNew: false, words, seen: [] }
  }
  /** Only for the person, and only for what they saw: `mark` is that of the words. The rights are there before the files, so that it can never do more, whatever goes wrong in between. */
  const agree = async (id: string, { name, mark }: { name?: unknown, mark?: unknown }): Promise<string> => {
    const isNew = waiting.has(id)
    const asked = await asking(id)
    need(asked.mark === mark, 'It asks for something else than you saw. Load this page again.')
    const given = await knownIn(asked.uses)
    if (!isNew) {
      await grants.give(id, { uses: given, starts: asked.starts, every: asked.every })
      tellGiven(id)
      return id
    }
    const { files, into } = held(id)
    const target = into?.name ?? name
    if (!isDashboard(target)) throw new Error('Give it a name of small letters, digits and dashes, at most 32.')
    need(into || (!(await store.versions(target)).length && !hasRights(target)), `There is or was a dashboard "${target}". Give this one another name.`)
    await grants.give(target, { uses: given, starts: asked.starts, every: asked.every, from: into ? null : asked.from }, into ? [String(into.base), ...store.keptOf(target)] : [])
    await store.save(target, into?.base ?? null, files, { by: into?.by ?? 'Someone else', keepFor: shownOn(target) })
    waiting = new Map([...waiting].filter(([other]) => other !== id))
    return target
  }

  /** Puts the part of a block in a folder of another dashboard. A part from someone else waits for a yes first, because it can then do all that this page may. */
  const useBlock = async (block: string, name: string, base: unknown, by: string | null) => {
    const [from, to] = [await store.open(block), await store.open(name)]
    const [part, page] = [await store.read(block), await store.read(name)]
    if (!part.block) throw new Error(`"${block}" is not a block.`)
    need(to.version === base, `"${name}" was changed after the version that you started from. Look at the newest version first.`)
    const own = ['index.html', 'dashboard.json', MADE_UP, CHOSEN]
    const [theirs, ours] = [from, to].map(({ files }) => JSON.parse(String(files.get(MADE_UP) ?? '{}')))
    const samples = { at: theirs.at, ...ours, ...Object.fromEntries(Object.keys(part.uses).map((app) => [app, { ...theirs[app], ...ours[app] }])) }
    const uses = join(page.uses, grants.of(block, part.uses))
    const about = { ...JSON.parse(String(to.files.get('dashboard.json'))), uses }
    const parts = [...from.files].flatMap(([path, bytes]) => (own.includes(path) || !bytes ? [] : [[`blocks/${block}/${path}`, bytes] as const]))
    const files: Files = new Map([...parts, ['dashboard.json', Buffer.from(JSON.stringify(about, null, 2))], [MADE_UP, Buffer.from(JSON.stringify(samples, null, 2))]])
    const said = { address: `./blocks/${block}/${part.block}`, code: String(from.files.get(part.block)) }
    if (!grants.isFromOthers(block)) return { ...said, id: null, version: await store.save(name, base, files, { by, keepFor: shownOn(name) }) }
    const all: Files = new Map([...[...to.files].flatMap(([path, bytes]) => (bytes ? [[path, bytes] as const] : [])), ...files])
    return { ...said, version: null, id: (await hold({ dashboard: { ...page, uses }, files: all, into: { name, base, by } })).id }
  }

  /** Whether a dashboard of this home waits for another yes. */
  const wantsMore = async (id: string) => grants.isFromOthers(id) && asking(id).then(() => true, () => false)

  return {
    wantsMore, share, take, choose, asking, agree, useBlock,
    /** What came from others and nobody said yes to yet. */
    strangers: () => [...waiting.values()].filter(({ into, isOurs }) => !into && !isOurs).map(({ files }) => files),
    /** The files of one that waits, for its page. */
    has: (id: string) => waiting.has(id),
    demoOf: (id: string) => held(id).dashboard.demo,
    read: async (id: string) => held(id).dashboard,
    file: async (id: string, path: string) => typed(path, held(id).files.get(path) ?? null),
    /** The folder that `share` made, as one file. Null when it did not. */
    zip: async (name: string) => {
      const all = isDashboard(name) ? await readdir(pathOf(folder, name), { recursive: true, withFileTypes: true }).catch(() => []) : []
      const paths = all.filter((one) => one.isFile()).map((one) => pathOf(one.parentPath, one.name))
      return paths.length ? zipOf(name, new Map(await Promise.all(paths.map(async (path) => [path.slice(pathOf(folder, name).length + 1), await readFile(path)] as const)))) : null
    },
  }
}
export type Sharing = ReturnType<typeof openSharing>
